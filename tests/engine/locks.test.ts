import { describe, expect, it } from "vitest";
import { edgesToPersist } from "../../app/features/related-products/engine/locks";
import type { RelationshipEdge } from "../../app/features/related-products/intelligence/types";

function edge(target: string, type = "accessory"): RelationshipEdge {
  return {
    sourceGid: "gid://shopify/Product/1",
    targetGid: target,
    type: type as RelationshipEdge["type"],
    status: "accepted",
    relevance: 1,
    compatibility: 1,
    relationshipScore: 1,
    confidence: 1,
    confidenceLevel: "high",
    evidence: [],
    conflicts: [],
    origin: "auto",
    locked: false,
    position: 0,
  };
}

describe("locked edges", () => {
  it("never overwrites a locked target/type pair", () => {
    const locked = new Set(["gid://shopify/Product/locked:accessory"]);
    const persisted = edgesToPersist(
      [edge("gid://shopify/Product/locked"), edge("gid://shopify/Product/auto")],
      locked,
    );
    expect(persisted.map((item) => item.targetGid)).toEqual([
      "gid://shopify/Product/auto",
    ]);
  });
});
