import { describe, expect, it } from "vitest";
import { formatInteger, formatMoneyAmount, formatUtcStamp } from "../app/format";

describe("deterministic formatting", () => {
  it("formats stamps in Kuwait time by default", () => {
    expect(formatUtcStamp("2026-08-16T11:04:00.000Z")).toBe(
      "Aug 16, 2026, 14:04 GMT+3",
    );
    expect(formatUtcStamp("2026-08-16T11:04:00.000Z", "—", "UTC")).toBe(
      "Aug 16, 2026, 11:04 UTC",
    );
    expect(formatUtcStamp(null)).toBe("—");
    expect(formatUtcStamp("nope", "Never")).toBe("Never");
  });

  it("formats integers and money without Intl", () => {
    expect(formatInteger(1234567)).toBe("1,234,567");
    expect(formatMoneyAmount(19900)).toBe("$199");
    expect(formatMoneyAmount(5000, "EUR")).toBe("€50");
  });
});
