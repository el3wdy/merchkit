export const SUBSCRIPTION_STATUSES = [
  "trial",
  "active",
  "past_due",
  "cancelled",
  "expired",
  "suspended",
] as const;

export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const SERVICE_STATUSES = [
  "active",
  "paused",
  "suspended",
  "maintenance",
  "blocked",
] as const;

export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

export const FEATURE_KEYS = [
  "automatic_relationships",
  "manual_relationships",
  "advanced_configuration",
  "catalog_intelligence",
  "ai_enrichment",
  "cross_sell",
  "compatibility_engine",
  "incremental_sync",
  "webhooks",
  "metafield_publish",
  "automatic_publish",
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

export const FEATURE_MODES = ["default", "enable", "disable"] as const;
export type FeatureMode = (typeof FEATURE_MODES)[number];

export const HEALTH_LEVELS = ["healthy", "warning", "critical", "suspended"] as const;
export type HealthLevel = (typeof HEALTH_LEVELS)[number];

export type PlanLimits = {
  maxProducts: number | null;
  maxRelationships: number | null;
  aiProcessingLimit: number | null;
  aiFreeAllowance: number;
  aiDailyLimit: number | null;
  rebuildLimit: number | null;
  manualRules: boolean;
  advancedRules: boolean;
  webhookSync: boolean;
  catalogIntelligence: boolean;
  priorityProcessing: boolean;
  historyRetentionDays: number | null;
  supportLevel: string;
};

export type PlanFeatures = Record<FeatureKey, boolean>;

export const UNLIMITED = null;

export const DEFAULT_LIMITS: PlanLimits = {
  maxProducts: 50,
  maxRelationships: 200,
  aiProcessingLimit: 0,
  aiFreeAllowance: 0,
  aiDailyLimit: null,
  rebuildLimit: 2,
  manualRules: false,
  advancedRules: false,
  webhookSync: true,
  catalogIntelligence: false,
  priorityProcessing: false,
  historyRetentionDays: 30,
  supportLevel: "community",
};

export function parseLimits(raw: string | null | undefined): PlanLimits {
  if (!raw) return { ...DEFAULT_LIMITS };
  try {
    return sanitizeLimits({ ...DEFAULT_LIMITS, ...(JSON.parse(raw) as Partial<PlanLimits>) });
  } catch {
    return { ...DEFAULT_LIMITS };
  }
}

export function parseFeatures(raw: string | null | undefined): PlanFeatures {
  const defaults = defaultPlanFeatures();
  if (!raw) return defaults;
  try {
    return { ...defaults, ...(JSON.parse(raw) as Partial<PlanFeatures>) };
  } catch {
    return defaults;
  }
}

export function defaultPlanFeatures(): PlanFeatures {
  return {
    automatic_relationships: true,
    manual_relationships: true,
    advanced_configuration: false,
    catalog_intelligence: false,
    ai_enrichment: false,
    cross_sell: true,
    compatibility_engine: true,
    incremental_sync: true,
    webhooks: true,
    metafield_publish: true,
    automatic_publish: true,
  };
}

export function isUnlimited(value: number | null | undefined): boolean {
  return value == null;
}

export function sanitizeLimits(input: PlanLimits): PlanLimits {
  const nonNegative = (value: number | null): number | null =>
    value == null || (Number.isFinite(value) && value >= 0) ? value : null;
  return {
    ...input,
    maxProducts: nonNegative(input.maxProducts),
    maxRelationships: nonNegative(input.maxRelationships),
    aiProcessingLimit: nonNegative(input.aiProcessingLimit),
    aiFreeAllowance: nonNegative(input.aiFreeAllowance) ?? 0,
    aiDailyLimit: nonNegative(input.aiDailyLimit),
    rebuildLimit: nonNegative(input.rebuildLimit),
    historyRetentionDays: nonNegative(input.historyRetentionDays),
  };
}

export function isSubscriptionStatus(value: string): value is SubscriptionStatus {
  return (SUBSCRIPTION_STATUSES as readonly string[]).includes(value);
}

export function isServiceStatus(value: string): value is ServiceStatus {
  return (SERVICE_STATUSES as readonly string[]).includes(value);
}

export function isFeatureKey(value: string): value is FeatureKey {
  return (FEATURE_KEYS as readonly string[]).includes(value);
}

export function isFeatureMode(value: string): value is FeatureMode {
  return (FEATURE_MODES as readonly string[]).includes(value);
}
