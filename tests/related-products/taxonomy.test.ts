import { describe, expect, it } from "vitest";
import {
  taxonomyDistance,
  taxonomySegments,
  taxonomySignal,
} from "../../app/features/related-products/intelligence/taxonomy";

const MOBILE_PHONES =
  "Electronics > Communications > Telephony > Mobile Phones";
const MOBILE_PHONE_CASES =
  "Electronics > Communications > Telephony > Mobile Phone Accessories > Mobile Phone Cases";
const MOBILE_PHONE_CHARGERS =
  "Electronics > Communications > Telephony > Mobile Phone Accessories > Mobile Phone Chargers";
const WATCHES = "Apparel & Accessories > Jewelry > Watches";
const WATCH_BANDS =
  "Apparel & Accessories > Clothing Accessories > Watch Accessories > Watch Bands";

describe("taxonomySegments", () => {
  it("splits a Shopify fullName path", () => {
    expect(taxonomySegments(MOBILE_PHONE_CASES)).toEqual([
      "Electronics",
      "Communications",
      "Telephony",
      "Mobile Phone Accessories",
      "Mobile Phone Cases",
    ]);
  });

  it("returns an empty list for blank or malformed input", () => {
    expect(taxonomySegments("")).toEqual([]);
    expect(taxonomySegments("   ")).toEqual([]);
    expect(taxonomySegments(" > > ")).toEqual([]);
  });
});

describe("taxonomySignal", () => {
  it.each([
    {
      name: "mobile phone cases",
      category: MOBILE_PHONE_CASES,
      role: "accessory",
      deviceFamily: "Mobile Phone",
    },
    {
      name: "mobile phone chargers",
      category: MOBILE_PHONE_CHARGERS,
      role: "accessory",
      deviceFamily: "Mobile Phone",
    },
    {
      name: "mobile phones",
      category: MOBILE_PHONES,
      role: null,
      deviceFamily: null,
    },
    {
      name: "watches (department Accessories is not a product role)",
      category: WATCHES,
      role: null,
      deviceFamily: null,
    },
    {
      name: "watch bands",
      category: WATCH_BANDS,
      role: "accessory",
      deviceFamily: "Watch",
    },
    {
      name: "empty string",
      category: "",
      role: null,
      deviceFamily: null,
    },
    {
      name: "single-segment core",
      category: "Electronics",
      role: null,
      deviceFamily: null,
    },
    {
      name: "single-segment accessory",
      category: "Cases",
      role: "accessory",
      deviceFamily: null,
    },
    {
      name: "multipack segment",
      category: "Electronics > Mobile Phone Accessories > Multipack",
      role: "pack",
      deviceFamily: "Mobile Phone",
    },
  ] as const)("$name", ({ category, role, deviceFamily }) => {
    expect(taxonomySignal(category)).toEqual({ role, deviceFamily });
  });
});

describe("taxonomyDistance", () => {
  it("is 1 for identical paths", () => {
    expect(taxonomyDistance(MOBILE_PHONE_CASES, MOBILE_PHONE_CASES)).toBe(1);
  });

  it("is 0 when there is no shared root or either path is empty", () => {
    expect(taxonomyDistance(MOBILE_PHONES, "Apparel & Accessories > Jewelry > Watches")).toBe(0);
    expect(taxonomyDistance("", MOBILE_PHONES)).toBe(0);
    expect(taxonomyDistance(MOBILE_PHONES, "")).toBe(0);
  });

  it("counts shared leading segments against the longer path", () => {
    expect(taxonomyDistance(MOBILE_PHONES, MOBILE_PHONE_CASES)).toBe(3 / 5);
    expect(taxonomyDistance(MOBILE_PHONE_CASES, MOBILE_PHONE_CHARGERS)).toBe(4 / 5);
    expect(taxonomyDistance(WATCHES, WATCH_BANDS)).toBe(1 / 4);
  });
});
