import { emptySnapshot } from "./snapshot";
import type { ProductSnapshot } from "./intelligence/types";

export function snapshotFromWebhookPayload(
  payload: Record<string, unknown>,
): ProductSnapshot {
  const snapshot = emptySnapshot();
  snapshot.title = stringValue(payload.title);
  snapshot.handle = stringValue(payload.handle);
  snapshot.vendor = stringValue(payload.vendor);
  snapshot.productType = stringValue(payload.product_type);
  snapshot.status = mapStatus(payload.status);
  snapshot.published = payload.published_at != null && payload.published_at !== "";
  snapshot.tags = tagsFrom(payload.tags);
  snapshot.description = stringValue(payload.body_html).replace(/<[^>]+>/g, " ");
  const variants = Array.isArray(payload.variants) ? payload.variants : [];
  snapshot.variants = variants.map((variant) => {
    const row = asRecord(variant);
    return {
      sku: stringValue(row.sku),
      barcode: stringValue(row.barcode),
      price: Number(row.price ?? 0),
      options: [
        { name: "option1", value: stringValue(row.option1) },
        { name: "option2", value: stringValue(row.option2) },
        { name: "option3", value: stringValue(row.option3) },
      ].filter((option) => option.value),
    };
  });
  snapshot.options = Array.isArray(payload.options)
    ? payload.options.map((option) => {
        const row = asRecord(option);
        return {
          name: stringValue(row.name),
          values: Array.isArray(row.values) ? row.values.map(String) : [],
        };
      })
    : [];
  const first = asRecord(variants[0]);
  snapshot.price = Number(first.price ?? 0);
  snapshot.inventory = inventoryFromPayload(payload, variants);
  return snapshot;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function tagsFrom(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string") {
    return value.split(",").map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function mapStatus(value: unknown): string {
  const status = String(value ?? "active").toLowerCase();
  if (status === "draft") return "DRAFT";
  if (status === "archived") return "ARCHIVED";
  return "ACTIVE";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function inventoryFromPayload(
  payload: Record<string, unknown>,
  variants: unknown[],
): number | null {
  if (typeof payload.total_inventory === "number") return payload.total_inventory;
  let total = 0;
  let seen = false;
  for (const variant of variants) {
    const quantity = asRecord(variant).inventory_quantity;
    if (typeof quantity === "number") {
      total += quantity;
      seen = true;
    }
  }
  return seen ? total : null;
}

export function isSelfWritePayload(
  payload: Record<string, unknown>,
  local: ProductSnapshot,
): boolean {
  if (!local.title && !local.handle) return false;
  const incoming = snapshotFromWebhookPayload(payload);
  if (!catalogIdentityMatches(incoming, local)) return false;
  return inventoryMatch(incoming.inventory, local.inventory);
}

export function catalogIdentityMatches(
  incoming: ProductSnapshot,
  local: ProductSnapshot,
): boolean {
  return (
    incoming.title === local.title &&
    incoming.handle === local.handle &&
    incoming.vendor === local.vendor &&
    incoming.productType === local.productType &&
    incoming.status === local.status &&
    incoming.published === local.published &&
    tagsMatch(incoming.tags, local.tags)
  );
}

function tagsMatch(left: string[], right: string[]): boolean {
  const a = [...left].map((tag) => tag.toLowerCase()).sort();
  const b = [...right].map((tag) => tag.toLowerCase()).sort();
  return JSON.stringify(a) === JSON.stringify(b);
}

function inventoryMatch(
  incoming: number | null,
  local: number | null,
): boolean {
  if (incoming == null || local == null) return true;
  return incoming === local;
}
