import { beforeEach, describe, expect, it, vi } from "vitest";

const graphql = vi.fn();
const loadAdmin = vi.fn();

vi.mock("../../app/shopify.server", () => ({
  unauthenticated: {
    admin: (...args: unknown[]) => loadAdmin(...args),
  },
}));

describe("durableAdmin", () => {
  beforeEach(() => {
    graphql.mockReset();
    loadAdmin.mockReset();
    graphql.mockResolvedValue(new Response("{}"));
    loadAdmin.mockResolvedValue({ admin: { graphql } });
  });

  it("reloads the offline session before every GraphQL call", async () => {
    const { durableAdmin } = await import("../../app/control/shop-admin");
    const admin = durableAdmin("gulfstorekw.myshopify.com");

    await admin.graphql("{ shop { name } }");
    await admin.graphql("{ shop { name } }", { variables: { first: 1 } });

    expect(loadAdmin).toHaveBeenCalledTimes(2);
    expect(loadAdmin).toHaveBeenNthCalledWith(1, "gulfstorekw.myshopify.com");
    expect(loadAdmin).toHaveBeenNthCalledWith(2, "gulfstorekw.myshopify.com");
    expect(graphql).toHaveBeenCalledTimes(2);
  });
});
