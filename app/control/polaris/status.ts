import type { BadgeProps } from "@shopify/polaris";

/**
 * Single source of truth for turning a domain status string into Polaris Badge
 * props. Every control page reads statuses from here so tone and wording stay
 * consistent, the way they are across Shopify Admin.
 */
export type StatusBadgeProps = {
  children: string;
  tone?: BadgeProps["tone"];
  progress?: BadgeProps["progress"];
};

const LABELS: Record<string, string> = {
  active: "Active",
  trial: "Trial",
  past_due: "Past due",
  cancelled: "Cancelled",
  expired: "Expired",
  suspended: "Suspended",
  paused: "Paused",
  maintenance: "In maintenance",
  blocked: "Blocked",
  healthy: "Healthy",
  warning: "Needs attention",
  critical: "Critical",
  ok: "Healthy",
  error: "Error",
  unknown: "Unknown",
  pending: "Pending",
  running: "Running",
  success: "Completed",
  completed: "Completed",
  failed: "Failed",
  retrying: "Retrying",
  processing: "Processing",
  acknowledged: "Acknowledged",
  resolved: "Resolved",
  open: "Open",
  default: "Plan default",
  enable: "Force on",
  disable: "Force off",
  billing: "Billing",
  keys: "Keys",
  catalog: "Catalog",
  operations: "Operations",
  overview: "Overview",
  activity: "Activity",
  settings: "Settings",
  "catalog-sync": "Catalog sync",
  "related-products": "Generate relationships",
  "webhook-events": "Webhook processing",
  staff: "Users",
  accepted: "Accepted",
  suggested: "Suggested",
  rejected: "Rejected",
  auto: "Automatic",
  manual: "Manual",
};

/** Human label for a snake_case domain value. */
export function labelFor(value: string): string {
  return (
    LABELS[value] ??
    value.replaceAll("_", " ").replace(/\b\w/g, (char) => char.toUpperCase())
  );
}

/** Subscription state: the merchant's commercial standing. */
export function subscriptionBadge(status: string): StatusBadgeProps {
  switch (status) {
    case "active":
      return { children: labelFor(status), tone: "success", progress: "complete" };
    case "trial":
      return { children: labelFor(status), tone: "info", progress: "partiallyComplete" };
    case "past_due":
      return { children: labelFor(status), tone: "warning", progress: "partiallyComplete" };
    case "suspended":
    case "cancelled":
    case "expired":
      return { children: labelFor(status), tone: "critical", progress: "incomplete" };
    default:
      return { children: labelFor(status), progress: "incomplete" };
  }
}

/** Service state: whether Merchkit is operating for the store. */
export function serviceBadge(status: string): StatusBadgeProps {
  switch (status) {
    case "active":
      return { children: labelFor(status), tone: "success", progress: "complete" };
    case "maintenance":
      return { children: labelFor(status), tone: "info", progress: "partiallyComplete" };
    case "paused":
      return { children: labelFor(status), tone: "warning", progress: "partiallyComplete" };
    case "suspended":
    case "blocked":
      return { children: labelFor(status), tone: "critical", progress: "incomplete" };
    default:
      return { children: labelFor(status), progress: "incomplete" };
  }
}

/** Derived store health from `app/control/health.ts`. */
export function healthBadge(level: string): StatusBadgeProps {
  switch (level) {
    case "healthy":
    case "ok":
      return { children: labelFor(level), tone: "success", progress: "complete" };
    case "warning":
      return { children: labelFor(level), tone: "warning", progress: "partiallyComplete" };
    case "critical":
      return { children: labelFor(level), tone: "critical", progress: "incomplete" };
    case "suspended":
      return { children: labelFor(level), tone: "critical", progress: "incomplete" };
    default:
      return { children: labelFor(level), progress: "incomplete" };
  }
}

/** JobRun.status — running | success | error | cancelled | paused. */
export function jobBadge(status: string): StatusBadgeProps {
  switch (status) {
    case "success":
      return { children: labelFor(status), tone: "success", progress: "complete" };
    case "error":
      return { children: labelFor(status), tone: "critical", progress: "incomplete" };
    case "running":
      return { children: labelFor(status), tone: "info", progress: "partiallyComplete" };
    case "paused":
      return { children: labelFor(status), tone: "warning", progress: "partiallyComplete" };
    case "cancelled":
      return { children: "Stopped", progress: "incomplete" };
    default:
      return { children: labelFor(status), progress: "incomplete" };
  }
}

/** WebhookEvent.status — pending | processing | completed | failed. */
export function webhookBadge(status: string): StatusBadgeProps {
  switch (status) {
    case "completed":
      return { children: labelFor(status), tone: "success", progress: "complete" };
    case "failed":
      return { children: labelFor(status), tone: "critical", progress: "incomplete" };
    case "processing":
      return { children: labelFor(status), tone: "info", progress: "partiallyComplete" };
    case "retrying":
      return { children: labelFor(status), tone: "warning", progress: "partiallyComplete" };
    case "pending":
      return { children: labelFor(status), tone: "attention", progress: "incomplete" };
    default:
      return { children: labelFor(status), progress: "incomplete" };
  }
}

/** ShopSyncState.webhookHealth — ok | error | unknown. */
export function webhookHealthBadge(health: string): StatusBadgeProps {
  return healthBadge(health === "ok" ? "healthy" : health);
}

/** Alert severity. */
export function severityBadge(severity: string): StatusBadgeProps {
  switch (severity) {
    case "critical":
      return { children: labelFor(severity), tone: "critical" };
    case "warning":
      return { children: labelFor(severity), tone: "warning" };
    default:
      return { children: labelFor(severity), tone: "info" };
  }
}

/** Alert lifecycle status. */
export function alertStatusBadge(status: string): StatusBadgeProps {
  switch (status) {
    case "resolved":
      return { children: labelFor(status), tone: "success", progress: "complete" };
    case "acknowledged":
      return { children: labelFor(status), tone: "info", progress: "partiallyComplete" };
    default:
      return { children: labelFor(status), tone: "attention", progress: "incomplete" };
  }
}

/** Relationship row status on the store catalog tab. */
export function relationshipStatusBadge(status: string): StatusBadgeProps {
  switch (status) {
    case "accepted":
      return { children: labelFor(status), tone: "success", progress: "complete" };
    case "suggested":
    case "pending":
      return { children: labelFor(status), tone: "warning", progress: "partiallyComplete" };
    case "rejected":
      return { children: labelFor(status), tone: "critical", progress: "incomplete" };
    default:
      return { children: labelFor(status) };
  }
}

/** Connection state derived from install/uninstall. */
export function connectionBadge(uninstalledAt: string | null): StatusBadgeProps {
  return uninstalledAt
    ? { children: "Disconnected", tone: "critical", progress: "incomplete" }
    : { children: "Connected", tone: "success", progress: "complete" };
}

/** Whether a commercial plan can be assigned to new merchants. */
export function planAvailabilityBadge(active: boolean): StatusBadgeProps {
  return active
    ? { children: "Available", tone: "success", progress: "complete" }
    : { children: "Inactive", progress: "incomplete" };
}
