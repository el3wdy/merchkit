import { describe, expect, it } from "vitest";
import { formatUnknownError, formatUnknownErrorSync } from "../../app/platform/errors";

describe("formatUnknownError", () => {
  it("does not stringify a Shopify Response as [object Response]", async () => {
    const error = new Response(
      JSON.stringify({ errors: [{ message: "Throttled" }] }),
      { status: 429, statusText: "Too Many Requests" },
    );
    const message = await formatUnknownError(error);
    expect(message).not.toBe("[object Response]");
    expect(message).toContain("429");
    expect(message).toContain("Throttled");
  });

  it("keeps a normal Error message", async () => {
    expect(await formatUnknownError(new Error("Product limit reached"))).toBe(
      "Product limit reached",
    );
  });

  it("shows HTTP status even when the body cannot be read synchronously", () => {
    const error = new Response("nope", { status: 401, statusText: "Unauthorized" });
    const message = formatUnknownErrorSync(error);
    expect(message).not.toBe("[object Response]");
    expect(message).toContain("401");
  });
});
