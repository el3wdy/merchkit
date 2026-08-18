import { describe, expect, it } from "vitest";
import { classifyRelationship } from "../../app/features/related-products/engine/classify";
import { makeProduct } from "../engine/fixtures";

describe("classifyRelationship", () => {
  it("treats an Arabic-titled case as an accessory of a phone using taxonomy only", () => {
    const phone = makeProduct("iphone-17", "iPhone 17", {
      productType: "Smartphone",
      category: "Electronics > Communications > Telephony > Mobile Phones",
    });
    const arabicCase = makeProduct("hafitha", "حافظة آيفون", {
      productType: "حافظة",
      handle: "hafitha-iphone",
      category:
        "Electronics > Communications > Telephony > Mobile Phone Accessories > Mobile Phone Cases",
    });

    expect(arabicCase.attributes.find((item) => item.attribute === "role")?.source).toBe(
      "taxonomy",
    );
    expect(classifyRelationship(phone, arabicCase)).toBe("accessory");
  });
});
