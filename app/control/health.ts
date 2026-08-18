import type { HealthLevel, ServiceStatus } from "./types";

export type HealthInput = {
  serviceStatus: ServiceStatus;
  uninstalledAt: string | null;
  webhookHealth: string;
  /** Latest catalog-sync / related-products jobs that are currently failed. */
  failedJobs: number;
  failedWebhooks: number;
  lastWebhookAt: string | null;
  lastRebuildAt: string | null;
  coverage: number;
  webhookStaleHours: number;
  catalogStaleHours: number;
};

export function countOpenFailedJobs(
  latestJobs: Array<{ status: string } | null | undefined>,
): number {
  return latestJobs.filter((job) => job?.status === "error").length;
}

export function storeHealth(input: HealthInput): HealthLevel {
  if (input.uninstalledAt || input.serviceStatus === "blocked") return "suspended";
  if (input.serviceStatus === "suspended") return "suspended";
  if (input.failedJobs > 0 || input.failedWebhooks > 3) return "critical";
  if (input.webhookHealth === "error") return "critical";

  const webhookAge = hoursSince(input.lastWebhookAt);
  const rebuildAge = hoursSince(input.lastRebuildAt);
  if (
    (webhookAge != null && webhookAge > input.webhookStaleHours) ||
    (rebuildAge != null && rebuildAge > input.catalogStaleHours) ||
    input.coverage < 0.4 ||
    input.serviceStatus === "paused" ||
    input.serviceStatus === "maintenance"
  ) {
    return "warning";
  }
  return "healthy";
}

function hoursSince(iso: string | null): number | null {
  if (!iso) return null;
  return (Date.now() - new Date(iso).getTime()) / 36e5;
}
