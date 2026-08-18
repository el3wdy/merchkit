import prisma from "../db.server";
import { loadPlatformSettings } from "./config";
import { countOpenFailedJobs, storeHealth } from "./health";
import { currentPeriod, platformUsage } from "./usage";

export type DashboardFilters = {
  from?: string;
  to?: string;
  planId?: string;
  subscriptionStatus?: string;
  serviceStatus?: string;
  country?: string;
  currency?: string;
};

function accountWhere(filters: DashboardFilters) {
  return {
    ...(filters.planId ? { planId: filters.planId } : {}),
    ...(filters.subscriptionStatus
      ? { subscriptionStatus: filters.subscriptionStatus }
      : {}),
    ...(filters.serviceStatus ? { serviceStatus: filters.serviceStatus } : {}),
    ...(filters.country ? { country: filters.country } : {}),
    ...(filters.currency ? { currency: filters.currency } : {}),
  };
}

function inRange(from?: string, to?: string) {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: new Date(from) } : {}),
    ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
  };
}

export async function dashboardMetrics(filters: DashboardFilters) {
  const where = accountWhere(filters);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const soon = new Date();
  soon.setDate(soon.getDate() + 7);
  const range = inRange(filters.from, filters.to);

  const [
    totalStores,
    activeStores,
    trialStores,
    payingStores,
    suspendedStores,
    cancelledStores,
    uninstalledStores,
    products,
    relationships,
    published,
    productsWithRel,
    webhookToday,
    failedWebhooks,
    rebuildJobs,
    failedJobs,
    trialsEnding,
    accounts,
    plans,
  ] = await Promise.all([
    prisma.shopAccount.count({ where }),
    prisma.shopAccount.count({
      where: { ...where, uninstalledAt: null, serviceStatus: "active" },
    }),
    prisma.shopAccount.count({
      where: { ...where, subscriptionStatus: "trial", uninstalledAt: null },
    }),
    prisma.shopAccount.count({
      where: {
        ...where,
        subscriptionStatus: "active",
        uninstalledAt: null,
        isInternal: false,
        isTest: false,
      },
    }),
    prisma.shopAccount.count({
      where: { ...where, subscriptionStatus: "suspended" },
    }),
    prisma.shopAccount.count({
      where: { ...where, subscriptionStatus: "cancelled" },
    }),
    prisma.shopAccount.count({
      where: { ...where, uninstalledAt: { not: null } },
    }),
    prisma.productRecord.count({ where: { archived: false } }),
    prisma.relationship.count(),
    prisma.relationship.count({ where: { status: "accepted" } }),
    prisma.relationship.groupBy({
      by: ["shop", "sourceGid"],
      where: { status: "accepted" },
    }),
    prisma.webhookEvent.count({ where: { receivedAt: { gte: today } } }),
    prisma.webhookEvent.count({ where: { status: "failed" } }),
    prisma.jobRun.count({
      where: {
        featureId: { in: ["related-products", "catalog-sync"] },
        ...(range ? { startedAt: range } : {}),
      },
    }),
    prisma.jobRun.count({
      where: { status: "error", ...(range ? { startedAt: range } : {}) },
    }),
    prisma.shopAccount.count({
      where: {
        ...where,
        subscriptionStatus: "trial",
        trialEndsAt: { gte: new Date(), lte: soon },
      },
    }),
    prisma.shopAccount.findMany({
      where: { ...where, uninstalledAt: null, isInternal: false, isTest: false },
      select: {
        planId: true,
        subscriptionStatus: true,
        customPriceCents: true,
        cancelledAt: true,
      },
    }),
    prisma.plan.findMany(),
  ]);

  const planPrice = new Map(plans.map((plan) => [plan.id, plan.monthlyPriceCents]));
  let mrr = 0;
  let churned = 0;
  for (const account of accounts) {
    const price = account.customPriceCents ?? (account.planId ? planPrice.get(account.planId) ?? 0 : 0);
    if (account.subscriptionStatus === "active" || account.subscriptionStatus === "past_due") {
      mrr += price;
    }
    if (account.subscriptionStatus === "cancelled") churned += 1;
  }
  const paying = accounts.filter((row) => row.subscriptionStatus === "active").length;
  const churn = paying + churned === 0 ? 0 : churned / (paying + churned);
  const usage = await platformUsage(currentPeriod());

  return {
    totalStores,
    activeStores,
    trialStores,
    payingStores,
    suspendedStores,
    cancelledStores,
    uninstalledStores,
    products,
    relationships,
    published,
    productsWithoutRelationships: Math.max(0, products - productsWithRel.length),
    webhookToday,
    failedWebhooks,
    rebuildJobs,
    failedJobs,
    aiUsage: usage.ai_enrichment?.count ?? 0,
    shopifyApiUsage: usage.shopify_api?.count ?? 0,
    mrr,
    arr: mrr * 12,
    activeSubscriptions: payingStores,
    churn,
    trialsEndingSoon: trialsEnding,
  };
}

export async function storeOpsSnapshot(shop: string) {
  const settings = await loadPlatformSettings();
  const [
    products,
    activeProducts,
    draftProducts,
    archivedProducts,
    relationships,
    accepted,
    locked,
    manual,
    pendingWebhooks,
    failedWebhooks,
    lastRebuild,
    lastCatalog,
    state,
    productsWithRel,
  ] = await Promise.all([
    prisma.productRecord.count({ where: { shop, archived: false } }),
    prisma.productRecord.count({ where: { shop, archived: false, status: "ACTIVE" } }),
    prisma.productRecord.count({ where: { shop, archived: false, status: "DRAFT" } }),
    prisma.productRecord.count({ where: { shop, archived: true } }),
    prisma.relationship.count({ where: { shop } }),
    prisma.relationship.count({ where: { shop, status: "accepted" } }),
    prisma.relationship.count({ where: { shop, locked: true } }),
    prisma.relationship.count({ where: { shop, origin: "manual" } }),
    prisma.webhookEvent.count({
      where: { shop, status: { in: ["pending", "retrying", "processing"] } },
    }),
    prisma.webhookEvent.count({ where: { shop, status: "failed" } }),
    prisma.jobRun.findFirst({
      where: { shop, featureId: "related-products" },
      orderBy: { startedAt: "desc" },
    }),
    prisma.jobRun.findFirst({
      where: { shop, featureId: "catalog-sync" },
      orderBy: { startedAt: "desc" },
    }),
    prisma.shopSyncState.findUnique({ where: { shop } }),
    prisma.relationship.groupBy({
      by: ["sourceGid"],
      where: { shop, status: "accepted" },
    }),
  ]);
  const coverage = products === 0 ? 0 : productsWithRel.length / products;
  const failedJobs = countOpenFailedJobs([lastRebuild, lastCatalog]);
  return {
    products,
    activeProducts,
    draftProducts,
    archivedProducts,
    relationships,
    accepted,
    locked,
    manual,
    pendingWebhooks,
    failedWebhooks,
    failedJobs,
    lastRebuild,
    lastCatalog,
    lastWebhookAt: state?.lastWebhookAt?.toISOString() ?? null,
    lastReconcileAt: state?.lastReconcileAt?.toISOString() ?? null,
    webhookHealth: state?.webhookHealth ?? "unknown",
    initialSyncStatus: state?.initialSyncStatus ?? "pending",
    coverage,
    productsWithRelationships: productsWithRel.length,
    productsWithoutRelationships: Math.max(0, products - productsWithRel.length),
    health: storeHealth({
      serviceStatus: "active",
      uninstalledAt: null,
      webhookHealth: state?.webhookHealth ?? "unknown",
      failedJobs,
      failedWebhooks,
      lastWebhookAt: state?.lastWebhookAt?.toISOString() ?? null,
      lastRebuildAt: lastRebuild?.finishedAt?.toISOString() ?? lastRebuild?.startedAt.toISOString() ?? null,
      coverage,
      webhookStaleHours: settings.webhookStaleHours,
      catalogStaleHours: settings.catalogStaleHours,
    }),
  };
}

/** Shops with failed jobs, failed webhooks, or non-ok webhook health. */
export async function shopsNeedingAttention(): Promise<string[]> {
  const [errorJobs, failedWebhooks, unhealthy] = await Promise.all([
    prisma.jobRun.findMany({
      where: {
        status: "error",
        featureId: { in: ["related-products", "catalog-sync"] },
      },
      distinct: ["shop", "featureId"],
      select: { shop: true, featureId: true },
    }),
    prisma.webhookEvent.findMany({
      where: { status: "failed" },
      distinct: ["shop"],
      select: { shop: true },
    }),
    prisma.shopSyncState.findMany({
      where: { NOT: { webhookHealth: "ok" } },
      select: { shop: true },
    }),
  ]);
  const openFailedJobShops: string[] = [];
  for (const row of errorJobs) {
    const latest = await prisma.jobRun.findFirst({
      where: { shop: row.shop, featureId: row.featureId },
      orderBy: { startedAt: "desc" },
      select: { status: true },
    });
    if (latest?.status === "error") openFailedJobShops.push(row.shop);
  }
  return [
    ...new Set([
      ...openFailedJobShops,
      ...failedWebhooks.map((row) => row.shop),
      ...unhealthy.map((row) => row.shop),
    ]),
  ];
}
