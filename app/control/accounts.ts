import prisma from "../db.server";
import { loadPlatformSettings } from "./config";
import { recordActivity } from "./activity";
import {
  parseFeatures,
  parseLimits,
  type PlanFeatures,
  type PlanLimits,
  type ServiceStatus,
  type SubscriptionStatus,
} from "./types";

export type ShopAccountView = {
  id: string;
  shop: string;
  name: string;
  email: string | null;
  ownerName: string | null;
  country: string | null;
  currency: string | null;
  storeUrl: string | null;
  planId: string | null;
  planHandle: string | null;
  planName: string | null;
  monthlyPriceCents: number;
  subscriptionStatus: SubscriptionStatus;
  serviceStatus: ServiceStatus;
  publishEnabled: boolean;
  webhookProcessingEnabled: boolean;
  trialEndsAt: string | null;
  cancelledAt: string | null;
  pausedAt: string | null;
  isInternal: boolean;
  isTest: boolean;
  installedAt: string;
  uninstalledAt: string | null;
  lastActivityAt: string | null;
  assignedStaffId: string | null;
  priority: string | null;
  tags: string;
  followUpAt: string | null;
  limits: PlanLimits;
  hasLimitOverrides: boolean;
  features: PlanFeatures;
};

function asStatus<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export async function defaultPlan() {
  const settings = await loadPlatformSettings();
  const plan =
    (await prisma.plan.findUnique({ where: { handle: settings.defaultPlanHandle } })) ??
    (await prisma.plan.findFirst({ orderBy: { sortOrder: "asc" } }));
  if (!plan) throw new Error("No plans configured");
  return plan;
}

export async function ensureShopAccount(
  shop: string,
  extras?: {
    name?: string;
    email?: string | null;
    ownerName?: string | null;
    country?: string | null;
    currency?: string | null;
    shopifyStoreGid?: string | null;
    storeUrl?: string | null;
  },
): Promise<void> {
  const existing = await prisma.shopAccount.findUnique({ where: { shop } });
  if (existing) {
    const reactivating = Boolean(existing.uninstalledAt);
    const plan = existing.planId
      ? await prisma.plan.findUnique({ where: { id: existing.planId } })
      : null;
    const isTrialStillValid = Boolean(existing.trialEndsAt && existing.trialEndsAt > new Date());
    await prisma.shopAccount.update({
      where: { shop },
      data: {
        ...(extras?.name ? { name: extras.name } : {}),
        ...(extras?.email !== undefined ? { email: extras.email } : {}),
        ...(extras?.ownerName !== undefined ? { ownerName: extras.ownerName } : {}),
        ...(extras?.country !== undefined ? { country: extras.country } : {}),
        ...(extras?.currency !== undefined ? { currency: extras.currency } : {}),
        ...(extras?.shopifyStoreGid !== undefined
          ? { shopifyStoreGid: extras.shopifyStoreGid }
          : {}),
        ...(extras?.storeUrl !== undefined ? { storeUrl: extras.storeUrl } : {}),
        lastActivityAt: new Date(),
        uninstalledAt: null,
        ...(reactivating
          ? {
              serviceStatus: "active",
              cancelledAt: null,
              subscriptionStatus:
                existing.subscriptionStatus === "cancelled"
                  ? isTrialStillValid && (plan?.trialDays ?? 0) > 0
                    ? "trial"
                    : "active"
                  : existing.subscriptionStatus,
            }
          : {}),
      },
    });
    return;
  }

  const plan = await defaultPlan();
  const settings = await loadPlatformSettings();
  const trialEndsAt = new Date();
  trialEndsAt.setDate(trialEndsAt.getDate() + (plan.trialDays || settings.trialDays));
  await prisma.shopAccount.create({
    data: {
      shop,
      name: extras?.name || shop.replace(/\.myshopify\.com$/i, ""),
      email: extras?.email ?? null,
      ownerName: extras?.ownerName ?? null,
      country: extras?.country ?? null,
      currency: extras?.currency ?? null,
      shopifyStoreGid: extras?.shopifyStoreGid ?? null,
      storeUrl: extras?.storeUrl ?? null,
      planId: plan.id,
      subscriptionStatus: plan.trialDays > 0 ? "trial" : "active",
      serviceStatus: "active",
      trialEndsAt: plan.trialDays > 0 ? trialEndsAt : null,
      lastActivityAt: new Date(),
    },
  });
  await recordActivity({
    shop,
    type: "installed",
    message: "App installed",
  });
}

export class RegistrationClosedError extends Error {
  constructor() {
    super("New store installations are temporarily closed");
    this.name = "RegistrationClosedError";
  }
}

/** Existing accounts retain access when onboarding is paused, unless the
 * operator explicitly turns off reinstalls as well. */
export async function assertInstallationAllowed(shop: string): Promise<void> {
  const [settings, account] = await Promise.all([
    loadPlatformSettings(),
    prisma.shopAccount.findUnique({ where: { shop }, select: { shop: true } }),
  ]);
  if (settings.acceptingNewInstallations) return;
  if (account && settings.allowReinstallsWhenClosed) return;
  throw new RegistrationClosedError();
}

export async function markShopUninstalled(shop: string): Promise<void> {
  const now = new Date();
  await prisma.$transaction([
    prisma.session.deleteMany({ where: { shop } }),
    prisma.jobRun.updateMany({
      where: { shop, status: { in: ["running", "paused"] } },
      data: {
        status: "cancelled",
        cancelRequested: true,
        message: "Cancelled because the app was uninstalled",
        finishedAt: now,
        leaseToken: null,
        leaseExpiresAt: null,
      },
    }),
    prisma.webhookEvent.updateMany({
      where: { shop, status: { in: ["pending", "retrying", "processing"] } },
      data: {
        status: "discarded",
        processedAt: now,
        error: "Discarded because the app was uninstalled",
        leaseToken: null,
        leaseExpiresAt: null,
      },
    }),
    prisma.shopAccount.upsert({
      where: { shop },
      create: {
        shop,
        name: shop.replace(/\.myshopify\.com$/i, ""),
        subscriptionStatus: "cancelled",
        serviceStatus: "blocked",
        uninstalledAt: now,
        cancelledAt: now,
      },
      update: {
        subscriptionStatus: "cancelled",
        serviceStatus: "blocked",
        uninstalledAt: now,
        cancelledAt: now,
      },
    }),
  ]);
  await recordActivity({
    shop,
    type: "uninstalled",
    message: "App uninstalled",
  });
}

/** Shopify privacy erasure is intentionally irreversible and separate from
 * uninstall, which retains operational history for a possible reinstall. */
export async function redactShopData(shop: string): Promise<void> {
  await prisma.$transaction([
    prisma.session.deleteMany({ where: { shop } }),
    prisma.shopSetting.deleteMany({ where: { shop } }),
    prisma.jobRun.deleteMany({ where: { shop } }),
    prisma.productAttribute.deleteMany({ where: { shop } }),
    prisma.relationship.deleteMany({ where: { shop } }),
    prisma.merchantSignal.deleteMany({ where: { shop } }),
    prisma.productRecord.deleteMany({ where: { shop } }),
    prisma.collectionRecord.deleteMany({ where: { shop } }),
    prisma.managedMetafield.deleteMany({ where: { shop } }),
    prisma.webhookEvent.deleteMany({ where: { shop } }),
    prisma.shopSyncState.deleteMany({ where: { shop } }),
    prisma.featureOverride.deleteMany({ where: { shop } }),
    prisma.activityEvent.deleteMany({ where: { shop } }),
    prisma.internalNote.deleteMany({ where: { shop } }),
    prisma.alert.deleteMany({ where: { shop } }),
    prisma.usageCounter.deleteMany({ where: { shop } }),
    prisma.auditLog.deleteMany({ where: { shop } }),
    prisma.anthropicKeyUsage.deleteMany({ where: { shop } }),
    prisma.anthropicStoreKey.deleteMany({ where: { shop } }),
    prisma.shopAccount.deleteMany({ where: { shop } }),
  ]);
}

export async function storeIdMap(
  shops: Array<string | null | undefined>,
): Promise<Record<string, string>> {
  const unique = [
    ...new Set(shops.filter((shop): shop is string => Boolean(shop))),
  ];
  if (unique.length === 0) return {};
  const rows = await prisma.shopAccount.findMany({
    where: { shop: { in: unique } },
    select: { shop: true, id: true },
  });
  const entries = await Promise.all(
    rows.map(async (row) => [row.shop, await ensureAccountId(row.shop, row.id)] as const),
  );
  return Object.fromEntries(entries);
}

function newAccountId(): string {
  return `c${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
}

async function ensureAccountId(shop: string, id: string | null): Promise<string> {
  if (id) return id;
  const next = newAccountId();
  await prisma.shopAccount.update({
    where: { shop },
    data: { id: next },
  });
  return next;
}

export async function backfillShopAccountIds(): Promise<void> {
  const rows = await prisma.shopAccount.findMany({
    select: { shop: true, id: true },
  });
  for (const row of rows) {
    if (row.id) continue;
    await prisma.shopAccount.update({
      where: { shop: row.shop },
      data: { id: newAccountId() },
    });
  }
}

export async function backfillShopAccounts(): Promise<void> {
  const sessions = await prisma.session.findMany({
    distinct: ["shop"],
    select: { shop: true },
  });
  for (const row of sessions) {
    await ensureShopAccount(row.shop);
  }
  await backfillShopAccountIds();
}

export async function loadAccountByParam(
  param: string,
): Promise<ShopAccountView | null> {
  const value = decodeURIComponent(param);
  if (!value) return null;
  const row = await prisma.shopAccount.findFirst({
    where: { OR: [{ id: value }, { shop: value }] },
  });
  if (!row) return null;
  return loadAccount(row.shop);
}

export async function loadAccount(shop: string): Promise<ShopAccountView | null> {
  const account = await prisma.shopAccount.findUnique({ where: { shop } });
  if (!account) return null;
  const plan = account.planId
    ? await prisma.plan.findUnique({ where: { id: account.planId } })
    : null;
  const planLimits = parseLimits(plan?.limitsJson);
  const limits = mergeLimits(planLimits, account.customLimitsJson);
  const price =
    account.customPriceCents ?? plan?.monthlyPriceCents ?? 0;
  return {
    id: await ensureAccountId(account.shop, account.id),
    shop: account.shop,
    name: account.name,
    email: account.email,
    ownerName: account.ownerName,
    country: account.country,
    currency: account.currency,
    storeUrl: account.storeUrl,
    planId: account.planId,
    planHandle: plan?.handle ?? null,
    planName: plan?.name ?? null,
    monthlyPriceCents: price,
    subscriptionStatus: asStatus(
      account.subscriptionStatus,
      ["trial", "active", "past_due", "cancelled", "expired", "suspended"],
      "trial",
    ),
    serviceStatus: asStatus(
      account.serviceStatus,
      ["active", "paused", "suspended", "maintenance", "blocked"],
      "active",
    ),
    publishEnabled: account.publishEnabled,
    webhookProcessingEnabled: account.webhookProcessingEnabled,
    trialEndsAt: account.trialEndsAt?.toISOString() ?? null,
    cancelledAt: account.cancelledAt?.toISOString() ?? null,
    pausedAt: account.pausedAt?.toISOString() ?? null,
    isInternal: account.isInternal,
    isTest: account.isTest,
    installedAt: account.installedAt.toISOString(),
    uninstalledAt: account.uninstalledAt?.toISOString() ?? null,
    lastActivityAt: account.lastActivityAt?.toISOString() ?? null,
    assignedStaffId: account.assignedStaffId,
    priority: account.priority,
    tags: account.tags,
    followUpAt: account.followUpAt?.toISOString() ?? null,
    limits,
    hasLimitOverrides: hasLimitOverrides(account.customLimitsJson),
    features: parseFeatures(plan?.featuresJson),
  };
}

export function hasLimitOverrides(customJson: string | null | undefined): boolean {
  if (!customJson?.trim()) return false;
  try {
    const custom = JSON.parse(customJson) as unknown;
    if (!custom || typeof custom !== "object" || Array.isArray(custom)) return false;
    return Object.keys(custom).length > 0;
  } catch {
    return false;
  }
}

export function mergeLimits(
  planLimits: PlanLimits,
  customJson: string | null,
): PlanLimits {
  if (!customJson) return planLimits;
  try {
    const custom = JSON.parse(customJson) as Partial<PlanLimits>;
    return { ...planLimits, ...custom };
  } catch {
    return planLimits;
  }
}
