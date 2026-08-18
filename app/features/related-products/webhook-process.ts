import type { AdminClient } from "../../platform/types";
import prisma from "../../db.server";
import {
  collectionGidFromPayload,
  fetchOneCollection,
  fetchOneProduct,
  payloadUpdatedAt,
  productGidFromPayload,
} from "./catalog";
import { attributeValue } from "./intelligence/extract";
import { attributesForIngest } from "./intelligence/ai-enrich";
import { generateRelationships } from "./engine/pipeline";
import { buildCandidateIndex } from "./engine/candidates";
import { isInventoryOnlyChange, isMerchandisingChange } from "./snapshot";
import { publishProductRelationships } from "./publish";
import {
  archiveCollection,
  archiveProduct,
  loadEngineProducts,
  replaceAutoRelationships,
  saveProfile,
  touchWebhook,
  upsertCollectionRecord,
  upsertProductRecord,
} from "./store";
import { snapshotFromWebhookPayload } from "./webhook-payload";
import { isStaleEvent } from "./ordering";
import { parseRelatedSettings } from "./settings";
import { getShopSettings } from "../../platform/shop-settings";
import { isJobRunning } from "../../platform/jobs";
import { assertServiceAllows, isFeatureOn } from "../../control/service";

export async function processStoredWebhook(
  admin: AdminClient,
  shop: string,
  eventId: string,
): Promise<string> {
  const event = await prisma.webhookEvent.findFirst({ where: { id: eventId, shop } });
  if (!event) return "missing event";
  if (["completed", "discarded"].includes(event.status)) return "already completed";

  const now = new Date();
  const leaseToken = crypto.randomUUID();
  const claimed = await prisma.webhookEvent.updateMany({
    where: {
      id: eventId,
      shop,
      AND: [
        {
          OR: [
            { status: { in: ["pending", "retrying"] } },
            { status: "processing", leaseExpiresAt: { lte: now } },
          ],
        },
        {
          OR: [
            { nextAttemptAt: null },
            { nextAttemptAt: { lte: now } },
            { status: "processing", leaseExpiresAt: { lte: now } },
          ],
        },
      ],
    },
    data: {
      status: "processing",
      claimedAt: now,
      leaseToken,
      leaseExpiresAt: new Date(now.getTime() + 10 * 60_000),
    },
  });
  if (claimed.count !== 1) return "already claimed";

  try {
    await assertServiceAllows(shop, "webhooks");
  } catch {
    await prisma.webhookEvent.updateMany({
      where: { id: eventId, shop, leaseToken },
      data: {
        status: "discarded",
        processedAt: new Date(),
        error: "Discarded because webhook processing is not entitled",
        leaseToken: null,
        leaseExpiresAt: null,
      },
    });
    return "service disabled";
  }
  if (!(await isFeatureOn(shop, "webhooks"))) {
    await prisma.webhookEvent.updateMany({
      where: { id: eventId, shop, leaseToken },
      data: { status: "discarded", processedAt: new Date(), error: "Webhook feature disabled", leaseToken: null, leaseExpiresAt: null },
    });
    return "webhooks feature disabled";
  }

  const payload = JSON.parse(event.payload) as Record<string, unknown>;
  if ((await isJobRunning(shop, "related-products")) || (await isJobRunning(shop, "catalog-sync"))) {
    await prisma.webhookEvent.updateMany({
      where: { id: eventId, shop, leaseToken },
      data: { status: "pending", nextAttemptAt: new Date(Date.now() + 30_000), leaseToken: null, leaseExpiresAt: null },
    });
    return "queued behind rebuild";
  }
  await touchWebhook(shop);

  try {
    const topic = event.topic.toUpperCase().replace(/\//g, "_");
    const message = await handleCatalogEvent(admin, shop, topic, payload);
    await prisma.webhookEvent.update({
      where: { id: eventId },
      data: { status: "completed", processedAt: new Date(), error: null, leaseToken: null, leaseExpiresAt: null, nextAttemptAt: null },
    });
    return message;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const retrying = event.retryCount < 5;
    await prisma.webhookEvent.updateMany({
      where: { id: eventId, shop, leaseToken },
      data: {
        status: retrying ? "retrying" : "failed",
        error: message,
        retryCount: { increment: 1 },
        processedAt: retrying ? null : new Date(),
        nextAttemptAt: retrying ? new Date(Date.now() + retryDelayMs(event.retryCount)) : null,
        leaseToken: null,
        leaseExpiresAt: null,
      },
    });
    return retrying ? `Retry scheduled: ${message}` : message;
  }
}

export async function handleCatalogEvent(
  admin: AdminClient,
  shop: string,
  topic: string,
  payload: Record<string, unknown>,
): Promise<string> {
  const shopSettings = await getShopSettings(shop);
  const settings = parseRelatedSettings(shopSettings.features["related-products"]);
  if (!settings.enabled) return "disabled";

  if (topic.startsWith("PRODUCTS_")) {
    const gid = productGidFromPayload(payload);
    if (!gid) return "No product id";
    if (topic === "PRODUCTS_DELETE") {
      const impacted = await archiveProduct(shop, gid);
      await republishMany(admin, shop, impacted);
      return `Deleted ${gid}; updated ${impacted.length} products`;
    }
    return applyProductChange(admin, shop, gid, payload);
  }

  if (topic.startsWith("COLLECTIONS_")) {
    const gid = collectionGidFromPayload(payload);
    if (!gid) return "No collection id";
    if (topic === "COLLECTIONS_DELETE") {
      await archiveCollection(shop, gid);
      return `Archived collection ${gid}`;
    }
    const fetched = await fetchOneCollection(admin, gid);
    if (!fetched) return `Collection ${gid} missing`;
    await upsertCollectionRecord(
      shop,
      fetched.id,
      fetched.handle,
      fetched.title,
      fetched.productIds,
      Boolean(fetched.relatedLocked?.jsonValue),
      payloadUpdatedAt(payload),
    );
    await recalculateProducts(admin, shop, fetched.productIds);
    return `Synced collection ${gid}`;
  }

  return `Ignored ${topic}`;
}

async function applyProductChange(
  admin: AdminClient,
  shop: string,
  gid: string,
  payload: Record<string, unknown>,
): Promise<string> {
  const incomingAt = payloadUpdatedAt(payload);
  const existing = await prisma.productRecord.findUnique({
    where: { shop_gid: { shop, gid } },
  });
  if (isStaleEvent(incomingAt, existing?.shopifyUpdatedAt ?? null)) {
    return `Skipped stale event for ${gid}`;
  }
  let snapshot = snapshotFromWebhookPayload(payload);
  const needsFill =
    snapshot.collections.length === 0 || snapshot.metafields.length === 0;
  if (needsFill) {
    const fetched = await fetchOneProduct(admin, gid);
    if (fetched) snapshot = fetched.snapshot;
  }

  const result = await upsertProductRecord(shop, gid, snapshot, incomingAt);
  if (!result.created && result.changed.length === 0) {
    return `No catalog change ${gid}`;
  }
  if (isInventoryOnlyChange(result.changed) && !result.created) {
    await recalculateProducts(admin, shop, [gid], { rankOnly: true });
    return `Inventory update ${gid}`;
  }
  if (!result.created && !isMerchandisingChange(result.changed) && result.changed.length) {
    return `Ignored non-merchandising change ${gid}`;
  }

  const attributes = await attributesForIngest(shop, snapshot);
  await saveProfile(shop, gid, attributes);
  const impacted = await impactedProductIds(shop, gid);
  await recalculateProducts(admin, shop, [...new Set([gid, ...impacted])]);
  return `Updated ${gid}; recalculated ${impacted.length + 1} products (${result.changed.join(",")})`;
}

async function impactedProductIds(shop: string, gid: string): Promise<string[]> {
  const products = await loadEngineProducts(shop);
  const source = products.find((product) => product.id === gid);
  if (!source) return [];
  const index = buildCandidateIndex(products);
  const model = attributeValue(source.attributes, "model");
  const family = attributeValue(source.attributes, "device_family");
  const ids = new Set<string>();
  for (const collection of source.snapshot.collections) {
    for (const id of index.byCollection.get(collection.id) ?? []) ids.add(id);
  }
  if (model) {
    for (const id of index.byCompatible.get(model) ?? []) ids.add(id);
    for (const id of index.byModel.get(model) ?? []) ids.add(id);
  }
  if (family) {
    for (const id of index.byFamily.get(family) ?? []) ids.add(id);
  }
  ids.delete(gid);
  return [...ids].slice(0, 80);
}

export async function recalculateProducts(
  admin: AdminClient,
  shop: string,
  sourceIds: string[],
  options?: { rankOnly?: boolean; type?: string },
): Promise<void> {
  if (!sourceIds.length) return;
  const shopSettings = await getShopSettings(shop);
  const settings = parseRelatedSettings(shopSettings.features["related-products"]);
  const products = await loadEngineProducts(shop);
  const edges = generateRelationships(products, {
    sourceIds,
    rules: settings.advanced_rules,
  });
  const bySource = new Map<string, typeof edges>();
  for (const edge of edges) {
    if (options?.type && edge.type !== options.type) continue;
    const list = bySource.get(edge.sourceGid) ?? [];
    list.push(edge);
    bySource.set(edge.sourceGid, list);
  }
  for (const sourceId of sourceIds) {
    const record = await prisma.productRecord.findUnique({
      where: { shop_gid: { shop, gid: sourceId } },
    });
    if (!record || record.archived) continue;
    const sourceEdges = bySource.get(sourceId) ?? [];
    if (!options?.rankOnly) {
      await replaceAutoRelationships(shop, sourceId, sourceEdges, options?.type);
    }
    const stored = options?.rankOnly
      ? await prisma.relationship.findMany({ where: { shop, sourceGid: sourceId } })
      : null;
    const publishEdges = stored
      ? stored.map((row) => ({
          sourceGid: row.sourceGid,
          targetGid: row.targetGid,
          type: row.type as (typeof sourceEdges)[number]["type"],
          status: row.status as (typeof sourceEdges)[number]["status"],
          relevance: row.relevance,
          compatibility: row.compatibility,
          relationshipScore: row.relationshipScore,
          confidence: row.confidence,
          confidenceLevel: "medium" as const,
          evidence: JSON.parse(row.evidenceJson) as string[],
          conflicts: JSON.parse(row.conflictsJson) as string[],
          origin: row.origin as "auto" | "manual",
          locked: row.locked,
          position: row.position,
        }))
      : sourceEdges;
    const visible = record.status === "ACTIVE" && record.published;
    await publishProductRelationships(
      admin,
      shop,
      sourceId,
      visible ? publishEdges : [],
      record.locked,
    );
  }
}

export async function drainPendingWebhooks(
  admin: AdminClient,
  shop: string,
): Promise<number> {
  if (
    (await isJobRunning(shop, "related-products")) ||
    (await isJobRunning(shop, "catalog-sync"))
  ) {
    return 0;
  }
  const pending = await prisma.webhookEvent.findMany({
    where: {
      shop,
      OR: [
        { status: { in: ["pending", "retrying"] }, nextAttemptAt: null },
        { status: { in: ["pending", "retrying"] }, nextAttemptAt: { lte: new Date() } },
        { status: "processing", leaseExpiresAt: { lte: new Date() } },
      ],
    },
    orderBy: { receivedAt: "asc" },
    take: 40,
  });
  for (const event of pending) {
    await processStoredWebhook(admin, shop, event.id);
  }
  return pending.length;
}

function retryDelayMs(retryCount: number): number {
  return Math.min(60 * 60_000, 30_000 * 2 ** Math.max(0, retryCount));
}

async function republishMany(
  admin: AdminClient,
  shop: string,
  sourceIds: string[],
): Promise<void> {
  await recalculateProducts(admin, shop, sourceIds);
}
