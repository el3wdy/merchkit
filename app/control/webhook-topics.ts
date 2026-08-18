/**
 * Helpers for the inbound webhook topics this app receives.
 *
 * `WebhookEvent.topic` stores whatever Shopify sent (`PRODUCTS_UPDATE` or
 * `products/update`), so everything normalises first. The receiving route is
 * derived from the topic and always matches a real file under
 * `app/routes/webhooks.*.tsx` — there is no stored endpoint to display.
 */

export function normalizeTopic(topic: string): string {
  return topic.toUpperCase().replaceAll("/", "_");
}

const TOPIC_LABELS: Record<string, string> = {
  PRODUCTS_CREATE: "Product created",
  PRODUCTS_UPDATE: "Product updated",
  PRODUCTS_DELETE: "Product deleted",
  COLLECTIONS_CREATE: "Collection created",
  COLLECTIONS_UPDATE: "Collection updated",
  COLLECTIONS_DELETE: "Collection deleted",
  APP_UNINSTALLED: "App uninstalled",
  APP_SCOPES_UPDATE: "Access scopes updated",
};

/** Human wording for a topic, e.g. `PRODUCTS_UPDATE` -> "Product updated". */
export function topicLabel(topic: string): string {
  const normalized = normalizeTopic(topic);
  return (
    TOPIC_LABELS[normalized] ??
    normalized
      .toLowerCase()
      .replaceAll("_", " ")
      .replace(/\b\w/, (char) => char.toUpperCase())
  );
}

/**
 * The route in this app that receives the topic. Returns null when no
 * subscription in `shopify.app.toml` maps to it, which is itself worth showing.
 */
export function topicRoute(topic: string): string | null {
  const normalized = normalizeTopic(topic);
  if (normalized === "APP_UNINSTALLED") return "/webhooks/app/uninstalled";
  if (normalized === "APP_SCOPES_UPDATE") return "/webhooks/app/scopes_update";
  if (normalized.startsWith("PRODUCTS_") || normalized.startsWith("COLLECTIONS_")) {
    return "/webhooks/catalog";
  }
  return null;
}

/** Raw `changedFields` is a comma separated string. */
export function changedFieldList(changedFields: string | null): string[] {
  if (!changedFields) return [];
  return changedFields
    .split(",")
    .map((field) => field.trim())
    .filter(Boolean);
}

/** One-line error summary for a table cell. */
export function errorSummary(error: string | null, max = 90): string {
  if (!error) return "";
  const firstLine = error.split("\n")[0]?.trim() ?? "";
  return firstLine.length > max ? `${firstLine.slice(0, max - 1)}…` : firstLine;
}
