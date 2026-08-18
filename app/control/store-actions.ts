import prisma from "../db.server";
import type { ControlStaff } from "./auth.server";
import { writeAudit } from "./audit";
import { recordActivity } from "./activity";
import { shopAdmin } from "./shop-admin";
import {
  isFeatureKey,
  isFeatureMode,
  isServiceStatus,
  isSubscriptionStatus,
  sanitizeLimits,
  type PlanLimits,
} from "./types";
import { setFeatureOverride } from "./service";
import {
  startRebuild,
  stopJob,
  resumeJob,
  getJob,
  pauseJob,
  type JobRunRecord,
  type JobWork,
} from "../platform/jobs";
import type { AdminClient } from "../platform/types";
import {
  rebuildRelated,
  rebuildSelected,
  syncCatalogOnly,
  syncChangedCatalog,
  syncSelectedProducts,
} from "../features/related-products/sync";
import { publishFromStore } from "../features/related-products/publish";
import { ensureMetafieldDefinitions } from "../platform/metafields";
import {
  deleteManagedDefinition,
  recordManagedMetafields,
} from "../platform/metafield-lifecycle";
import { relatedMetafieldDefinitions } from "../features/related-products/definitions";
import { processStoredWebhook } from "../features/related-products/webhook-process";
import { enqueueWebhook } from "../platform/jobs";
import { registerWebhooks, sessionStorage } from "../shopify.server";
import {
  createStoreKey,
  parseKeyLimits,
  revokeStoreKey,
  rotateStoreKey,
  setStoreKeyStatus,
  updateStoreKeyLimits,
} from "./anthropic-keys.server";

/**
 * Resume and retry must run the same work as the original job. Catalog sync
 * uses one featureId for both full (`syncCatalogOnly`) and incremental
 * (`syncChangedCatalog`); the job message/log is how we tell them apart.
 */
function workForExistingJob(
  admin: AdminClient,
  shop: string,
  job: JobRunRecord | null,
): JobWork {
  const featureId = job?.featureId ?? "related-products";
  const haystack = `${job?.message ?? ""}\n${job?.log ?? ""}`.toLowerCase();

  if (featureId === "catalog-sync") {
    if (
      haystack.includes("changed since last reconcile") ||
      haystack.includes("saving changed products")
    ) {
      return (jobId, signal) => syncChangedCatalog(admin, shop, jobId, signal);
    }
    return (jobId, signal) => syncCatalogOnly(admin, shop, jobId, signal);
  }

  return (jobId, signal) => rebuildRelated(admin, shop, jobId, signal);
}

export type StoreActionResult = string | { message: string; plaintextKey?: string };

export function toActionData(result: StoreActionResult): {
  ok: true;
  message: string;
  plaintextKey?: string;
} {
  if (typeof result === "string") return { ok: true, message: result };
  return { ok: true, ...result };
}

export async function handleStoreAction(
  staff: ControlStaff,
  shop: string,
  form: FormData,
  ip: string | null,
): Promise<StoreActionResult> {
  const intent = String(form.get("intent") ?? "");
  const reason = String(form.get("reason") ?? "") || null;
  const confirm = String(form.get("confirm") ?? "");

  const audit = async (action: string, oldValue?: unknown, newValue?: unknown) => {
    await writeAudit({ staff, action, shop, oldValue, newValue, reason, ip });
  };

  switch (intent) {
    case "assign_plan": {
      const planId = String(form.get("planId") ?? "");
      const clearLimitOverrides = String(form.get("clearLimitOverrides") ?? "") === "yes";
      const plan = await prisma.plan.findFirst({ where: { id: planId, active: true } });
      if (!plan) throw new Error("Choose an active plan");
      const previous = await prisma.shopAccount.findUnique({ where: { shop } });
      await prisma.shopAccount.update({
        where: { shop },
        data: {
          planId: plan.id,
          subscriptionStatus: "active",
          cancelledAt: null,
          ...(clearLimitOverrides ? { customLimitsJson: null } : {}),
        },
      });
      await audit("assign_plan", previous?.planId, planId);
      if (clearLimitOverrides && previous?.customLimitsJson) {
        await audit("custom_limits", previous.customLimitsJson, null);
      }
      await recordActivity({
        shop,
        type: "plan_changed",
        message: clearLimitOverrides
          ? `Plan assigned by ${staff.email}; store limit overrides removed`
          : `Plan assigned by ${staff.email}`,
        actor: staff.email,
      });
      return clearLimitOverrides
        ? "Plan updated and store limit overrides removed"
        : "Plan updated";
    }
    case "set_subscription": {
      const status = String(form.get("subscriptionStatus") ?? "");
      if (!isSubscriptionStatus(status)) throw new Error("Invalid subscription status");
      const previous = await prisma.shopAccount.findUnique({ where: { shop } });
      await prisma.shopAccount.update({
        where: { shop },
        data: {
          subscriptionStatus: status,
          cancelledAt: status === "cancelled" ? new Date() : previous?.cancelledAt,
        },
      });
      await audit("set_subscription", previous?.subscriptionStatus, status);
      return "Subscription updated";
    }
    case "set_service": {
      const status = String(form.get("serviceStatus") ?? "");
      if (!isServiceStatus(status)) throw new Error("Invalid service status");
      const previous = await prisma.shopAccount.findUnique({ where: { shop } });
      await prisma.shopAccount.update({
        where: { shop },
        data: {
          serviceStatus: status,
          pausedAt: status === "paused" ? new Date() : null,
        },
      });
      await audit("set_service", previous?.serviceStatus, status);
      await recordActivity({
        shop,
        type: "service_changed",
        message: `Service ${status}`,
        actor: staff.email,
      });
      return "Service updated";
    }
    case "set_processing": {
      const publishEnabled = form.get("publishEnabled") === "on";
      const webhookProcessingEnabled = form.get("webhookProcessingEnabled") === "on";
      await prisma.shopAccount.update({
        where: { shop },
        data: { publishEnabled, webhookProcessingEnabled },
      });
      await audit("set_processing", null, { publishEnabled, webhookProcessingEnabled });
      return "Processing flags updated";
    }
    case "extend_trial": {
      const days = Number(form.get("days") ?? "7");
      if (!Number.isInteger(days) || days < 1 || days > 365) {
        throw new Error("Trial extension must be between 1 and 365 days");
      }
      const current = await prisma.shopAccount.findUnique({ where: { shop } });
      const base = current?.trialEndsAt && current.trialEndsAt > new Date()
        ? current.trialEndsAt
        : new Date();
      const trialEndsAt = new Date(base);
      trialEndsAt.setDate(trialEndsAt.getDate() + days);
      await prisma.shopAccount.update({
        where: { shop },
        data: { trialEndsAt, subscriptionStatus: "trial" },
      });
      await audit("extend_trial", current?.trialEndsAt, trialEndsAt);
      return "Trial extended";
    }
    case "set_trial_end": {
      const trialEndsAt = new Date(String(form.get("trialEndsAt") ?? ""));
      if (Number.isNaN(trialEndsAt.getTime())) throw new Error("Enter a valid trial end date");
      await prisma.shopAccount.update({ where: { shop }, data: { trialEndsAt } });
      await audit("set_trial_end", null, trialEndsAt);
      return "Trial end set";
    }
    case "custom_limits": {
      const raw = String(form.get("customLimitsJson") ?? "{}");
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error("Custom limits must be valid JSON");
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Custom limits must be an object");
      }
      const current = await prisma.shopAccount.findUnique({ where: { shop } });
      const plan = current?.planId
        ? await prisma.plan.findUnique({ where: { id: current.planId } })
        : null;
      const candidate = { ...JSON.parse(plan?.limitsJson ?? "{}"), ...parsed } as PlanLimits;
      const normalized = sanitizeLimits(candidate);
      for (const key of ["maxProducts", "maxRelationships", "aiProcessingLimit", "aiFreeAllowance", "aiDailyLimit", "rebuildLimit", "historyRetentionDays"] as const) {
        if (candidate[key] !== normalized[key]) throw new Error(`${key} must be a non-negative number or null`);
      }
      await prisma.shopAccount.update({
        where: { shop },
        data: { customLimitsJson: JSON.stringify(parsed) },
      });
      await audit("custom_limits", null, raw);
      return "Custom limits saved";
    }
    case "custom_price": {
      const cents = Number(form.get("customPriceCents") ?? "0");
      if (!Number.isInteger(cents) || cents < 0) throw new Error("Custom price must be a non-negative integer amount in cents");
      await prisma.shopAccount.update({
        where: { shop },
        data: { customPriceCents: cents },
      });
      await audit("custom_price", null, cents);
      return "Custom price saved";
    }
    case "free_access": {
      const free = await prisma.plan.findUnique({ where: { handle: "free" } });
      await prisma.shopAccount.update({
        where: { shop },
        data: {
          planId: free?.id,
          customPriceCents: 0,
          subscriptionStatus: "active",
        },
      });
      await audit("free_access", null, "free");
      return "Free access granted";
    }
    case "set_flags": {
      await prisma.shopAccount.update({
        where: { shop },
        data: {
          isInternal: form.get("isInternal") === "on",
          isTest: form.get("isTest") === "on",
        },
      });
      await audit("set_account_flags", null, {
        isInternal: form.get("isInternal") === "on",
        isTest: form.get("isTest") === "on",
      });
      return "Account flags saved";
    }
    case "feature_override": {
      const key = String(form.get("featureKey") ?? "");
      const mode = String(form.get("mode") ?? "default");
      if (!isFeatureKey(key) || !isFeatureMode(mode)) throw new Error("Invalid feature");
      await setFeatureOverride(shop, key, mode);
      await audit("feature_override", null, { key, mode });
      return "Feature override saved";
    }
    case "sync_changed": {
      const { admin } = await shopAdmin(shop);
      await startRebuild(shop, "catalog-sync", (jobId, signal) =>
        syncChangedCatalog(admin, shop, jobId, signal),
        "Syncing recently changed products from Shopify…",
      );
      await audit("sync_changed");
      return "Incremental catalog sync started";
    }
    case "sync_full": {
      if (confirm !== "CONFIRM") throw new Error("Type CONFIRM to run a full catalog sync");
      const { admin } = await shopAdmin(shop);
      await startRebuild(shop, "catalog-sync", (jobId, signal) =>
        syncCatalogOnly(admin, shop, jobId, signal),
        "Copying the full Shopify catalog into Merchkit…",
      );
      await audit("sync_full");
      return "Full catalog sync started";
    }
    case "rebuild": {
      const { admin } = await shopAdmin(shop);
      await startRebuild(shop, "related-products", (jobId, signal) =>
        rebuildRelated(admin, shop, jobId, signal),
        "Generating relationships from the local catalog, then publishing metafields to Shopify…",
      );
      await audit("rebuild");
      return "Relationship rebuild started";
    }
    case "rebuild_selected": {
      const gids = String(form.get("gids") ?? "")
        .split(/[\s,]+/)
        .filter(Boolean);
      const { admin } = await shopAdmin(shop);
      await startRebuild(shop, "related-products", async () =>
        rebuildSelected(admin, shop, gids),
        "Rebuilding relationships for selected products…",
      );
      await audit("rebuild_selected", null, gids);
      return "Selected rebuild started";
    }
    case "sync_selected": {
      const gids = String(form.get("gids") ?? "")
        .split(/[\s,]+/)
        .filter(Boolean);
      const { admin } = await shopAdmin(shop);
      await startRebuild(shop, "catalog-sync", async () =>
        syncSelectedProducts(admin, shop, gids),
        "Syncing selected products from Shopify…",
      );
      await audit("sync_selected", null, gids);
      return "Selected product sync started";
    }
    case "republish": {
      const { admin } = await shopAdmin(shop);
      const products = await prisma.productRecord.findMany({
        where: { shop, archived: false, status: "ACTIVE", published: true },
        select: { gid: true },
      });
      await startRebuild(shop, "related-products", async () => {
        await publishFromStore(
          admin,
          shop,
          products.map((row) => row.gid),
        );
        return `Published ${products.length} products`;
      }, "Publishing related-product metafields to Shopify…");
      await audit("republish");
      return "Republish started";
    }
    case "retry_webhooks": {
      const failed = await prisma.webhookEvent.findMany({
        where: { shop, status: "failed" },
        take: 50,
      });
      const { admin } = await shopAdmin(shop);
      for (const event of failed) {
        await prisma.webhookEvent.update({
          where: { id: event.id },
          data: { status: "pending", retryCount: { increment: 1 }, nextAttemptAt: null, leaseToken: null, leaseExpiresAt: null },
        });
        enqueueWebhook(shop, "related-products", () =>
          processStoredWebhook(admin, shop, event.id),
        );
      }
      await audit("retry_webhooks", null, failed.length);
      return `Retrying ${failed.length} webhook events`;
    }
    case "reregister_webhooks": {
      const sessions = await sessionStorage.findSessionsByShop(shop);
      const session = sessions[0];
      if (!session) throw new Error("No Shopify session for this shop");
      await registerWebhooks({ session });
      await prisma.shopSyncState.upsert({
        where: { shop },
        create: { shop, webhookHealth: "ok" },
        update: { webhookHealth: "ok" },
      });
      await audit("reregister_webhooks");
      return "Webhooks re-registered";
    }
    case "stop_job": {
      const featureId = String(form.get("featureId") ?? "related-products");
      const stopped = await stopJob(shop, featureId);
      if (!stopped) throw new Error("Nothing to stop");
      await audit("stop_job", null, featureId);
      return "Job stopped. Progress was cleared.";
    }
    case "pause_job": {
      const featureId = String(form.get("featureId") ?? "related-products");
      const paused = await pauseJob(shop, featureId);
      if (!paused) throw new Error("Nothing to pause");
      await audit("pause_job", null, featureId);
      return "Job paused. Resume continues from saved progress.";
    }
    case "resume_job": {
      const featureId = String(form.get("featureId") ?? "related-products");
      const { admin } = await shopAdmin(shop);
      const jobId = String(form.get("jobId") ?? "");
      const latest =
        (jobId ? await getJob(jobId) : null) ??
        (await prisma.jobRun.findFirst({
          where: { shop, featureId, status: { in: ["paused", "error"] } },
          orderBy: { startedAt: "desc" },
        }));
      const resumed = await resumeJob(
        shop,
        featureId,
        workForExistingJob(admin, shop, latest),
        latest?.id,
      );
      if (!resumed) throw new Error("Nothing to resume");
      await audit("resume_job", null, featureId);
      return "Job resumed from saved progress";
    }
    case "retry_job": {
      const jobId = String(form.get("jobId") ?? "");
      const job = await getJob(jobId);
      if (!job || job.shop !== shop) throw new Error("Job not found");
      const { admin } = await shopAdmin(shop);
      const resumed = await resumeJob(
        shop,
        job.featureId,
        workForExistingJob(admin, shop, job),
        job.id,
      );
      if (!resumed) throw new Error("This job cannot be retried from saved progress");
      await audit("retry_job", null, jobId);
      return "Job retried from saved progress";
    }
    case "recreate_metafields": {
      const { admin } = await shopAdmin(shop);
      await ensureMetafieldDefinitions(admin, relatedMetafieldDefinitions);
      await recordManagedMetafields(shop);
      await audit("recreate_metafields");
      return "Metafield definitions recreated";
    }
    case "delete_metafield": {
      if (confirm !== "CONFIRM") throw new Error("Type CONFIRM to delete a metafield");
      const { admin } = await shopAdmin(shop);
      await deleteManagedDefinition(
        admin,
        shop,
        String(form.get("definitionId") ?? ""),
        String(form.get("namespace") ?? ""),
        String(form.get("key") ?? ""),
        String(form.get("ownerType") ?? "PRODUCT"),
        form.get("deleteValues") === "on",
      );
      await audit("delete_metafield", null, form.get("key"));
      return "Managed metafield deleted";
    }
    case "add_note": {
      const body = String(form.get("body") ?? "").trim();
      if (!body) throw new Error("Note is empty");
      await prisma.internalNote.create({
        data: { shop, body, staffId: staff.id, staffName: staff.name },
      });
      await audit("add_note");
      return "Note added";
    }
    case "support_fields": {
      await prisma.shopAccount.update({
        where: { shop },
        data: {
          assignedStaffId: String(form.get("assignedStaffId") ?? "") || null,
          priority: String(form.get("priority") ?? "") || null,
          tags: String(form.get("tags") ?? ""),
          followUpAt: form.get("followUpAt")
            ? new Date(String(form.get("followUpAt")))
            : null,
        },
      });
      await audit("support_fields");
      return "Support fields saved";
    }
    case "create_anthropic_key": {
      const created = await createStoreKey({
        shop,
        name: String(form.get("name") ?? ""),
        ...parseKeyLimits(form),
        staff,
        ip,
      });
      return {
        message: "API key created. Copy it now — it will not be shown again.",
        plaintextKey: created.plaintext,
      };
    }
    case "update_anthropic_key_limits": {
      await updateStoreKeyLimits({
        shop,
        keyId: String(form.get("keyId") ?? ""),
        ...parseKeyLimits(form),
        staff,
        ip,
      });
      return "API key limits saved";
    }
    case "disable_anthropic_key": {
      await setStoreKeyStatus({
        shop,
        keyId: String(form.get("keyId") ?? ""),
        status: "disabled",
        staff,
        ip,
      });
      return "API key disabled";
    }
    case "enable_anthropic_key": {
      await setStoreKeyStatus({
        shop,
        keyId: String(form.get("keyId") ?? ""),
        status: "active",
        staff,
        ip,
      });
      return "API key enabled";
    }
    case "revoke_anthropic_key": {
      await revokeStoreKey({
        shop,
        keyId: String(form.get("keyId") ?? ""),
        staff,
        ip,
      });
      return "API key revoked. Usage history was kept.";
    }
    case "rotate_anthropic_key": {
      const rotated = await rotateStoreKey({
        shop,
        keyId: String(form.get("keyId") ?? ""),
        staff,
        ip,
      });
      return {
        message: "API key rotated. Copy the new secret now — it will not be shown again.",
        plaintextKey: rotated.plaintext,
      };
    }
    default:
      throw new Error(`Unknown action ${intent}`);
  }
}
