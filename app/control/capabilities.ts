export const CAPABILITIES = [
  "can_view_stores",
  "can_edit_stores",
  "can_view_subscriptions",
  "can_edit_subscriptions",
  "can_manage_service",
  "can_impersonate_store",
  "can_view_billing",
  "can_view_usage",
  "can_run_sync",
  "can_run_rebuild",
  "can_manage_metafields",
  "can_view_logs",
  "can_manage_feature_flags",
  "can_manage_staff",
  "can_manage_config",
  "can_view_cost",
] as const;

export type Capability = (typeof CAPABILITIES)[number];

export const ALL_CAPABILITIES: Capability[] = [...CAPABILITIES];

export function parseCapabilities(raw: string): Capability[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is Capability =>
      CAPABILITIES.includes(item as Capability),
    );
  } catch {
    return [];
  }
}

export function hasCapability(
  granted: readonly string[],
  needed: Capability,
): boolean {
  return granted.includes(needed);
}
