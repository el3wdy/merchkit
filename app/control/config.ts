import prisma from "../db.server";
import { DEFAULT_TIMEZONE } from "../format";
import { resolveTimeZone } from "./timezones";

export type PlatformSettings = {
  acceptingNewInstallations: boolean;
  allowReinstallsWhenClosed: boolean;
  trialDays: number;
  defaultPlanHandle: string;
  jobConcurrency: number;
  rebuildDailyCap: number;
  webhookStaleHours: number;
  catalogStaleHours: number;
  confidenceThreshold: number;
  aiProvider: string;
  aiModel: string;
  retentionDays: number;
  timezone: string;
};

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  acceptingNewInstallations: true,
  allowReinstallsWhenClosed: true,
  trialDays: 14,
  defaultPlanHandle: "starter",
  jobConcurrency: 2,
  rebuildDailyCap: 24,
  webhookStaleHours: 24,
  catalogStaleHours: 72,
  confidenceThreshold: 0.4,
  aiProvider: "none",
  aiModel: "none",
  retentionDays: 90,
  timezone: DEFAULT_TIMEZONE,
};

const KEY = "platform";

export async function loadPlatformSettings(): Promise<PlatformSettings> {
  const row = await prisma.platformConfig.findUnique({ where: { key: KEY } });
  if (!row) return { ...DEFAULT_PLATFORM_SETTINGS };
  try {
    const parsed = JSON.parse(row.valueJson) as Partial<PlatformSettings>;
    return {
      ...DEFAULT_PLATFORM_SETTINGS,
      ...parsed,
      timezone: resolveTimeZone(parsed.timezone),
    };
  } catch {
    return { ...DEFAULT_PLATFORM_SETTINGS };
  }
}

export async function savePlatformSettings(
  next: PlatformSettings,
): Promise<void> {
  await prisma.platformConfig.upsert({
    where: { key: KEY },
    create: { key: KEY, valueJson: JSON.stringify(next) },
    update: { valueJson: JSON.stringify(next) },
  });
}

export function validatePlatformSettings(input: PlatformSettings): PlatformSettings {
  const integer = (value: number, label: string, min: number, max: number) => {
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`${label} must be an integer between ${min} and ${max}`);
    }
    return value;
  };
  if (!Number.isFinite(input.confidenceThreshold) || input.confidenceThreshold < 0 || input.confidenceThreshold > 1) {
    throw new Error("Confidence threshold must be between 0 and 1");
  }
  if (!input.defaultPlanHandle || input.defaultPlanHandle.length > 100) {
    throw new Error("Choose a valid default plan");
  }
  return {
    ...input,
    trialDays: integer(input.trialDays, "Trial days", 0, 365),
    jobConcurrency: integer(input.jobConcurrency, "Job concurrency", 1, 32),
    rebuildDailyCap: integer(input.rebuildDailyCap, "Daily rebuild cap", 1, 10_000),
    webhookStaleHours: integer(input.webhookStaleHours, "Webhook stale hours", 1, 8_760),
    catalogStaleHours: integer(input.catalogStaleHours, "Catalog stale hours", 1, 8_760),
    retentionDays: integer(input.retentionDays, "Retention days", 1, 3_650),
  };
}
