import { setMetafields, type MetafieldSetInput } from "../../platform/metafields";
import type { AdminClient } from "../../platform/types";
import {
  MERCHKIT_NAMESPACE,
  RELATED_NAMESPACE,
} from "./definitions";
import { idsForType, rollupIds } from "./engine/pipeline";
import type { RelationshipEdge, RelationshipType } from "./intelligence/types";
import { acceptedTargets, applyLocalMetafieldWrites } from "./store";
import prisma from "../../db.server";
import { assertServiceAllows, isFeatureOn } from "../../control/service";
import { bumpUsage } from "../../control/usage";

const TYPE_TO_KEY: Record<string, string> = {
  similar: "similar",
  accessory: "accessories",
  compatible: "compatible",
  cross_sell: "cross_sell",
  alternative: "alternatives",
  upgrade: "upgrades",
};

export function metafieldWrites(
  sourceGid: string,
  edges: RelationshipEdge[],
): MetafieldSetInput[] {
  const accepted = edges.filter((edge) => edge.status === "accepted");
  const writes: MetafieldSetInput[] = [
    {
      ownerId: sourceGid,
      namespace: RELATED_NAMESPACE,
      key: "related_products",
      type: "list.product_reference",
      value: JSON.stringify(rollupIds(accepted)),
    },
  ];
  for (const [type, key] of Object.entries(TYPE_TO_KEY)) {
    writes.push({
      ownerId: sourceGid,
      namespace: MERCHKIT_NAMESPACE,
      key,
      type: "list.product_reference",
      value: JSON.stringify(idsForType(edges, type as RelationshipType)),
    });
  }
  return writes;
}

export async function publishProductRelationships(
  admin: AdminClient,
  shop: string,
  sourceGid: string,
  edges: RelationshipEdge[],
  locked: boolean,
): Promise<number> {
  if (locked) return 0;
  await assertServiceAllows(shop, "publish");
  if (!(await isFeatureOn(shop, "metafield_publish"))) return 0;
  const writes = metafieldWrites(sourceGid, edges);
  await setMetafields(admin, writes);
  await applyLocalMetafieldWrites(shop, sourceGid, writes);
  await bumpUsage(shop, "metafield_writes", writes.length);
  return writes.length;
}

export function publishResumeIndex(
  gids: string[],
  startAfterGid?: string | null,
): number {
  if (!startAfterGid) return 0;
  const index = gids.indexOf(startAfterGid);
  return index >= 0 ? index + 1 : 0;
}

export async function publishFromStore(
  admin: AdminClient,
  shop: string,
  sourceGids: string[],
  options?: {
    startAfterGid?: string | null;
    onProgress?: (gid: string, done: number, total: number) => Promise<void>;
    shouldAbort?: () => Promise<void>;
  },
): Promise<number> {
  const ordered = [...sourceGids].sort((left, right) => left.localeCompare(right));
  const records = await prisma.productRecord.findMany({
    where: { shop, gid: { in: ordered }, archived: false },
  });
  const byId = new Map(records.map((record) => [record.gid, record]));
  const startIndex = publishResumeIndex(ordered, options?.startAfterGid);
  const total = ordered.length;
  if (startIndex > 0) {
    await options?.onProgress?.(ordered[startIndex - 1], startIndex, total);
  }
  let written = 0;
  for (let index = startIndex; index < ordered.length; index += 1) {
    await options?.shouldAbort?.();
    const gid = ordered[index];
    const record = byId.get(gid);
    if (!record || record.locked || record.status !== "ACTIVE" || !record.published) {
      await options?.onProgress?.(gid, index + 1, total);
      continue;
    }
    const edges = await loadEdges(shop, gid);
    await publishProductRelationships(admin, shop, gid, edges, record.locked);
    written += 1;
    await options?.onProgress?.(gid, index + 1, total);
  }
  return written;
}

async function loadEdges(shop: string, sourceGid: string): Promise<RelationshipEdge[]> {
  const rows = await prisma.relationship.findMany({ where: { shop, sourceGid } });
  return rows.map((row) => ({
    sourceGid: row.sourceGid,
    targetGid: row.targetGid,
    type: row.type as RelationshipType,
    status: row.status as RelationshipEdge["status"],
    relevance: row.relevance,
    compatibility: row.compatibility,
    relationshipScore: row.relationshipScore,
    confidence: row.confidence,
    confidenceLevel: row.status === "rejected" ? "rejected" : "medium",
    evidence: JSON.parse(row.evidenceJson) as string[],
    conflicts: JSON.parse(row.conflictsJson) as string[],
    origin: row.origin as "auto" | "manual",
    locked: row.locked,
    position: row.position,
  }));
}

export async function publishCollectionRelated(
  admin: AdminClient,
  ownerId: string,
  collectionIds: string[],
  locked: boolean,
): Promise<void> {
  if (locked) return;
  await setMetafields(admin, [
    {
      ownerId,
      namespace: RELATED_NAMESPACE,
      key: "related_collections",
      type: "list.collection_reference",
      value: JSON.stringify(collectionIds),
    },
  ]);
}

export { acceptedTargets };
