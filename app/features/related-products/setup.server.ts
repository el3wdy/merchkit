import prisma from "../../db.server";
import { getShopSettings } from "../../platform/shop-settings";
import { relatedMetafieldDefinitions } from "./definitions";
import { catalogMetrics } from "./local-review.server";
import {
  rankSampleProduct,
  SETUP_STEPS,
  type SampleProduct,
  type SetupProgress,
  type SetupStepId,
} from "./setup";

export async function loadSetupProgress(shop: string): Promise<SetupProgress> {
  const [metrics, settings, managed, sampleProduct] = await Promise.all([
    catalogMetrics(shop),
    getShopSettings(shop),
    prisma.managedMetafield.count({ where: { shop } }),
    pickSampleProduct(shop),
  ]);

  const metafieldsReady = managed >= relatedMetafieldDefinitions.length;
  const catalogReady = metrics.initialSyncStatus === "complete";
  const relationshipsReady = catalogReady && metrics.relationships > 0;
  const storefrontConfirmed = Boolean(settings.setup?.storefrontConfirmed);
  const rulesConfigured = Boolean(settings.setup?.rulesConfigured) || relationshipsReady;

  const flags: Record<SetupStepId, boolean> = {
    connect: true,
    metafields: metafieldsReady,
    catalog: catalogReady,
    relationships: relationshipsReady,
    storefront: storefrontConfirmed,
  };

  const currentId =
    SETUP_STEPS.find((step) => !flags[step.id])?.id ?? "storefront";
  const doneCount = SETUP_STEPS.filter((step) => flags[step.id]).length;
  const complete = SETUP_STEPS.every((step) => flags[step.id]);

  return {
    complete,
    currentId,
    doneCount,
    total: SETUP_STEPS.length,
    metafieldsReady,
    catalogReady,
    relationshipsReady,
    storefrontConfirmed,
    rulesConfigured,
    sampleProduct,
  };
}

async function pickSampleProduct(shop: string): Promise<SampleProduct | null> {
  const live = await prisma.productRecord.findMany({
    where: {
      shop,
      archived: false,
      status: "ACTIVE",
      published: true,
    },
    orderBy: [{ available: "desc" }, { title: "asc" }],
    take: 80,
  });
  if (!live.length) return null;

  const gids = live.map((row) => row.gid);
  const edges = await prisma.relationship.findMany({
    where: { shop, sourceGid: { in: gids }, status: "accepted" },
    select: { sourceGid: true },
  });
  const related = new Map<string, number>();
  for (const edge of edges) {
    related.set(edge.sourceGid, (related.get(edge.sourceGid) ?? 0) + 1);
  }
  const ranked = rankSampleProduct(
    live.map((row) => ({
      ...row,
      relatedCount: related.get(row.gid) ?? 0,
    })),
  );
  if (!ranked) return null;
  return {
    id: ranked.gid,
    title: ranked.title || ranked.handle,
    handle: ranked.handle,
    status: ranked.status,
    published: ranked.published,
    available: ranked.available,
  };
}
