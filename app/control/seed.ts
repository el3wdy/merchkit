import prisma from "../db.server";
import { ALL_CAPABILITIES } from "./capabilities";
import { hashPassword } from "./password";
import {
  DEFAULT_LIMITS,
  defaultPlanFeatures,
  sanitizeLimits,
  type PlanFeatures,
  type PlanLimits,
} from "./types";
import { DEFAULT_PLATFORM_SETTINGS } from "./config";

type PlanSeed = {
  handle: string;
  name: string;
  sortOrder: number;
  monthlyPriceCents: number;
  trialDays: number;
  limits: PlanLimits;
  features: PlanFeatures;
};

const PLAN_SEEDS: PlanSeed[] = [
  {
    handle: "free",
    name: "Free",
    sortOrder: 10,
    monthlyPriceCents: 0,
    trialDays: 0,
    limits: {
      maxProducts: 50,
      maxRelationships: 200,
      aiProcessingLimit: 50,
      aiFreeAllowance: 50,
      aiDailyLimit: 25,
      rebuildLimit: 2,
      manualRules: false,
      advancedRules: false,
      webhookSync: true,
      catalogIntelligence: false,
      priorityProcessing: false,
      historyRetentionDays: 14,
      supportLevel: "community",
    },
    features: {
      ...defaultPlanFeatures(),
      advanced_configuration: false,
      catalog_intelligence: false,
      ai_enrichment: true,
    },
  },
  {
    handle: "starter",
    name: "Starter",
    sortOrder: 20,
    monthlyPriceCents: 2900,
    trialDays: 14,
    limits: {
      maxProducts: 500,
      maxRelationships: 5000,
      aiProcessingLimit: 1000,
      aiFreeAllowance: 0,
      aiDailyLimit: null,
      rebuildLimit: 10,
      manualRules: true,
      advancedRules: false,
      webhookSync: true,
      catalogIntelligence: true,
      priorityProcessing: false,
      historyRetentionDays: 30,
      supportLevel: "email",
    },
    features: {
      ...defaultPlanFeatures(),
      catalog_intelligence: true,
      advanced_configuration: false,
    },
  },
  {
    handle: "growth",
    name: "Growth",
    sortOrder: 30,
    monthlyPriceCents: 7900,
    trialDays: 14,
    limits: {
      maxProducts: 2000,
      maxRelationships: 25000,
      aiProcessingLimit: 5000,
      aiFreeAllowance: 0,
      aiDailyLimit: null,
      rebuildLimit: 30,
      manualRules: true,
      advancedRules: true,
      webhookSync: true,
      catalogIntelligence: true,
      priorityProcessing: false,
      historyRetentionDays: 60,
      supportLevel: "email",
    },
    features: { ...defaultPlanFeatures(), advanced_configuration: true, catalog_intelligence: true },
  },
  {
    handle: "pro",
    name: "Pro",
    sortOrder: 40,
    monthlyPriceCents: 19900,
    trialDays: 14,
    limits: {
      maxProducts: 10000,
      maxRelationships: 100000,
      aiProcessingLimit: 20000,
      aiFreeAllowance: 0,
      aiDailyLimit: null,
      rebuildLimit: 100,
      manualRules: true,
      advancedRules: true,
      webhookSync: true,
      catalogIntelligence: true,
      priorityProcessing: true,
      historyRetentionDays: 90,
      supportLevel: "priority",
    },
    features: {
      ...defaultPlanFeatures(),
      advanced_configuration: true,
      catalog_intelligence: true,
      ai_enrichment: true,
    },
  },
  {
    handle: "enterprise",
    name: "Enterprise",
    sortOrder: 50,
    monthlyPriceCents: 0,
    trialDays: 30,
    limits: {
      maxProducts: null,
      maxRelationships: null,
      aiProcessingLimit: null,
      aiFreeAllowance: 0,
      aiDailyLimit: null,
      rebuildLimit: null,
      manualRules: true,
      advancedRules: true,
      webhookSync: true,
      catalogIntelligence: true,
      priorityProcessing: true,
      historyRetentionDays: 365,
      supportLevel: "dedicated",
    },
    features: {
      ...defaultPlanFeatures(),
      advanced_configuration: true,
      catalog_intelligence: true,
      ai_enrichment: true,
    },
  },
];

async function backfillAiLimitFields(): Promise<void> {
  const plans = await prisma.plan.findMany();
  for (const plan of plans) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(plan.limitsJson) as Record<string, unknown>;
    } catch {
      continue;
    }
    const seed = PLAN_SEEDS.find((item) => item.handle === plan.handle);
    let changed = false;
    if (!("aiFreeAllowance" in parsed)) {
      parsed.aiFreeAllowance = seed?.limits.aiFreeAllowance ?? 0;
      changed = true;
    }
    if (!("aiDailyLimit" in parsed)) {
      parsed.aiDailyLimit = seed?.limits.aiDailyLimit ?? null;
      changed = true;
    }
    if (!changed) continue;
    await prisma.plan.update({
      where: { id: plan.id },
      data: {
        limitsJson: JSON.stringify(
          sanitizeLimits({ ...DEFAULT_LIMITS, ...parsed } as PlanLimits),
        ),
      },
    });
  }
}

let seeded = false;

export async function ensureControlSeed(): Promise<void> {
  if (seeded) return;
  const existingPlans = await prisma.plan.count();
  if (existingPlans === 0) {
    for (const plan of PLAN_SEEDS) {
      await prisma.plan.create({
        data: {
          handle: plan.handle,
          name: plan.name,
          sortOrder: plan.sortOrder,
          monthlyPriceCents: plan.monthlyPriceCents,
          trialDays: plan.trialDays,
          limitsJson: JSON.stringify(plan.limits),
          featuresJson: JSON.stringify(plan.features),
        },
      });
    }
  }
  await backfillAiLimitFields();

  let owner = await prisma.role.findUnique({ where: { name: "Owner" } });
  if (!owner) {
    owner = await prisma.role.create({
      data: {
        name: "Owner",
        capabilitiesJson: JSON.stringify(ALL_CAPABILITIES),
      },
    });
  }

  const support = await prisma.role.findUnique({ where: { name: "Support" } });
  if (!support) {
    await prisma.role.create({
      data: {
        name: "Support",
        capabilitiesJson: JSON.stringify([
          "can_view_stores",
          "can_view_subscriptions",
          "can_view_usage",
          "can_view_logs",
          "can_run_sync",
          "can_impersonate_store",
        ]),
      },
    });
  }

  const staffCount = await prisma.staffUser.count();
  if (staffCount === 0) {
    const isProduction = process.env.NODE_ENV === "production";
    const configuredEmail = process.env.CONTROL_STAFF_EMAIL;
    const configuredPassword = process.env.CONTROL_STAFF_PASSWORD;
    if (isProduction && (!configuredEmail || !configuredPassword)) {
      throw new Error(
        "CONTROL_STAFF_EMAIL and CONTROL_STAFF_PASSWORD must be configured before first production control login",
      );
    }
    const email = (configuredEmail || "owner@merchkit.local").toLowerCase();
    const password = configuredPassword || "merchkit-control";
    await prisma.staffUser.create({
      data: {
        email,
        name: "Owner",
        passwordHash: hashPassword(password),
        roleId: owner.id,
      },
    });
  }

  const config = await prisma.platformConfig.findUnique({ where: { key: "platform" } });
  if (!config) {
    await prisma.platformConfig.create({
      data: {
        key: "platform",
        valueJson: JSON.stringify(DEFAULT_PLATFORM_SETTINGS),
      },
    });
  }

  seeded = true;
}
