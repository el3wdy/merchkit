import { describe, expect, it } from "vitest";
import { isStaleEvent } from "../../app/features/related-products/ordering";
import { snapshotFromWebhookPayload } from "../../app/features/related-products/webhook-payload";
import { metafieldWrites } from "../../app/features/related-products/publish";
import type { RelationshipEdge } from "../../app/features/related-products/intelligence/types";

describe("webhook ordering", () => {
  it("skips older payloads", () => {
    const existing = new Date("2026-08-15T12:00:00Z");
    const incoming = new Date("2026-08-15T11:00:00Z");
    expect(isStaleEvent(incoming, existing)).toBe(true);
    expect(isStaleEvent(existing, incoming)).toBe(false);
    expect(isStaleEvent(null, existing)).toBe(false);
  });
});

describe("webhook payload", () => {
  it("sums variant inventory", () => {
    const snapshot = snapshotFromWebhookPayload({
      title: "Case",
      handle: "case",
      status: "active",
      variants: [
        { price: "10.00", inventory_quantity: 2 },
        { price: "10.00", inventory_quantity: 3 },
      ],
    });
    expect(snapshot.inventory).toBe(5);
  });
});

describe("publish rollup", () => {
  it("always writes custom.related_products plus merchkit typed lists", () => {
    const edges: RelationshipEdge[] = [
      {
        sourceGid: "gid://shopify/Product/1",
        targetGid: "gid://shopify/Product/2",
        type: "accessory",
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
      },
      {
        sourceGid: "gid://shopify/Product/1",
        targetGid: "gid://shopify/Product/3",
        type: "accessory",
        status: "rejected",
        relevance: 0,
        compatibility: 0,
        relationshipScore: 0,
        confidence: 0,
        confidenceLevel: "rejected",
        evidence: [],
        conflicts: ["connector"],
        origin: "auto",
        locked: false,
        position: 0,
      },
    ];
    const writes = metafieldWrites("gid://shopify/Product/1", edges);
    const rollup = writes.find((item) => item.namespace === "custom" && item.key === "related_products");
    const accessories = writes.find((item) => item.namespace === "merchkit" && item.key === "accessories");
    expect(rollup?.value).toContain("gid://shopify/Product/2");
    expect(rollup?.value).not.toContain("gid://shopify/Product/3");
    expect(accessories?.value).toContain("gid://shopify/Product/2");
  });
});
