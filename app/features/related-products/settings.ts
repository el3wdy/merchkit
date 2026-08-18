export type ScoreWeights = {
  same_primary_collection: number;
  additional_shared_collection: number;
  same_product_type: number;
  same_vendor: number;
  matching_important_tag: number;
  similar_price: number;
  out_of_stock: number;
};

export type AdvancedRules = {
  min_confidence?: number;
  in_stock_boost?: number;
  type_limits?: Partial<Record<string, number>>;
};

export type RelatedProductsSettings = {
  enabled: boolean;
  top_n: number;
  min_score: number;
  price_similarity_percent: number;
  excluded_collection_handles: string[];
  important_tags: string[];
  weights: ScoreWeights;
  advanced_rules: AdvancedRules;
};

export const DEFAULT_RELATED_SETTINGS: RelatedProductsSettings = {
  enabled: true,
  top_n: 12,
  min_score: 1,
  price_similarity_percent: 25,
  excluded_collection_handles: ["all", "frontpage"],
  important_tags: [],
  weights: {
    same_primary_collection: 10,
    additional_shared_collection: 5,
    same_product_type: 4,
    same_vendor: 3,
    matching_important_tag: 2,
    similar_price: 2,
    out_of_stock: -100,
  },
  advanced_rules: {},
};

export function parseRelatedSettings(
  raw: Record<string, unknown> | undefined,
): RelatedProductsSettings {
  const weights = {
    ...DEFAULT_RELATED_SETTINGS.weights,
    ...((raw?.weights as Partial<ScoreWeights> | undefined) ?? {}),
  };

  return {
    enabled: raw?.enabled !== false,
    top_n: numberOr(raw?.top_n, DEFAULT_RELATED_SETTINGS.top_n),
    min_score: numberOr(raw?.min_score, DEFAULT_RELATED_SETTINGS.min_score),
    price_similarity_percent: numberOr(
      raw?.price_similarity_percent,
      DEFAULT_RELATED_SETTINGS.price_similarity_percent,
    ),
    excluded_collection_handles: stringList(
      raw?.excluded_collection_handles,
      DEFAULT_RELATED_SETTINGS.excluded_collection_handles,
    ),
    important_tags: stringList(raw?.important_tags, []),
    weights,
    advanced_rules: parseAdvancedRules(raw?.advanced_rules),
  };
}

export function parseAdvancedRules(raw: unknown): AdvancedRules {
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      return parseAdvancedRules(JSON.parse(raw));
    } catch {
      return {};
    }
  }
  if (typeof raw !== "object") return {};
  const value = raw as Record<string, unknown>;
  const typeLimits =
    value.type_limits && typeof value.type_limits === "object"
      ? Object.fromEntries(
          Object.entries(value.type_limits as Record<string, unknown>)
            .map(([key, limit]) => [key, Number(limit)])
            .filter(([, limit]) => Number.isFinite(limit)),
        )
      : undefined;
  return {
    min_confidence:
      typeof value.min_confidence === "number" ? value.min_confidence : undefined,
    in_stock_boost:
      typeof value.in_stock_boost === "number" ? value.in_stock_boost : undefined,
    type_limits: typeLimits,
  };
}

function numberOr(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function stringList(value: unknown, fallback: string[]): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === "string") {
    return value
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [...fallback];
}
