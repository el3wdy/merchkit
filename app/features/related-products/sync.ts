import {
  getJob,
  setJobProgress,
  throwIfCancelled,
  appendJobLog,
  isPlaceholderJobMessage,
} from "../../platform/jobs";
import { getShopSettings, saveShopSettings } from "../../platform/shop-settings";
import type { AdminClient } from "../../platform/types";
import prisma from "../../db.server";
import {
  catalogJobPercent,
  fetchOneProduct,
  formatCatalogProgress,
  loadCatalog,
  persistCatalog,
  type CatalogProgress,
} from "./catalog";
import { generateRelationshipsAsync } from "./engine/pipeline";
import { extractAttributes } from "./intelligence/extract";
import { attributesForIngest } from "./intelligence/ai-enrich";
import { publishCollectionRelated, publishFromStore } from "./publish";
import { parseRelatedSettings, type RelatedProductsSettings } from "./settings";
import { topRelatedCollectionIds } from "./score";
import {
  loadEngineProducts,
  replaceAutoRelationships,
  saveProfile,
  upsertProductRecord,
} from "./store";
import {
  drainPendingWebhooks,
  handleCatalogEvent,
  recalculateProducts,
} from "./webhook-process";

export async function rebuildRelated(
  admin: AdminClient,
  shop: string,
  jobId: string,
  signal: AbortSignal,
): Promise<string> {
  const existing = await getJob(jobId);
  await appendJobLog(jobId, "rebuild start");
  const resumeGid = existing?.cursorGid ?? null;
  const message = existing?.message ?? "";
  const publishing = shouldResumePublishing(message, resumeGid);
  if (!publishing && isPlaceholderJobMessage(message)) {
    await setJobProgress(jobId, "Loading shop settings…", 0);
  }
  const settings = await relatedSettings(shop);
  if (!settings.enabled) return "Related products is disabled";

  await throwIfCancelled(jobId, signal);

  if (!publishing) {
    const synced = await prisma.shopSyncState.findUnique({ where: { shop } });
    const catalogReady = synced?.initialSyncStatus === "complete";
    if (!catalogReady) {
      const onProgress = catalogJobProgress(jobId);
      const shouldAbort = () => throwIfCancelled(jobId, signal);
      await onProgress({
        message: "Starting catalog sync from Shopify",
        phase: "start",
      });
      const catalog = await loadCatalog(admin, { onProgress, shouldAbort });
      await persistCatalog(shop, catalog, {
        onProgress,
        shouldAbort,
      });
      await markCatalogSynced(shop);
      await setJobProgress(
        jobId,
        `Stored ${catalog.products.length} products. Building relationships…`,
        99,
      );
    } else {
      await setJobProgress(
        jobId,
        "Building relationships from local catalog…",
        0,
      );
    }

    await rebuildRelationshipsFromLocal(shop, jobId, signal, settings);

    await setJobProgress(jobId, "Writing collection relationships…");
    const collections = await prisma.collectionRecord.findMany({
      where: { shop, archived: false },
    });
    const collectionList = collections.map((row) => ({
      id: row.gid,
      handle: row.handle,
      title: row.title,
      productIds: JSON.parse(row.productGids) as string[],
      locked: row.locked,
    }));
    for (const collection of collectionList) {
      await throwIfCancelled(jobId, signal);
      if (collection.locked) continue;
      const related = topRelatedCollectionIds(collection, collectionList, settings);
      await publishCollectionRelated(admin, collection.id, related, collection.locked);
    }
  }

  const sourceGids = (
    await prisma.productRecord.findMany({
      where: { shop, archived: false, status: "ACTIVE" },
      select: { gid: true },
      orderBy: { gid: "asc" },
    })
  ).map((row) => row.gid);

  const startAfterGid = publishing ? resumeGid : null;
  if (startAfterGid) {
    const already = sourceGids.indexOf(startAfterGid) + 1;
    const percent = sourceGids.length
      ? Math.round((Math.max(already, 0) / sourceGids.length) * 100)
      : 0;
    await setJobProgress(
      jobId,
      `Writing metafields · ${Math.max(already, 0).toLocaleString()} of ${sourceGids.length.toLocaleString()} (${percent}%)`,
      percent,
      startAfterGid,
    );
  } else {
    await setJobProgress(jobId, "Publishing metafields…", 0);
  }

  await publishFromStore(admin, shop, sourceGids, {
    startAfterGid,
    shouldAbort: () => throwIfCancelled(jobId, signal),
    onProgress: async (gid, done, total) => {
      const percent = total > 0 ? Math.round((done / total) * 100) : 0;
      await setJobProgress(
        jobId,
        `Writing metafields · ${done.toLocaleString()} of ${total.toLocaleString()} (${percent}%)`,
        percent,
        gid,
      );
    },
  });

  await drainPendingWebhooks(admin, shop);
  return `Updated ${sourceGids.length} products`;
}

export async function syncCatalogOnly(
  admin: AdminClient,
  shop: string,
  jobId: string,
  signal: AbortSignal,
): Promise<string> {
  await throwIfCancelled(jobId, signal);
  const job = await getJob(jobId);
  const onProgress = catalogJobProgress(jobId);
  const shouldAbort = () => throwIfCancelled(jobId, signal);
  await appendJobLog(
    jobId,
    `catalog copy start shop=${shop} resume=${job?.cursor ? "yes" : "no"}`,
  );
  await onProgress({
    message: job?.cursor
      ? "Resuming catalog sync from Shopify"
      : "Starting catalog sync from Shopify",
    phase: "start",
  });
  const catalog = await loadCatalog(admin, { onProgress, shouldAbort });
  const count = await persistCatalog(shop, catalog, {
    onProgress,
    shouldAbort,
  });
  await markCatalogSynced(shop);
  await drainPendingWebhooks(admin, shop);
  return `Synced ${count} products and ${catalog.collections.size} collections`;
}

export async function syncChangedCatalog(
  admin: AdminClient,
  shop: string,
  jobId: string,
  signal: AbortSignal,
): Promise<string> {
  await throwIfCancelled(jobId, signal);
  const state = await prisma.shopSyncState.findUnique({ where: { shop } });
  const since = state?.lastReconcileAt;
  if (!since) return syncCatalogOnly(admin, shop, jobId, signal);

  const onProgress = catalogJobProgress(jobId);
  const shouldAbort = () => throwIfCancelled(jobId, signal);
  await onProgress({
    message: "Syncing products changed since last reconcile",
    phase: "start",
  });
  const catalog = await loadCatalog(admin, { onProgress, shouldAbort });
  let updated = 0;
  const total = catalog.products.length;
  for (const product of catalog.products) {
    await throwIfCancelled(jobId, signal);
    const updatedAt = catalog.updatedAt.get(product.id);
    if (updatedAt && updatedAt.getTime() < since.getTime()) continue;
    const snapshot = catalog.snapshots.get(product.id);
    if (!snapshot) continue;
    await upsertProductRecord(shop, product.id, snapshot, updatedAt ?? null);
    await saveProfile(shop, product.id, await attributesForIngest(shop, snapshot));
    updated += 1;
    if (updated === 1 || updated % 25 === 0) {
      await onProgress({
        message: "Saving changed products",
        done: updated,
        total,
        phase: "save_products",
      });
    }
  }
  await markCatalogSynced(shop);
  return `Synced ${updated} changed products`;
}

export async function syncSelectedProducts(
  admin: AdminClient,
  shop: string,
  gids: string[],
): Promise<string> {
  for (const gid of gids) {
    const fetched = await fetchOneProduct(admin, gid);
    if (!fetched) continue;
    await upsertProductRecord(shop, gid, fetched.snapshot, fetched.updatedAt);
    await saveProfile(shop, gid, await attributesForIngest(shop, fetched.snapshot));
  }
  await recalculateProducts(admin, shop, gids);
  return `Synced ${gids.length} products`;
}

export async function rebuildSelected(
  admin: AdminClient,
  shop: string,
  gids: string[],
): Promise<string> {
  await recalculateProducts(admin, shop, gids);
  return `Rebuilt ${gids.length} products`;
}

export async function rebuildType(
  admin: AdminClient,
  shop: string,
  type: string,
): Promise<string> {
  const gids = (
    await prisma.productRecord.findMany({
      where: { shop, archived: false, status: "ACTIVE" },
      select: { gid: true },
    })
  ).map((row) => row.gid);
  await recalculateProducts(admin, shop, gids, { type });
  return `Rebuilt ${type} relationships for ${gids.length} products`;
}

export async function handleRelatedWebhook(
  topic: string,
  payload: Record<string, unknown>,
  admin: AdminClient,
  shop: string,
): Promise<string> {
  return handleCatalogEvent(admin, shop, topic, payload);
}

export async function relatedSettings(shop: string): Promise<RelatedProductsSettings> {
  const shopSettings = await getShopSettings(shop);
  return parseRelatedSettings(shopSettings.features["related-products"]);
}

export async function saveRelatedSettings(
  shop: string,
  next: RelatedProductsSettings,
): Promise<void> {
  const shopSettings = await getShopSettings(shop);
  shopSettings.features["related-products"] = next;
  await saveShopSettings(shop, shopSettings);
}

async function rebuildRelationshipsFromLocal(
  shop: string,
  jobId: string,
  signal: AbortSignal,
  settings: RelatedProductsSettings,
): Promise<void> {
  const products = await loadEngineProducts(shop);
  const total = products.length;
  await reportCountProgress(jobId, "Preparing products", 0, total);

  let prepared = 0;
  for (const product of products) {
    await throwIfCancelled(jobId, signal);
    await saveProfile(
      shop,
      product.id,
      product.attributes.length ? product.attributes : extractAttributes(product.snapshot),
    );
    prepared += 1;
    if (prepared === 1 || prepared === total || prepared % 50 === 0) {
      await reportCountProgress(jobId, "Preparing products", prepared, total);
    }
  }

  const edges = await generateRelationshipsAsync(products, {
    rules: settings.advanced_rules,
    shouldAbort: () => throwIfCancelled(jobId, signal),
    onProgress: (done, count) =>
      reportCountProgress(jobId, "Building relationships", done, count),
  });
  const bySource = groupEdges(edges);
  let done = 0;
  for (const product of products) {
    await throwIfCancelled(jobId, signal);
    await replaceAutoRelationships(shop, product.id, bySource.get(product.id) ?? []);
    done += 1;
    if (done === 1 || done === total || done % 50 === 0) {
      await reportCountProgress(jobId, "Saving relationships", done, total);
    }
  }
}

async function reportCountProgress(
  jobId: string,
  label: string,
  done: number,
  total: number,
): Promise<void> {
  const percent = total > 0 ? Math.round((done / total) * 100) : 0;
  await setJobProgress(
    jobId,
    `${label} · ${done.toLocaleString()} of ${total.toLocaleString()} (${percent}%)`,
    percent,
  );
}

async function markCatalogSynced(shop: string): Promise<void> {
  await prisma.shopSyncState.upsert({
    where: { shop },
    create: { shop, initialSyncStatus: "complete", lastReconcileAt: new Date() },
    update: { initialSyncStatus: "complete", lastReconcileAt: new Date() },
  });
}

function groupEdges(
  edges: Awaited<ReturnType<typeof generateRelationshipsAsync>>,
): Map<string, Awaited<ReturnType<typeof generateRelationshipsAsync>>> {
  const map = new Map<string, Awaited<ReturnType<typeof generateRelationshipsAsync>>>();
  for (const edge of edges) {
    const list = map.get(edge.sourceGid) ?? [];
    list.push(edge);
    map.set(edge.sourceGid, list);
  }
  return map;
}

export function shouldResumePublishing(
  message: string,
  cursorGid: string | null,
): boolean {
  if (!cursorGid?.startsWith("gid://shopify/Product/")) return false;
  const text = message.toLowerCase();
  if (
    text.includes("catalog") ||
    text.includes("sync") ||
    text.includes("scoring") ||
    text.includes("objects") ||
    text.includes("building relationship")
  ) {
    return false;
  }
  return (
    text.includes("metafield") ||
    text.includes("publishing") ||
    text.includes("failed:") ||
    text.includes("unauthorized") ||
    text.includes("error")
  );
}

function catalogJobProgress(jobId: string) {
  let lastAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: CatalogProgress | null = null;
  let lastPhase: string | undefined;
  let lastLoggedDone = -1;

  const flush = async (update: CatalogProgress) => {
    lastAt = Date.now();
    pending = null;
    const line = formatCatalogProgress(update);
    await setJobProgress(
      jobId,
      line,
      catalogJobPercent(update) ?? 0,
      update.gid,
    );
    const jumped =
      update.done != null &&
      (lastLoggedDone < 0 || update.done - lastLoggedDone >= 25000);
    if (update.phase !== lastPhase || jumped || update.done === update.total) {
      lastPhase = update.phase;
      lastLoggedDone = update.done ?? lastLoggedDone;
      await appendJobLog(jobId, `${line}${update.phase ? ` [${update.phase}]` : ""}`);
    }
  };

  return async (update: CatalogProgress) => {
    const force =
      update.done === 0 ||
      update.done == null ||
      (update.total != null && update.done === update.total);
    if (force) {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      await flush(update);
      return;
    }
    pending = update;
    const wait = Math.max(0, 750 - (Date.now() - lastAt));
    if (wait === 0) {
      await flush(update);
      return;
    }
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (pending) void flush(pending);
    }, wait);
  };
}
