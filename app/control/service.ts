import prisma from "../db.server";
import { loadAccount } from "./accounts";
import { currentDay, effectiveAiLimitsFromPlan } from "./anthropic-keys.server";
import { currentPeriod, usageValue } from "./usage";
import { formatUnknownErrorSync } from "../platform/errors";
import {
  defaultPlanFeatures,
  isUnlimited,
  type FeatureKey,
  type FeatureMode,
  type PlanFeatures,
} from "./types";

export class ServiceBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServiceBlockedError";
  }
}

export type ProcessingKind = "jobs" | "webhooks" | "publish";

export async function assertServiceAllows(
  shop: string,
  kind: ProcessingKind,
): Promise<void> {
  const account = await loadAccount(shop);
  if (!account) return;
  if (account.uninstalledAt) {
    throw new ServiceBlockedError("Store is uninstalled");
  }
  if (account.subscriptionStatus === "trial" && account.trialEndsAt) {
    if (new Date(account.trialEndsAt) <= new Date()) {
      await prisma.shopAccount.updateMany({
        where: { shop, subscriptionStatus: "trial", trialEndsAt: { lte: new Date() } },
        data: { subscriptionStatus: "expired" },
      });
      throw new ServiceBlockedError("Trial has expired");
    }
  }
  if (account.subscriptionStatus !== "trial" && account.subscriptionStatus !== "active") {
    throw new ServiceBlockedError(`Subscription is ${account.subscriptionStatus}`);
  }
  switch (account.serviceStatus) {
    case "active":
      break;
    case "maintenance":
      if (kind === "jobs") {
        throw new ServiceBlockedError("Service is in maintenance");
      }
      break;
    case "paused":
    case "suspended":
    case "blocked":
      throw new ServiceBlockedError(`Service is ${account.serviceStatus}`);
    default: {
      const _never: never = account.serviceStatus;
      throw new ServiceBlockedError(`Unknown service status ${_never}`);
    }
  }
  if (kind === "publish" && !account.publishEnabled) {
    throw new ServiceBlockedError("Publishing is disabled");
  }
  if (kind === "webhooks" && !account.webhookProcessingEnabled) {
    throw new ServiceBlockedError("Webhook processing is disabled");
  }
}

export async function resolvedFeatures(shop: string): Promise<PlanFeatures> {
  const account = await loadAccount(shop);
  if (!account) return defaultPlanFeatures();
  const overrides = await prisma.featureOverride.findMany({ where: { shop } });
  const next = { ...account.features };
  for (const row of overrides) {
    const key = row.featureKey as FeatureKey;
    if (!(key in next)) continue;
    if (row.mode === "enable") next[key] = true;
    if (row.mode === "disable") next[key] = false;
  }
  return next;
}

export async function isFeatureOn(shop: string, key: FeatureKey): Promise<boolean> {
  const features = await resolvedFeatures(shop);
  return features[key] !== false;
}

export async function setFeatureOverride(
  shop: string,
  featureKey: FeatureKey,
  mode: FeatureMode,
): Promise<void> {
  if (mode === "default") {
    await prisma.featureOverride.deleteMany({ where: { shop, featureKey } });
    return;
  }
  await prisma.featureOverride.upsert({
    where: { shop_featureKey: { shop, featureKey } },
    create: { shop, featureKey, mode },
    update: { mode },
  });
}

export async function aiEnrichmentAllowed(shop: string): Promise<boolean> {
  const account = await loadAccount(shop);
  if (!account) return true;
  const limits = effectiveAiLimitsFromPlan(account.limits);
  if (limits.monthly != null) {
    const used = await usageValue(shop, "ai_enrichment", currentPeriod());
    if (used >= limits.monthly) return false;
  }
  if (limits.daily != null) {
    const used = await usageValue(shop, "ai_enrichment", currentDay());
    if (used >= limits.daily) return false;
  }
  return true;
}

export async function assertPlanAllowsRebuild(shop: string): Promise<void> {
  const account = await loadAccount(shop);
  if (!account) return;
  if (isUnlimited(account.limits.rebuildLimit)) return;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const used = await prisma.jobRun.count({
    where: {
      shop,
      featureId: { in: ["related-products", "catalog-sync"] },
      startedAt: { gte: start },
    },
  });
  if (account.limits.rebuildLimit != null && used >= account.limits.rebuildLimit) {
    throw new ServiceBlockedError("Daily rebuild limit reached");
  }
}

export async function assertPlanAllowsProducts(
  shop: string,
  productCount: number,
): Promise<void> {
  const account = await loadAccount(shop);
  if (!account) return;
  if (isUnlimited(account.limits.maxProducts)) return;
  if (
    account.limits.maxProducts != null &&
    productCount > account.limits.maxProducts
  ) {
    throw new ServiceBlockedError("Product limit reached for this plan");
  }
}

export function actionError(error: unknown): { ok: false; message: string } {
  if (error instanceof ServiceBlockedError) {
    return { ok: false, message: error.message };
  }
  return {
    ok: false,
    message: formatUnknownErrorSync(error),
  };
}
