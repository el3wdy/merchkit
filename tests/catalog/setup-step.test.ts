import { describe, expect, it } from "vitest";
import { setupJobStep } from "../../app/features/related-products/setup";

describe("setupJobStep", () => {
  it("keeps catalog-sync on copy the catalog", () => {
    expect(setupJobStep("catalog-sync", "Saving products · 650 of 6,491 (10%)")).toBe(
      "catalog",
    );
  });

  it("treats writing metafields as build related products", () => {
    expect(
      setupJobStep("related-products", "Writing metafields · 206 of 3,670 (6%)"),
    ).toBe("relationships");
  });

  it("treats catalog save inside a rebuild as copy the catalog", () => {
    expect(setupJobStep("related-products", "Saving products · 350 of 6,491 (5%)")).toBe(
      "catalog",
    );
  });

  it("keeps local scoring on build related products", () => {
    expect(
      setupJobStep("related-products", "Building relationships · 120 of 3,670 (3%)"),
    ).toBe("relationships");
    expect(
      setupJobStep("related-products", "Preparing products · 50 of 3,670 (1%)"),
    ).toBe("relationships");
    expect(
      setupJobStep("related-products", "Saving relationships · 50 of 3,670 (1%)"),
    ).toBe("relationships");
  });
});

describe("rankSampleProduct", () => {
  it("prefers an in-stock live product that already has related items", async () => {
    const { rankSampleProduct } = await import("../../app/features/related-products/setup");
    const picked = rankSampleProduct([
      { id: "draft", available: false, relatedCount: 4 },
      { id: "oos", available: false, relatedCount: 2 },
      { id: "live", available: true, relatedCount: 3 },
    ]);
    expect(picked?.id).toBe("live");
  });
});
