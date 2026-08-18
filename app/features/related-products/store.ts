import prisma from "../../db.server";
import type {
  EngineProduct,
  ExtractedAttribute,
  ProductSnapshot,
  RelationshipEdge,
} from "./intelligence/types";
import { extractAttributes } from "./intelligence/extract";
import { merchandisingHash, parseSnapshot, snapshotFieldValue } from "./snapshot";
import { edgesToPersist } from "./engine/locks";

export async function upsertProductRecord(
  shop: string,
  gid: string,
  snapshot: ProductSnapshot,
  shopifyUpdatedAt: Date | null,
): Promise<{ created: boolean; changed: string[] }> {
  const existing = await prisma.productRecord.findUnique({
    where: { shop_gid: { shop, gid } },
  });
  const previous = existing ? parseSnapshot(existing.snapshot) : null;
  const hash = merchandisingHash(snapshot);
  const changed = diffFromPrevious(previous, snapshot);

  await prisma.productRecord.upsert({
    where: { shop_gid: { shop, gid } },
    create: {
      shop,
      gid,
      handle: snapshot.handle,
      title: snapshot.title,
      status: snapshot.status,
      published: snapshot.published,
      vendor: snapshot.vendor,
      productType: snapshot.productType,
      snapshot: JSON.stringify(snapshot),
      contentHash: hash,
      shopifyUpdatedAt,
      archived: false,
      locked: snapshot.locked,
      available: isAvailable(snapshot),
    },
    update: {
      handle: snapshot.handle,
      title: snapshot.title,
      status: snapshot.status,
      published: snapshot.published,
      vendor: snapshot.vendor,
      productType: snapshot.productType,
      snapshot: JSON.stringify(snapshot),
      contentHash: hash,
      shopifyUpdatedAt,
      archived: false,
      locked: snapshot.locked,
      available: isAvailable(snapshot),
    },
  });

  return { created: !existing, changed };
}

function diffFromPrevious(
  previous: ProductSnapshot | null,
  next: ProductSnapshot,
): string[] {
  if (!previous) return ["created"];
  const keys: (keyof ProductSnapshot)[] = [
    "title",
    "description",
    "category",
    "productType",
    "vendor",
    "tags",
    "collections",
    "options",
    "variants",
    "metafields",
    "status",
    "published",
    "handle",
    "primaryCollectionId",
    "inventory",
    "tracksInventory",
    "price",
    "locked",
  ];
  return keys.filter(
    (key) =>
      JSON.stringify(snapshotFieldValue(previous, key)) !==
      JSON.stringify(snapshotFieldValue(next, key)),
  );
}

export async function applyLocalMetafieldWrites(
  shop: string,
  ownerGid: string,
  writes: { namespace: string; key: string; type: string; value: string }[],
): Promise<void> {
  const record = await prisma.productRecord.findUnique({
    where: { shop_gid: { shop, gid: ownerGid } },
  });
  if (!record) return;
  const snapshot = parseSnapshot(record.snapshot);
  for (const write of writes) {
    const next = {
      namespace: write.namespace,
      key: write.key,
      type: write.type,
      value: write.value,
    };
    const index = snapshot.metafields.findIndex(
      (item) => item.namespace === write.namespace && item.key === write.key,
    );
    if (index >= 0) snapshot.metafields[index] = next;
    else snapshot.metafields.push(next);
  }
  await prisma.productRecord.update({
    where: { id: record.id },
    data: {
      snapshot: JSON.stringify(snapshot),
      contentHash: merchandisingHash(snapshot),
    },
  });
}

export async function archiveProduct(shop: string, gid: string): Promise<string[]> {
  const existing = await prisma.productRecord.findUnique({
    where: { shop_gid: { shop, gid } },
  });
  if (!existing) return [];
  await prisma.productRecord.update({
    where: { id: existing.id },
    data: { archived: true, status: "DELETED", published: false },
  });
  const related = await prisma.relationship.findMany({
    where: {
      shop,
      OR: [{ sourceGid: gid }, { targetGid: gid }],
    },
  });
  const impacted = new Set<string>();
  for (const edge of related) {
    if (edge.sourceGid !== gid) impacted.add(edge.sourceGid);
    if (edge.targetGid !== gid) impacted.add(edge.targetGid);
  }
  await prisma.relationship.deleteMany({
    where: {
      shop,
      OR: [{ sourceGid: gid }, { targetGid: gid }],
    },
  });
  return [...impacted];
}

export async function archiveMissingCatalogProducts(
  shop: string,
  presentGids: string[],
): Promise<void> {
  await prisma.$transaction([
    prisma.productRecord.updateMany({
      where: { shop, archived: false, gid: { notIn: presentGids } },
      data: { archived: true, status: "DELETED", published: false },
    }),
    prisma.relationship.deleteMany({
      where: {
        shop,
        OR: [
          { sourceGid: { notIn: presentGids } },
          { targetGid: { notIn: presentGids } },
        ],
      },
    }),
  ]);
}

export async function upsertCollectionRecord(
  shop: string,
  gid: string,
  handle: string,
  title: string,
  productGids: string[],
  locked: boolean,
  shopifyUpdatedAt: Date | null,
): Promise<void> {
  await prisma.collectionRecord.upsert({
    where: { shop_gid: { shop, gid } },
    create: {
      shop,
      gid,
      handle,
      title,
      productGids: JSON.stringify(productGids),
      locked,
      shopifyUpdatedAt,
      archived: false,
    },
    update: {
      handle,
      title,
      productGids: JSON.stringify(productGids),
      locked,
      shopifyUpdatedAt,
      archived: false,
    },
  });
}

export async function archiveCollection(shop: string, gid: string): Promise<void> {
  await prisma.collectionRecord.updateMany({
    where: { shop, gid },
    data: { archived: true },
  });
}

export async function saveProfile(
  shop: string,
  productGid: string,
  attributes: ExtractedAttribute[],
): Promise<void> {
  await prisma.$transaction([
    prisma.productAttribute.deleteMany({ where: { shop, productGid } }),
    ...(attributes.length
      ? [
          prisma.productAttribute.createMany({
            data: attributes.map((attribute) => ({
              shop,
              productGid,
              attribute: attribute.attribute,
              normalizedValue: attribute.normalizedValue,
              originalValue: attribute.originalValue,
              source: attribute.source,
              confidence: attribute.confidence,
            })),
          }),
        ]
      : []),
  ]);
}

export async function loadEngineProducts(
  shop: string,
  gids?: string[],
): Promise<EngineProduct[]> {
  const records = await prisma.productRecord.findMany({
    where: {
      shop,
      archived: false,
      ...(gids ? { gid: { in: gids } } : {}),
    },
  });
  const profiles = await prisma.productAttribute.findMany({
    where: {
      shop,
      ...(gids ? { productGid: { in: gids } } : {}),
    },
  });
  const byProduct = new Map<string, ExtractedAttribute[]>();
  for (const row of profiles) {
    const list = byProduct.get(row.productGid) ?? [];
    list.push({
      attribute: row.attribute,
      normalizedValue: row.normalizedValue,
      originalValue: row.originalValue,
      source: row.source,
      confidence: row.confidence,
    });
    byProduct.set(row.productGid, list);
  }

  return records.map((record) => {
    const snapshot = parseSnapshot(record.snapshot);
    return {
      id: record.gid,
      handle: record.handle,
      status: record.status,
      published: record.published,
      available: record.available,
      locked: record.locked,
      snapshot,
      attributes: byProduct.get(record.gid) ?? extractAttributes(snapshot),
    };
  });
}

export async function replaceAutoRelationships(
  shop: string,
  sourceGid: string,
  edges: RelationshipEdge[],
  type?: string,
): Promise<void> {
  const locked = await prisma.relationship.findMany({
    where: { shop, sourceGid, locked: true },
  });
  const lockedKeys = new Set(locked.map((row) => `${row.targetGid}:${row.type}`));
  const unlocked = edgesToPersist(edges, lockedKeys, type);
  await prisma.$transaction([
    prisma.relationship.deleteMany({
      where: {
        shop,
        sourceGid,
        locked: false,
        origin: "auto",
        ...(type ? { type } : {}),
      },
    }),
    ...(unlocked.length
      ? [
          prisma.relationship.createMany({
            data: unlocked.map((edge) => ({
              shop,
              sourceGid: edge.sourceGid,
              targetGid: edge.targetGid,
              type: edge.type,
              status: edge.status,
              relevance: edge.relevance,
              compatibility: edge.compatibility,
              relationshipScore: edge.relationshipScore,
              confidence: edge.confidence,
              evidenceJson: JSON.stringify(edge.evidence),
              conflictsJson: JSON.stringify(edge.conflicts),
              locked: false,
              origin: edge.origin,
              position: edge.position,
            })),
          }),
        ]
      : []),
  ]);
}

export async function acceptedTargets(
  shop: string,
  sourceGid: string,
  type?: string,
): Promise<string[]> {
  const rows = await prisma.relationship.findMany({
    where: {
      shop,
      sourceGid,
      status: "accepted",
      ...(type ? { type } : {}),
    },
    orderBy: [{ position: "asc" }, { relationshipScore: "desc" }],
  });
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const row of rows) {
    if (seen.has(row.targetGid)) continue;
    seen.add(row.targetGid);
    ids.push(row.targetGid);
  }
  return ids;
}

function isAvailable(snapshot: ProductSnapshot): boolean {
  if (snapshot.status !== "ACTIVE" || !snapshot.published) return false;
  if (!snapshot.tracksInventory) return true;
  if (snapshot.inventory == null) return true;
  return snapshot.inventory > 0;
}

export async function getShopSyncState(shop: string) {
  return prisma.shopSyncState.upsert({
    where: { shop },
    create: { shop },
    update: {},
  });
}

export async function touchWebhook(shop: string): Promise<void> {
  await prisma.shopSyncState.upsert({
    where: { shop },
    create: { shop, lastWebhookAt: new Date(), webhookHealth: "ok" },
    update: { lastWebhookAt: new Date(), webhookHealth: "ok" },
  });
}
