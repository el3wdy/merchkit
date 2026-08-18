import { describe, expect, it } from "vitest";
import { storeHref, storeHrefForShop } from "../app/control/store-urls";

describe("store control URLs", () => {
  it("builds store detail paths from internal id", () => {
    expect(storeHref("cabc123")).toBe("/control/stores/cabc123");
    expect(storeHref("cabc123", "catalog")).toBe(
      "/control/stores/cabc123?tab=catalog",
    );
    expect(storeHref("cabc123", "catalog", { product: "gid://shopify/Product/1" })).toBe(
      "/control/stores/cabc123?tab=catalog&product=gid%3A%2F%2Fshopify%2FProduct%2F1",
    );
  });

  it("falls back to the stores list when the shop has no id", () => {
    expect(storeHrefForShop({}, "gulfstorekw.myshopify.com")).toBe(
      "/control/stores",
    );
    expect(
      storeHrefForShop(
        { "gulfstorekw.myshopify.com": "cabc123" },
        "gulfstorekw.myshopify.com",
        "activity",
      ),
    ).toBe("/control/stores/cabc123?tab=activity");
  });
});
