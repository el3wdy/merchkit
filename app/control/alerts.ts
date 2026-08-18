import prisma from "../db.server";
import { loadPlatformSettings } from "./config";
import { loadAccount } from "./accounts";
import { usageValue } from "./usage";
import { countOpenFailedJobs } from "./health";

export async function refreshAlerts(): Promise<void> {
  const settings = await loadPlatformSettings();
  const accounts = await prisma.shopAccount.findMany({
    where: { uninstalledAt: null },
  });
  const staleMs = settings.webhookStaleHours * 36e5;
  const catalogStaleMs = settings.catalogStaleHours * 36e5;

  for (const account of accounts) {
    const [state, lastRebuild, lastCatalog, failedWebhooks, products, plan] = await Promise.all([
      prisma.shopSyncState.findUnique({ where: { shop: account.shop } }),
      prisma.jobRun.findFirst({
        where: { shop: account.shop, featureId: "related-products" },
        orderBy: { startedAt: "desc" },
      }),
      prisma.jobRun.findFirst({
        where: { shop: account.shop, featureId: "catalog-sync" },
        orderBy: { startedAt: "desc" },
      }),
      prisma.webhookEvent.count({ where: { shop: account.shop, status: "failed" } }),
      prisma.productRecord.count({ where: { shop: account.shop, archived: false } }),
      account.planId ? prisma.plan.findUnique({ where: { id: account.planId } }) : null,
    ]);
    const failedJobs = countOpenFailedJobs([lastRebuild, lastCatalog]);

    await upsertAlert(
      account.shop,
      "webhook_disconnected",
      "critical",
      state?.webhookHealth === "error",
      `Webhooks unhealthy for ${account.shop}`,
    );
    await upsertAlert(
      account.shop,
      "job_failures",
      "critical",
      failedJobs > 0,
      `${failedJobs} failed jobs`,
    );
    await upsertAlert(
      account.shop,
      "webhook_failures",
      "warning",
      failedWebhooks > 0,
      `${failedWebhooks} failed webhook events`,
    );
    const webhookAge = state?.lastWebhookAt
      ? Date.now() - state.lastWebhookAt.getTime()
      : null;
    await upsertAlert(
      account.shop,
      "catalog_stale",
      "warning",
      webhookAge != null && webhookAge > staleMs,
      "Catalog webhooks are stale",
    );
    const lastSuccessfulRebuild = await prisma.jobRun.findFirst({
      where: { shop: account.shop, featureId: "related-products", status: "success" },
      orderBy: { finishedAt: "desc" },
    });
    const rebuildAge = lastSuccessfulRebuild?.finishedAt
      ? Date.now() - lastSuccessfulRebuild.finishedAt.getTime()
      : catalogStaleMs + 1;
    await upsertAlert(
      account.shop,
      "rebuild_stale",
      "warning",
      rebuildAge > catalogStaleMs,
      "Relationship rebuild is stale",
    );
    await upsertAlert(
      account.shop,
      "past_due",
      "critical",
      account.subscriptionStatus === "past_due",
      "Subscription is past due",
    );

    if (plan) {
      const loaded = await loadAccount(account.shop);
      const max = loaded?.limits.maxProducts;
      await upsertAlert(
        account.shop,
        "plan_limit",
        "warning",
        max != null && max >= 0 && products >= max,
        "Product plan limit reached",
      );
    }

    const ai = await usageValue(account.shop, "ai_enrichment");
    await upsertAlert(
      account.shop,
      "high_ai_usage",
      "warning",
      ai > 10_000,
      "High AI usage this period",
    );
  }
}

async function upsertAlert(
  shop: string,
  type: string,
  severity: string,
  active: boolean,
  message: string,
): Promise<void> {
  const open = await prisma.alert.findFirst({
    where: { shop, type, status: { in: ["open", "acknowledged"] } },
  });
  if (active && !open) {
    await prisma.alert.create({ data: { shop, type, severity, message, status: "open" } });
    return;
  }
  if (!active && open) {
    await prisma.alert.update({
      where: { id: open.id },
      data: { status: "resolved", resolvedAt: new Date() },
    });
  }
}
