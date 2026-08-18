import { ALL_CAPABILITIES, type Capability } from "./capabilities";

export const MIN_PASSWORD_LENGTH = 12;

/**
 * Human wording for every capability. Typed as a total record so adding a
 * capability to `CAPABILITIES` fails the build until it is labeled here.
 */
export const CAPABILITY_COPY: Record<
  Capability,
  { label: string; helpText: string }
> = {
  can_view_stores: {
    label: "View stores",
    helpText: "See merchant stores and their account information.",
  },
  can_edit_stores: {
    label: "Edit stores",
    helpText: "Change merchant account details, flags, and support ownership.",
  },
  can_manage_service: {
    label: "Manage service state",
    helpText: "Pause, suspend, or restore Merchkit processing for a store.",
  },
  can_impersonate_store: {
    label: "Start a support session",
    helpText: "Open an audited support session for a merchant store in Merchkit.",
  },
  can_view_subscriptions: {
    label: "View subscriptions",
    helpText: "See plan assignments and subscription status.",
  },
  can_edit_subscriptions: {
    label: "Manage subscriptions",
    helpText: "Change a merchant's plan, trial, or subscription status.",
  },
  can_view_billing: {
    label: "View billing",
    helpText: "See platform plans and revenue reporting.",
  },
  can_view_usage: {
    label: "View usage",
    helpText: "See usage and capacity reporting across merchants.",
  },
  can_view_cost: {
    label: "View costs",
    helpText: "See platform cost reporting and margin figures.",
  },
  can_run_sync: {
    label: "Run catalog sync",
    helpText: "Start catalog synchronization for a store.",
  },
  can_run_rebuild: {
    label: "Run relationship rebuild",
    helpText: "Start a full relationship rebuild, which is expensive to run.",
  },
  can_manage_metafields: {
    label: "Manage metafields",
    helpText: "Create, repair, and delete Shopify metafield definitions.",
  },
  can_view_logs: {
    label: "View operations logs",
    helpText: "See alerts, jobs, webhooks, errors, and the audit log.",
  },
  can_manage_feature_flags: {
    label: "Manage feature flags",
    helpText: "Change feature availability and per-store overrides.",
  },
  can_manage_staff: {
    label: "Manage users and roles",
    helpText: "Add users, change roles, and edit permissions.",
  },
  can_manage_config: {
    label: "Manage platform settings",
    helpText: "Change plans and global platform configuration.",
  },
};

export type PermissionGroup = {
  title: string;
  capabilities: Capability[];
};

/**
 * Shopify Admin groups POS permissions by area (Checkout, Orders, …).
 * Merchkit groups console capabilities the same way so a role editor can
 * show “4/12” per category and accordion sections.
 */
export const CAPABILITY_GROUPS: PermissionGroup[] = [
  {
    title: "Stores",
    capabilities: [
      "can_view_stores",
      "can_edit_stores",
      "can_manage_service",
      "can_impersonate_store",
    ],
  },
  {
    title: "Billing",
    capabilities: [
      "can_view_subscriptions",
      "can_edit_subscriptions",
      "can_view_billing",
      "can_view_usage",
      "can_view_cost",
    ],
  },
  {
    title: "Operations",
    capabilities: [
      "can_run_sync",
      "can_run_rebuild",
      "can_manage_metafields",
      "can_view_logs",
    ],
  },
  {
    title: "Platform",
    capabilities: [
      "can_manage_feature_flags",
      "can_manage_staff",
      "can_manage_config",
    ],
  },
];

const GROUPED = new Set(
  CAPABILITY_GROUPS.flatMap((group) => group.capabilities),
);
const UNGROUPED = ALL_CAPABILITIES.filter(
  (capability) => !GROUPED.has(capability),
);

export const ALL_PERMISSION_GROUPS: PermissionGroup[] = UNGROUPED.length
  ? [...CAPABILITY_GROUPS, { title: "Other", capabilities: UNGROUPED }]
  : CAPABILITY_GROUPS;

export type RoleCategory = {
  /** Short label for the Roles index Category column. */
  label: string;
  /** Groups that have at least one permission granted. */
  groups: string[];
};

/**
 * Shopify shows “Point of Sale” when a role is scoped to one area, and
 * “Custom” (with the areas listed) when it spans several. Full access is
 * its own category so Owner is not labeled Custom.
 */
export function roleCategory(granted: readonly Capability[]): RoleCategory {
  if (granted.length === 0) return { label: "No access", groups: [] };
  if (granted.length === ALL_CAPABILITIES.length) {
    return { label: "Full access", groups: ALL_PERMISSION_GROUPS.map((group) => group.title) };
  }
  const groups = ALL_PERMISSION_GROUPS.filter((group) =>
    group.capabilities.some((capability) => granted.includes(capability)),
  ).map((group) => group.title);
  if (groups.length === 1) return { label: groups[0], groups };
  return { label: "Custom", groups };
}

export function matchesPermissionQuery(
  capability: Capability,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const copy = CAPABILITY_COPY[capability];
  return (
    copy.label.toLowerCase().includes(needle) ||
    copy.helpText.toLowerCase().includes(needle) ||
    capability.toLowerCase().includes(needle)
  );
}
