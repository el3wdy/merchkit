import type { Prisma } from "@prisma/client";
import prisma from "../../db.server";
import { parseSnapshot } from "./snapshot";

export const PRODUCT_PAGE_SIZE = 25;

export type LocalProductRow = {
  id: string;
  title: string;
  handle: string;
  status: string;
  locked: boolean;
  relatedCount: number;
  types: string[];
  vendor: string;
  productType: string;
  imageUrl: string | null;
  lastGeneratedAt: string | null;
};

export type ProductListFilters = {
  query?: string;
  status?: string;
  related?: string;
  automation?: string;
  productType?: string;
  vendor?: string;
  offset?: number;
  take?: number;
};

export async function listLocalProducts(
  shop: string,
  queryOrFilters: string | ProductListFilters = "",
  offsetArg = 0,
  takeArg = PRODUCT_PAGE_SIZE,
): Promise<{ items: LocalProductRow[]; total: number; hasNextPage: boolean }> {
  const filters: ProductListFilters =
    typeof queryOrFilters === "string"
      ? { query: queryOrFilters, offset: offsetArg, take: takeArg }
      : queryOrFilters;
  const query = filters.query ?? "";
  const offset = filters.offset ?? 0;
  const take = filters.take ?? PRODUCT_PAGE_SIZE;

  const where: Prisma.ProductRecordWhereInput = {
    shop,
    archived: false,
    ...(query
      ? {
          OR: [
            { title: { contains: query } },
            { handle: { contains: query } },
            { gid: { contains: query } },
          ],
        }
      : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.vendor ? { vendor: filters.vendor } : {}),
    ...(filters.productType ? { productType: filters.productType } : {}),
    ...(filters.automation === "locked" ? { locked: true } : {}),
    ...(filters.automation === "automatic" ? { locked: false } : {}),
  };

  if (filters.related === "with" || filters.related === "none") {
    const related = await prisma.relationship.findMany({
      where: { shop, status: "accepted" },
      select: { sourceGid: true },
      distinct: ["sourceGid"],
    });
    const gids = related.map((row) => row.sourceGid);
    where.gid = filters.related === "with" ? { in: gids } : { notIn: gids };
  }

  const [total, records] = await Promise.all([
    prisma.productRecord.count({ where }),
    prisma.productRecord.findMany({
      where,
      orderBy: { title: "asc" },
      skip: offset,
      take,
    }),
  ]);
  const gids = records.map((row) => row.gid);
  const edges = await prisma.relationship.findMany({
    where: { shop, sourceGid: { in: gids }, status: "accepted" },
    select: { sourceGid: true, type: true, updatedAt: true },
  });
  const counts = new Map<string, { count: number; types: Set<string>; last: Date | null }>();
  for (const edge of edges) {
    const current = counts.get(edge.sourceGid) ?? {
      count: 0,
      types: new Set<string>(),
      last: null as Date | null,
    };
    current.count += 1;
    current.types.add(edge.type);
    if (!current.last || edge.updatedAt > current.last) current.last = edge.updatedAt;
    counts.set(edge.sourceGid, current);
  }
  return {
    total,
    hasNextPage: offset + take < total,
    items: records.map((record) => {
      const snapshot = parseSnapshot(record.snapshot);
      const stats = counts.get(record.gid);
      return {
        id: record.gid,
        title: snapshot.title || record.title || record.handle,
        handle: record.handle,
        status: record.status,
        locked: record.locked,
        relatedCount: stats?.count ?? 0,
        types: [...(stats?.types ?? [])],
        vendor: snapshot.vendor || record.vendor || "",
        productType: snapshot.productType || record.productType || "",
        imageUrl: snapshot.imageUrl || null,
        lastGeneratedAt: stats?.last?.toISOString() ?? null,
      };
    }),
  };
}

export async function listProductFacets(shop: string) {
  const [vendors, types] = await Promise.all([
    prisma.productRecord.groupBy({
      by: ["vendor"],
      where: { shop, archived: false, vendor: { not: "" } },
      orderBy: { vendor: "asc" },
    }),
    prisma.productRecord.groupBy({
      by: ["productType"],
      where: { shop, archived: false, productType: { not: "" } },
      orderBy: { productType: "asc" },
    }),
  ]);
  return {
    vendors: vendors.map((row) => row.vendor).filter(Boolean),
    productTypes: types.map((row) => row.productType).filter(Boolean),
  };
}

export async function loadProductReview(shop: string, gid: string) {
  const record = await prisma.productRecord.findUnique({
    where: { shop_gid: { shop, gid } },
  });
  if (!record) return null;
  const snapshot = parseSnapshot(record.snapshot);
  const attributes = await prisma.productAttribute.findMany({
    where: { shop, productGid: gid },
  });
  const relationships = await prisma.relationship.findMany({
    where: { shop, sourceGid: gid },
    orderBy: [{ position: "asc" }, { relationshipScore: "desc" }],
  });
  const targetIds = relationships.map((row) => row.targetGid);
  const targets = await prisma.productRecord.findMany({
    where: { shop, gid: { in: targetIds } },
  });
  const targetMap = new Map(
    targets.map((row) => {
      const snap = parseSnapshot(row.snapshot);
      return [
        row.gid,
        {
          title: snap.title || row.handle,
          vendor: snap.vendor || row.vendor || "",
          imageUrl: snap.imageUrl || null,
        },
      ];
    }),
  );
  return {
    id: record.gid,
    title: snapshot.title || record.title,
    handle: record.handle,
    status: record.status,
    locked: record.locked,
    published: record.published,
    snapshot,
    imageUrl: snapshot.imageUrl || null,
    attributes,
    relationships: relationships.map((row) => {
      const target = targetMap.get(row.targetGid);
      return {
        targetGid: row.targetGid,
        targetTitle: target?.title ?? row.targetGid,
        targetVendor: target?.vendor ?? "",
        targetImageUrl: target?.imageUrl ?? null,
        type: row.type,
        status: row.status,
        score: row.relationshipScore,
        confidence: row.confidence,
        evidence: JSON.parse(row.evidenceJson) as string[],
        conflicts: JSON.parse(row.conflictsJson) as string[],
        locked: row.locked,
        origin: row.origin,
        position: row.position,
      };
    }),
  };
}

export async function catalogMetrics(shop: string) {
  const [products, collections, relationships, relatedSources, pending, failed, state] =
    await Promise.all([
      prisma.productRecord.count({ where: { shop, archived: false } }),
      prisma.collectionRecord.count({ where: { shop, archived: false } }),
      prisma.relationship.count({ where: { shop, status: "accepted" } }),
      prisma.relationship.findMany({
        where: { shop, status: "accepted" },
        distinct: ["sourceGid"],
        select: { sourceGid: true },
      }),
      prisma.webhookEvent.count({ where: { shop, status: { in: ["pending", "retrying"] } } }),
      prisma.webhookEvent.count({ where: { shop, status: "failed" } }),
      prisma.shopSyncState.findUnique({ where: { shop } }),
    ]);
  return {
    products,
    collections,
    relationships,
    productsWithRelationships: relatedSources.length,
    pendingWebhooks: pending,
    failedWebhooks: failed,
    lastWebhookAt: state?.lastWebhookAt?.toISOString() ?? null,
    lastReconcileAt: state?.lastReconcileAt?.toISOString() ?? null,
    webhookHealth: state?.webhookHealth ?? "unknown",
    initialSyncStatus: state?.initialSyncStatus ?? "pending",
  };
}
