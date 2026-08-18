import { describe, expect, it } from "vitest";
import {
  catalogJobPercent,
  formatCatalogProgress,
} from "../../app/features/related-products/catalog";

describe("catalog progress", () => {
  it("formats counts and percent when total is known", () => {
    const message = formatCatalogProgress({
      message: "Saving products",
      done: 1200,
      total: 6491,
    });
    expect(message).toContain("Saving products");
    expect(message).toContain("(18%)");
  });

  it("formats a running count when total is unknown", () => {
    const message = formatCatalogProgress({
      message: "Exporting catalog from Shopify",
      done: 12400,
    });
    expect(message).toContain("Exporting catalog from Shopify");
    expect(message).toContain("so far");
  });

  it("labels Shopify export object counts as not products", () => {
    const message = formatCatalogProgress({
      message: "Exporting catalog from Shopify",
      done: 100421,
      phase: "export",
    });
    expect(message).toContain("100,421");
    expect(message).toContain("objects (not products)");
    expect(message).not.toContain("so far");
  });

  it("uses the same percent as the count in the message", () => {
    const update = {
      message: "Saving products",
      done: 650,
      total: 6491,
      phase: "save_products" as const,
    };
    expect(catalogJobPercent(update)).toBe(10);
    expect(formatCatalogProgress(update)).toContain("(10%)");
  });
});
