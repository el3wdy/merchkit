import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import { clientIp, requireStaff } from "./auth.server";
import { writeAudit } from "./audit";
import {
  FEATURE_KEYS,
  type FeatureKey,
  type PlanFeatures,
  type PlanLimits,
} from "./types";

function integerFromForm(form: FormData, key: string, fallback = 0): number {
  const value = Number(form.get(key));
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

function centsFromForm(form: FormData): number {
  const value = Number(form.get("monthlyPrice"));
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : 0;
}

export async function savePlanAction({ request }: ActionFunctionArgs) {
  const staff = await requireStaff(request, "can_manage_config");
  const form = await request.formData();
  const id = String(form.get("id") ?? "");
  if (!id) throw new Response("Plan not found", { status: 404 });

  const existing = await prisma.plan.findUnique({ where: { id } });
  if (!existing) throw new Response("Plan not found", { status: 404 });

  const name = String(form.get("name") ?? "").trim();
  if (!name) {
    return { ok: false, message: "Enter a plan name" };
  }

  const limits: PlanLimits = {
    maxProducts:
      form.get("maxProductsUnlimited") === "on"
        ? null
        : integerFromForm(form, "maxProducts"),
    maxRelationships:
      form.get("maxRelationshipsUnlimited") === "on"
        ? null
        : integerFromForm(form, "maxRelationships"),
    aiProcessingLimit:
      form.get("aiProcessingLimitUnlimited") === "on"
        ? null
        : integerFromForm(form, "aiProcessingLimit"),
    aiFreeAllowance: integerFromForm(form, "aiFreeAllowance"),
    aiDailyLimit:
      form.get("aiDailyLimitUnlimited") === "on"
        ? null
        : integerFromForm(form, "aiDailyLimit"),
    rebuildLimit:
      form.get("rebuildLimitUnlimited") === "on"
        ? null
        : integerFromForm(form, "rebuildLimit"),
    historyRetentionDays:
      form.get("historyRetentionDaysUnlimited") === "on"
        ? null
        : integerFromForm(form, "historyRetentionDays"),
    manualRules: form.get("manualRules") === "on",
    advancedRules: form.get("advancedRules") === "on",
    webhookSync: form.get("webhookSync") === "on",
    catalogIntelligence: form.get("catalogIntelligence") === "on",
    priorityProcessing: form.get("priorityProcessing") === "on",
    supportLevel: String(form.get("supportLevel") ?? "community"),
  };
  const features = FEATURE_KEYS.reduce<PlanFeatures>((selected, key) => {
    selected[key] = form.get(`feature_${key}`) === "on";
    return selected;
  }, {} as Record<FeatureKey, boolean>);

  await prisma.plan.update({
    where: { id },
    data: {
      name,
      monthlyPriceCents: centsFromForm(form),
      trialDays: integerFromForm(form, "trialDays"),
      limitsJson: JSON.stringify(limits),
      featuresJson: JSON.stringify(features),
      active: form.get("active") === "on",
    },
  });
  await writeAudit({
    staff,
    action: "update_plan",
    newValue: id,
    ip: clientIp(request),
  });
  return { ok: true, message: "Plan saved" };
}
