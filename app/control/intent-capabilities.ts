import type { Capability } from "./capabilities";

/**
 * Maps a store-action `intent` to the capability that must already be granted.
 * UI `can()` checks are display-only; loaders/actions enforce this map.
 */
export function capabilityForIntent(
  intent: string,
  featureId?: string,
): Capability | null {
  switch (intent) {
    case "assign_plan":
    case "set_subscription":
    case "extend_trial":
    case "set_trial_end":
    case "custom_price":
    case "custom_limits":
    case "free_access":
      return "can_edit_subscriptions";
    case "set_service":
    case "set_processing":
      return "can_manage_service";
    case "set_flags":
    case "support_fields":
    case "add_note":
    case "create_anthropic_key":
    case "update_anthropic_key_limits":
    case "disable_anthropic_key":
    case "enable_anthropic_key":
    case "revoke_anthropic_key":
    case "rotate_anthropic_key":
      return "can_edit_stores";
    case "feature_override":
      return "can_manage_feature_flags";
    case "sync_changed":
    case "sync_full":
    case "sync_selected":
    case "retry_webhooks":
    case "reregister_webhooks":
      return "can_run_sync";
    case "rebuild":
    case "rebuild_selected":
      return "can_run_rebuild";
    case "recreate_metafields":
    case "republish":
    case "delete_metafield":
      return "can_manage_metafields";
    case "retry_job":
    case "pause_job":
    case "stop_job":
    case "resume_job":
      return featureId === "catalog-sync" ? "can_run_sync" : "can_run_rebuild";
    case "impersonate":
      return "can_impersonate_store";
    default:
      return null;
  }
}
