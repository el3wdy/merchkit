import type { RelationshipType } from "./intelligence/types";
import prisma from "../../db.server";
import { setMetafields } from "../../platform/metafields";
import type { AdminClient } from "../../platform/types";
import { RELATED_NAMESPACE } from "./definitions";
import { applyLocalMetafieldWrites } from "./store";
import { assertServiceAllows } from "../../control/service";

async function assertRelationshipProducts(
  shop: string,
  sourceGid: string,
  targetGid: string,
): Promise<void> {
  if (!sourceGid || !targetGid || sourceGid === targetGid) {
    throw new Error("Choose two different products");
  }
  const products = await prisma.productRecord.findMany({
    where: { shop, gid: { in: [sourceGid, targetGid] }, archived: false },
    select: { gid: true },
  });
  if (products.length !== 2) {
    throw new Error("Both products must belong to this active store catalog");
  }
}

export async function addManualRelationship(
  shop: string,
  sourceGid: string,
  targetGid: string,
  type: RelationshipType,
  lock = true,
): Promise<void> {
  await assertServiceAllows(shop, "publish");
  await assertRelationshipProducts(shop, sourceGid, targetGid);
  await prisma.relationship.upsert({
    where: {
      shop_sourceGid_targetGid_type: { shop, sourceGid, targetGid, type },
    },
    create: {
      shop,
      sourceGid,
      targetGid,
      type,
      status: "accepted",
      origin: "manual",
      locked: lock,
      relevance: 1,
      compatibility: 1,
      relationshipScore: 1,
      confidence: 1,
      evidenceJson: JSON.stringify(["merchant added"]),
      conflictsJson: "[]",
    },
    update: {
      status: "accepted",
      origin: "manual",
      locked: lock,
      evidenceJson: JSON.stringify(["merchant added"]),
      conflictsJson: "[]",
    },
  });
  await recordSignal(shop, sourceGid, targetGid, type, "add");
}

export async function changeRelationshipType(
  shop: string,
  sourceGid: string,
  targetGid: string,
  fromType: string,
  toType: RelationshipType,
): Promise<void> {
  await assertServiceAllows(shop, "publish");
  await assertRelationshipProducts(shop, sourceGid, targetGid);
  if (fromType === toType) return;
  const existing = await prisma.relationship.findUnique({
    where: {
      shop_sourceGid_targetGid_type: { shop, sourceGid, targetGid, type: fromType },
    },
  });
  await addManualRelationship(shop, sourceGid, targetGid, toType, existing?.locked ?? true);
  if (existing) {
    await prisma.relationship.delete({ where: { id: existing.id } });
  }
}

export async function removeRelationship(
  shop: string,
  sourceGid: string,
  targetGid: string,
  type: string,
): Promise<void> {
  await assertServiceAllows(shop, "publish");
  await assertRelationshipProducts(shop, sourceGid, targetGid);
  const existing = await prisma.relationship.findUnique({
    where: {
      shop_sourceGid_targetGid_type: { shop, sourceGid, targetGid, type },
    },
  });
  if (existing?.locked) {
    await prisma.relationship.update({
      where: { id: existing.id },
      data: { status: "rejected", origin: "manual" },
    });
  } else {
    await prisma.relationship.deleteMany({
      where: { shop, sourceGid, targetGid, type },
    });
  }
  await recordSignal(shop, sourceGid, targetGid, type, "remove");
}

export async function lockRelationship(
  shop: string,
  sourceGid: string,
  targetGid: string,
  type: string,
  locked: boolean,
): Promise<void> {
  await assertServiceAllows(shop, "publish");
  await assertRelationshipProducts(shop, sourceGid, targetGid);
  await prisma.relationship.updateMany({
    where: { shop, sourceGid, targetGid, type },
    data: { locked },
  });
  await recordSignal(shop, sourceGid, targetGid, type, locked ? "lock" : "unlock");
}

export async function excludeRelationship(
  shop: string,
  sourceGid: string,
  targetGid: string,
  type: RelationshipType,
): Promise<void> {
  await assertServiceAllows(shop, "publish");
  await assertRelationshipProducts(shop, sourceGid, targetGid);
  await prisma.relationship.upsert({
    where: {
      shop_sourceGid_targetGid_type: { shop, sourceGid, targetGid, type },
    },
    create: {
      shop,
      sourceGid,
      targetGid,
      type,
      status: "rejected",
      origin: "manual",
      locked: true,
      evidenceJson: JSON.stringify(["merchant excluded"]),
      conflictsJson: "[]",
    },
    update: { status: "rejected", origin: "manual", locked: true },
  });
  await recordSignal(shop, sourceGid, targetGid, type, "exclude");
}

export async function reorderRelationships(
  shop: string,
  sourceGid: string,
  orderedTargetGids: string[],
): Promise<void> {
  await assertServiceAllows(shop, "publish");
  const product = await prisma.productRecord.findFirst({
    where: { shop, gid: sourceGid, archived: false },
    select: { id: true },
  });
  if (!product) throw new Error("Product does not belong to this active store catalog");
  let position = 0;
  for (const targetGid of orderedTargetGids) {
    await prisma.relationship.updateMany({
      where: { shop, sourceGid, targetGid, status: "accepted" },
      data: { position, origin: "manual", locked: true },
    });
    position += 1;
  }
  await recordSignal(shop, sourceGid, sourceGid, "similar", "reorder");
}

export async function setProductLock(
  admin: AdminClient,
  shop: string,
  sourceGid: string,
  locked: boolean,
): Promise<void> {
  await assertServiceAllows(shop, "publish");
  const updated = await prisma.productRecord.updateMany({
    where: { shop, gid: sourceGid },
    data: { locked },
  });
  if (updated.count !== 1) throw new Error("Product does not belong to this store catalog");
  const writes = [
    {
      ownerId: sourceGid,
      namespace: RELATED_NAMESPACE,
      key: "related_products_locked",
      type: "boolean",
      value: locked ? "true" : "false",
    },
  ];
  await setMetafields(admin, writes);
  await applyLocalMetafieldWrites(shop, sourceGid, writes);
  await recordSignal(shop, sourceGid, sourceGid, "similar", locked ? "lock_product" : "unlock_product");
}

async function recordSignal(
  shop: string,
  sourceGid: string,
  targetGid: string,
  type: string,
  action: string,
): Promise<void> {
  await prisma.merchantSignal.create({
    data: { shop, sourceGid, targetGid, type, action },
  });
}
