import { getFeature } from "./features";
import type { AdminClient } from "./types";
import {
  isJobInflight,
  isJobWorkRunning,
  listInterruptedJobs,
  resumeExistingJob,
} from "./jobs";
import { drainPendingWebhooks } from "../features/related-products/webhook-process";
import { syncCatalogOnly } from "../features/related-products/sync";
import prisma from "../db.server";

const WATCH_MS = 20_000;
let started = false;

export function startJobWatchdog(
  adminForShop: (shop: string) => Promise<AdminClient>,
): void {
  if (started) return;
  started = true;
  void resumeInterruptedJobs(adminForShop);
  setInterval(() => {
    void resumeInterruptedJobs(adminForShop);
    void drainQueuedWebhooks(adminForShop);
  }, WATCH_MS);
}

export async function resumeInterruptedJobs(
  adminForShop: (shop: string) => Promise<AdminClient>,
): Promise<void> {
  const jobs = await listInterruptedJobs();
  for (const job of jobs) {
    if (isJobWorkRunning(job.id)) continue;
    if (isJobInflight(job.shop, job.featureId)) continue;

    if (job.featureId === "catalog-sync") {
      try {
        resumeExistingJob(job, async (jobId, signal) => {
          const admin = await adminForShop(job.shop);
          return syncCatalogOnly(admin, job.shop, jobId, signal);
        });
      } catch (error) {
        console.error("[merchkit] catalog-sync resume failed", job.shop, error);
      }
      continue;
    }

    const feature = getFeature(job.featureId);
    if (!feature?.onRebuild) continue;

    try {
      resumeExistingJob(job, async (jobId, signal) => {
        const admin = await adminForShop(job.shop);
        return feature.onRebuild!(admin, job.shop, jobId, signal);
      });
    } catch (error) {
      console.error("[merchkit] resume enqueue failed", job.shop, job.featureId, error);
    }
  }
}

async function drainQueuedWebhooks(
  adminForShop: (shop: string) => Promise<AdminClient>,
): Promise<void> {
  const shops = await prisma.webhookEvent.findMany({
    where: { status: { in: ["pending", "retrying", "processing"] } },
    distinct: ["shop"],
    select: { shop: true },
  });
  for (const row of shops) {
    try {
      const admin = await adminForShop(row.shop);
      await drainPendingWebhooks(admin, row.shop);
    } catch (error) {
      console.error("[merchkit] webhook drain failed", row.shop, error);
    }
  }
}
