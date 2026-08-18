import { describe, expect, it } from "vitest";
import { emptySnapshot, merchandisingHash } from "../../app/features/related-products/snapshot";
import { isSelfWritePayload } from "../../app/features/related-products/webhook-payload";
import { extractAttributes, attributeValue } from "../../app/features/related-products/intelligence/extract";

const local = {
  ...emptySnapshot(),
  title: "Case",
  handle: "case",
  vendor: "Acme",
  productType: "Case",
  tags: ["phone"],
  variants: [{ sku: "C1", barcode: "", price: 10, options: [] }],
};

describe("self-write webhook echoes", () => {
  it("ignores a product update that only bumped updated_at", () => {
    expect(
      isSelfWritePayload(
        {
          title: "Case",
          handle: "case",
          vendor: "Acme",
          product_type: "Case",
          status: "active",
          published_at: "2026-01-01T00:00:00Z",
          tags: "phone",
          variants: [{ sku: "C1", price: "10", barcode: null, inventory_quantity: 4 }],
          updated_at: "2026-08-15T21:51:00Z",
        },
        { ...local, inventory: 4 },
      ),
    ).toBe(true);
  });

  it("still ignores echoes when Shopify sends extra variants", () => {
    expect(
      isSelfWritePayload(
        {
          title: "Case",
          handle: "case",
          vendor: "Acme",
          product_type: "Case",
          status: "active",
          published_at: "2026-01-01T00:00:00Z",
          tags: "phone",
          variants: [
            { sku: "C1", price: "10", inventory_quantity: 2 },
            { sku: "C2", price: "12", inventory_quantity: 2 },
          ],
        },
        { ...local, inventory: 4 },
      ),
    ).toBe(true);
  });

  it("does not ignore a merchant title change", () => {
    expect(
      isSelfWritePayload(
        {
          title: "New Case",
          handle: "case",
          vendor: "Acme",
          product_type: "Case",
          status: "active",
          published_at: "2026-01-01T00:00:00Z",
          tags: "phone",
          variants: [{ sku: "C1", price: "10", barcode: "" }],
        },
        local,
      ),
    ).toBe(false);
  });

  it("does not ignore an inventory change", () => {
    expect(
      isSelfWritePayload(
        {
          title: "Case",
          handle: "case",
          vendor: "Acme",
          product_type: "Case",
          status: "active",
          published_at: "2026-01-01T00:00:00Z",
          tags: "phone",
          variants: [{ sku: "C1", price: "10", inventory_quantity: 9 }],
        },
        { ...local, inventory: 4 },
      ),
    ).toBe(false);
  });

  it("does not treat published related metafields as catalog changes", () => {
    const before = {
      ...local,
      metafields: [
        {
          namespace: "custom",
          key: "related_products",
          value: "[]",
          type: "list.product_reference",
        },
      ],
    };
    const after = {
      ...local,
      metafields: [
        {
          namespace: "custom",
          key: "related_products",
          value: '["gid://shopify/Product/2"]',
          type: "list.product_reference",
        },
      ],
    };
    expect(merchandisingHash(before)).toBe(merchandisingHash(after));
  });

  it("does not extract related_products lists as attributes", () => {
    const attributes = extractAttributes({
      ...local,
      metafields: [
        {
          namespace: "custom",
          key: "related_products",
          value: '["gid://shopify/Product/2"]',
          type: "list.product_reference",
        },
      ],
    });
    expect(attributeValue(attributes, "related_products")).toBeNull();
  });
});
