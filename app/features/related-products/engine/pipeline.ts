import type { EngineProduct, RelationshipEdge, RelationshipType } from "../intelligence/types";
import {
  buildCandidateIndex,
  candidatesFor,
  type CandidateIndex,
} from "./candidates";
import { scorePair, type ScoreOptions } from "./rank";
import type { AdvancedRules } from "../settings";

const DEFAULT_LIMITS: Record<RelationshipType, number> = {
  similar: 8,
  accessory: 8,
  compatible: 8,
  cross_sell: 8,
  alternative: 6,
  upgrade: 4,
  replacement: 4,
  bundle: 4,
  multipack: 4,
  complete_the_set: 6,
};

export type GenerateRelationshipOptions = {
  sourceIds?: string[];
  limits?: Partial<Record<RelationshipType, number>>;
  rules?: AdvancedRules;
};

export function generateRelationships(
  products: EngineProduct[],
  options?: GenerateRelationshipOptions,
): RelationshipEdge[] {
  const prepared = prepareGenerate(products, options);
  const edges: RelationshipEdge[] = [];
  for (const source of prepared.sources) {
    edges.push(...scoreSource(source, prepared));
  }
  return edges;
}

/** Same scoring as `generateRelationships`, but yields so job UI can update. */
export async function generateRelationshipsAsync(
  products: EngineProduct[],
  options?: GenerateRelationshipOptions & {
    shouldAbort?: () => Promise<void>;
    onProgress?: (done: number, total: number) => Promise<void>;
    yieldEvery?: number;
  },
): Promise<RelationshipEdge[]> {
  const prepared = prepareGenerate(products, options);
  const edges: RelationshipEdge[] = [];
  const yieldEvery = options?.yieldEvery ?? 25;
  let done = 0;
  for (const source of prepared.sources) {
    await options?.shouldAbort?.();
    edges.push(...scoreSource(source, prepared));
    done += 1;
    if (done === 1 || done === prepared.sources.length || done % yieldEvery === 0) {
      await options?.onProgress?.(done, prepared.sources.length);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
  return edges;
}

function prepareGenerate(
  products: EngineProduct[],
  options?: GenerateRelationshipOptions,
): {
  index: CandidateIndex;
  limits: Record<RelationshipType, number>;
  sources: EngineProduct[];
  scoreOptions: ScoreOptions;
} {
  return {
    index: buildCandidateIndex(products),
    limits: {
      ...DEFAULT_LIMITS,
      ...(options?.rules?.type_limits as Partial<Record<RelationshipType, number>> | undefined),
      ...options?.limits,
    },
    sources: options?.sourceIds
      ? products.filter((product) => options.sourceIds!.includes(product.id))
      : products,
    scoreOptions: {
      minConfidence: options?.rules?.min_confidence ?? 0,
      inStockBoost: options?.rules?.in_stock_boost ?? 0,
    },
  };
}

function scoreSource(
  source: EngineProduct,
  prepared: ReturnType<typeof prepareGenerate>,
): RelationshipEdge[] {
  const scored = candidatesFor(source, prepared.index)
    .filter((target) => target.status === "ACTIVE" && target.published)
    .map((target) => scorePair(source, target, prepared.scoreOptions));
  return selectPerType(scored, prepared.limits);
}

function selectPerType(
  scored: RelationshipEdge[],
  limits: Record<RelationshipType, number>,
): RelationshipEdge[] {
  const grouped = new Map<RelationshipType, RelationshipEdge[]>();
  for (const edge of scored) {
    const list = grouped.get(edge.type) ?? [];
    list.push(edge);
    grouped.set(edge.type, list);
  }

  const selected: RelationshipEdge[] = [];
  for (const [type, list] of grouped) {
    const accepted = list
      .filter((edge) => edge.status === "accepted")
      .sort((left, right) => right.relationshipScore - left.relationshipScore)
      .slice(0, limits[type])
      .map((edge, position) => ({ ...edge, position }));
    selected.push(...accepted);
    selected.push(...list.filter((edge) => edge.status === "rejected").slice(0, 20));
  }
  return selected;
}

export function rollupIds(edges: RelationshipEdge[], limit = 12): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  const accepted = edges
    .filter((edge) => edge.status === "accepted")
    .sort((left, right) => right.relationshipScore - left.relationshipScore);
  for (const edge of accepted) {
    if (seen.has(edge.targetGid)) continue;
    seen.add(edge.targetGid);
    ids.push(edge.targetGid);
    if (ids.length >= limit) break;
  }
  return ids;
}

export function idsForType(
  edges: RelationshipEdge[],
  type: RelationshipType,
  limit = 12,
): string[] {
  return edges
    .filter((edge) => edge.status === "accepted" && edge.type === type)
    .sort((left, right) => left.position - right.position)
    .slice(0, limit)
    .map((edge) => edge.targetGid);
}
