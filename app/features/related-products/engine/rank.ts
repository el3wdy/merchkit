import type { EngineProduct, RelationshipEdge, RelationshipType } from "../intelligence/types";
import { attributeValue } from "../intelligence/extract";
import { taxonomyDistance } from "../intelligence/taxonomy";
import { classifyRelationship } from "./classify";
import { validateCompatibility } from "./compatibility";

const COMPAT_TYPES = new Set<RelationshipType>([
  "accessory",
  "compatible",
  "cross_sell",
  "complete_the_set",
]);

export type ScoreOptions = {
  minConfidence?: number;
  inStockBoost?: number;
};

export function scorePair(
  source: EngineProduct,
  target: EngineProduct,
  options?: ScoreOptions,
): RelationshipEdge {
  const type = classifyRelationship(source, target);
  const compatibility = validateCompatibility(source, target);
  const relevance = relevanceScore(source, target);
  const evidence = [
    `relationship ${type}`,
    ...compatibility.evidence,
    ...relevanceEvidence(source, target),
  ];

  if (!compatibility.ok && COMPAT_TYPES.has(type)) {
    return {
      sourceGid: source.id,
      targetGid: target.id,
      type,
      status: "rejected",
      relevance,
      compatibility: 0,
      relationshipScore: 0,
      confidence: 0,
      confidenceLevel: "rejected",
      evidence,
      conflicts: compatibility.conflicts,
      origin: "auto",
      locked: false,
      position: 0,
    };
  }

  if (!compatibility.ok && type === "similar") {
    // Similarity may still publish, but never as compatible/cross-sell.
  }

  const relationshipScore =
    relevance * 0.45 +
    compatibility.score * 0.4 +
    availabilityBoost(target, options?.inStockBoost);
  const confidence = Math.min(1, (relevance + compatibility.score) / 2);
  const confidenceLevel =
    confidence >= 0.8 ? "high" : confidence >= 0.55 ? "medium" : "low";

  const acceptedType = type === "cross_sell" ? "accessory" : type;
  const minConfidence = options?.minConfidence ?? 0;

  return {
    sourceGid: source.id,
    targetGid: target.id,
    type: acceptedType,
    status: confidence >= minConfidence ? "accepted" : "rejected",
    relevance,
    compatibility: compatibility.score,
    relationshipScore,
    confidence,
    confidenceLevel,
    evidence,
    conflicts: compatibility.conflicts,
    origin: "auto",
    locked: false,
    position: 0,
  };
}

function relevanceScore(source: EngineProduct, target: EngineProduct): number {
  let score = 0.2;
  if (source.snapshot.productType && source.snapshot.productType === target.snapshot.productType) {
    score += 0.2;
  }
  if (source.snapshot.vendor && source.snapshot.vendor === target.snapshot.vendor) {
    score += 0.1;
  }
  const sourceCols = new Set(source.snapshot.collections.map((item) => item.id));
  if (target.snapshot.collections.some((item) => sourceCols.has(item.id))) score += 0.2;
  if (
    attributeValue(source.attributes, "device_family") &&
    attributeValue(source.attributes, "device_family") ===
      attributeValue(target.attributes, "device_family")
  ) {
    score += 0.15;
  }
  const sourceTags = new Set(source.snapshot.tags.map((tag) => tag.toLowerCase()));
  if (target.snapshot.tags.some((tag) => sourceTags.has(tag.toLowerCase()))) score += 0.05;
  score += taxonomyDistance(source.snapshot.category, target.snapshot.category) * 0.15;
  return Math.min(1, score);
}

function relevanceEvidence(source: EngineProduct, target: EngineProduct): string[] {
  const evidence: string[] = [];
  if (source.snapshot.productType === target.snapshot.productType && source.snapshot.productType) {
    evidence.push("same product type");
  }
  const sourceCols = new Set(source.snapshot.collections.map((item) => item.id));
  if (target.snapshot.collections.some((item) => sourceCols.has(item.id))) {
    evidence.push("shared collection");
  }
  if (taxonomyDistance(source.snapshot.category, target.snapshot.category) > 0) {
    evidence.push("taxonomy overlap");
  }
  if (target.available) evidence.push("in stock");
  return evidence;
}

function availabilityBoost(target: EngineProduct, extra = 0): number {
  if (!target.available) return -0.3;
  if (target.status !== "ACTIVE" || !target.published) return -0.5;
  return 0.05 + extra;
}
