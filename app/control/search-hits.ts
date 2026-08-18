import type { Capability } from "./capabilities";
import { hasCapability } from "./capabilities";

export type SearchHitKind =
  | "store"
  | "product"
  | "staff"
  | "job"
  | "webhook"
  | "alert"
  | "plan";

export type SearchHit = {
  kind: SearchHitKind;
  id: string;
  title: string;
  subtitle: string;
  href: string;
};

export type SearchHitGroup = {
  kind: SearchHitKind;
  title: string;
  hits: SearchHit[];
};

export type SearchScope = {
  kind: SearchHitKind;
  label: string;
  capability: Capability;
};

const KIND_ORDER: SearchHitKind[] = [
  "store",
  "product",
  "staff",
  "job",
  "webhook",
  "alert",
  "plan",
];

/**
 * Overlay chips. Unscoped live search only queries Stores so we never scan
 * products, jobs, and webhooks on every keystroke.
 */
export const SEARCH_SCOPES: SearchScope[] = [
  { kind: "store", label: "Stores", capability: "can_view_stores" },
  { kind: "product", label: "Products", capability: "can_view_stores" },
  { kind: "staff", label: "Users", capability: "can_manage_staff" },
  { kind: "job", label: "Jobs", capability: "can_view_logs" },
  { kind: "webhook", label: "Webhooks", capability: "can_view_logs" },
  { kind: "plan", label: "Plans", capability: "can_view_billing" },
];

/** Cheap default when no chip is selected. */
export const DEFAULT_SEARCH_KINDS: SearchHitKind[] = ["store"];

export function searchKindLabel(kind: SearchHitKind): string {
  switch (kind) {
    case "store":
      return "Stores";
    case "product":
      return "Products";
    case "staff":
      return "Users";
    case "job":
      return "Jobs";
    case "webhook":
      return "Webhooks";
    case "alert":
      return "Alerts";
    case "plan":
      return "Plans";
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function parseSearchKind(
  value: string | null | undefined,
): SearchHitKind | null {
  if (!value) return null;
  return KIND_ORDER.includes(value as SearchHitKind)
    ? (value as SearchHitKind)
    : null;
}

export function allowedSearchKinds(
  capabilities: readonly string[],
): SearchHitKind[] {
  return SEARCH_SCOPES.filter((scope) =>
    hasCapability(capabilities, scope.capability),
  ).map((scope) => scope.kind);
}

export function kindsForSearch(
  kind: SearchHitKind | null,
  capabilities: readonly string[],
): SearchHitKind[] {
  const allowed = new Set(allowedSearchKinds(capabilities));
  if (kind) return allowed.has(kind) ? [kind] : [];
  return DEFAULT_SEARCH_KINDS.filter((entry) => allowed.has(entry));
}

export function groupSearchHits(hits: SearchHit[]): SearchHitGroup[] {
  const grouped = new Map<SearchHitKind, SearchHit[]>();
  for (const hit of hits) {
    const list = grouped.get(hit.kind) ?? [];
    list.push(hit);
    grouped.set(hit.kind, list);
  }
  return KIND_ORDER.flatMap((kind) => {
    const groupHits = grouped.get(kind);
    if (!groupHits?.length) return [];
    return [{ kind, title: searchKindLabel(kind), hits: groupHits }];
  });
}

export function searchFieldPlaceholder(userAgent: string): string {
  return /Mac|iPhone|iPad|iPod/i.test(userAgent) ? "Search ⌘ K" : "Search Ctrl+K";
}
