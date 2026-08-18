import { describe, expect, it } from "vitest";
import { publishResumeIndex } from "../../app/features/related-products/publish";
import { shouldResumePublishing } from "../../app/features/related-products/sync";

describe("publishResumeIndex", () => {
  const gids = ["gid://shopify/Product/1", "gid://shopify/Product/2", "gid://shopify/Product/3"];

  it("starts at the beginning when nothing was saved", () => {
    expect(publishResumeIndex(gids, null)).toBe(0);
  });

  it("continues after the last written product", () => {
    expect(publishResumeIndex(gids, "gid://shopify/Product/1")).toBe(1);
    expect(publishResumeIndex(gids, "gid://shopify/Product/2")).toBe(2);
  });
});

describe("shouldResumePublishing", () => {
  const productGid = "gid://shopify/Product/9865358115130";

  it("resumes metafield writes after a 401 if a product cursor was saved", () => {
    expect(shouldResumePublishing("Shopify returned 401 Unauthorized", productGid)).toBe(true);
    expect(
      shouldResumePublishing(
        "Writing metafields · 2,980 of 3,670 (81%) · failed: Shopify returned 401 Unauthorized",
        productGid,
      ),
    ).toBe(true);
  });

  it("does not skip catalog work just because a product gid was stored", () => {
    expect(
      shouldResumePublishing("Starting catalog sync from Shopify", productGid),
    ).toBe(false);
    expect(
      shouldResumePublishing(
        "Starting catalog sync from Shopify · failed: Shopify returned 401 Unauthorized",
        productGid,
      ),
    ).toBe(false);
  });
});
