import { createHash } from "node:crypto";
import type { ProductSnapshot } from "./intelligence/types";
import { MERCHANDISING_FIELDS } from "./intelligence/types";
import { isPublishedRelationshipMetafield } from "./definitions";

export function emptySnapshot(): ProductSnapshot {
  return {
    title: "",
    description: "",
    category: "",
    productType: "",
    vendor: "",
    tags: [],
    collections: [],
    options: [],
    variants: [],
    metafields: [],
    status: "ACTIVE",
    published: true,
    price: 0,
    inventory: null,
    tracksInventory: true,
    handle: "",
    locked: false,
    primaryCollectionId: null,
  };
}

export function merchantMetafields(snapshot: ProductSnapshot) {
  return snapshot.metafields.filter(
    (item) => !isPublishedRelationshipMetafield(item.namespace, item.key),
  );
}

export function snapshotFieldValue(
  snapshot: ProductSnapshot,
  key: keyof ProductSnapshot,
): unknown {
  if (key === "metafields") return merchantMetafields(snapshot);
  return snapshot[key];
}

export function merchandisingHash(snapshot: ProductSnapshot): string {
  const payload: Record<string, unknown> = {};
  for (const field of MERCHANDISING_FIELDS) {
    payload[field] = snapshotFieldValue(snapshot, field);
  }
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export function parseSnapshot(raw: string): ProductSnapshot {
  try {
    return { ...emptySnapshot(), ...(JSON.parse(raw) as Partial<ProductSnapshot>) };
  } catch {
    return emptySnapshot();
  }
}

export function diffSnapshots(
  previous: ProductSnapshot | null,
  next: ProductSnapshot,
): string[] {
  if (!previous) return ["created"];
  const changed: string[] = [];
  const keys = new Set([
    ...MERCHANDISING_FIELDS,
    "inventory",
    "tracksInventory",
    "price",
    "locked",
  ] as const);
  for (const key of keys) {
    if (
      JSON.stringify(snapshotFieldValue(previous, key)) !==
      JSON.stringify(snapshotFieldValue(next, key))
    ) {
      changed.push(key);
    }
  }
  return changed;
}

export function isMerchandisingChange(changed: string[]): boolean {
  return changed.some((field) =>
    (MERCHANDISING_FIELDS as readonly string[]).includes(field),
  );
}

export function isInventoryOnlyChange(changed: string[]): boolean {
  if (!changed.length) return false;
  return changed.every(
    (field) => field === "inventory" || field === "tracksInventory" || field === "price",
  );
}
