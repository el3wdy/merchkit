import { describe, expect, it } from "vitest";
import { productStorefrontUrl } from "../../app/control/storefront-url";

describe("productStorefrontUrl", () => {
  it("uses the primary public domain rather than the myshopify domain", () => {
    expect(productStorefrontUrl("https://shop.example.com", "summer-shirt")).toBe(
      "https://shop.example.com/products/summer-shirt",
    );
  });

  it("encodes handles and declines incomplete or malformed values", () => {
    expect(productStorefrontUrl("https://shop.example.com/path", "shirt / blue")).toBe(
      "https://shop.example.com/products/shirt%20%2F%20blue",
    );
    expect(productStorefrontUrl(null, "shirt")).toBeNull();
    expect(productStorefrontUrl("not a URL", "shirt")).toBeNull();
  });
});
