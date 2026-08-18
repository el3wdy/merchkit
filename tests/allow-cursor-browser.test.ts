import { describe, expect, it } from "vitest";
import "../app/allow-cursor-browser";
import { isbot } from "isbot";

describe("allow Cursor Simple Browser through isbot", () => {
  it("does not treat Cursor desktop as a bot", () => {
    expect(
      isbot(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Cursor/3.16.17 Chrome/144.0.7559.236 Electron/40.10.3 Safari/537.36",
      ),
    ).toBe(false);
  });

  it("still treats curl as a bot", () => {
    expect(isbot("curl/8.7.1")).toBe(true);
  });
});
