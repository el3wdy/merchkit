import { describe, expect, it } from "vitest";
import {
  extractAttributes,
  attributeValue,
  attributeValues,
  dedupeAttributes,
} from "../../app/features/related-products/intelligence/extract";
import { tokenize } from "../../app/features/related-products/intelligence/normalize";
import { emptySnapshot } from "../../app/features/related-products/snapshot";
import type { ExtractedAttribute } from "../../app/features/related-products/intelligence/types";

describe("extractAttributes", () => {
  it("extracts iPhone 17 USB-C from title", () => {
    const attributes = extractAttributes({
      ...emptySnapshot(),
      title: "iPhone 17",
    });
    expect(attributeValue(attributes, "model")).toBe("iphone 17");
    expect(attributeValue(attributes, "connector")).toBe("usb-c");
    expect(attributeValue(attributes, "device_family")).toBe("iphone");
    expect(attributeValue(attributes, "generation")).toBe("17");
  });

  it("extracts Lightning from older iPhones and cables", () => {
    const phone = extractAttributes({ ...emptySnapshot(), title: "iPhone 14" });
    expect(attributeValue(phone, "connector")).toBe("lightning");
    const cable = extractAttributes({ ...emptySnapshot(), title: "Lightning Cable" });
    expect(attributeValue(cable, "connector")).toBe("lightning");
    expect(attributeValue(cable, "role")).toBe("accessory");
  });

  it("extracts USB-C from cables", () => {
    const attributes = extractAttributes({ ...emptySnapshot(), title: "USB-C Cable" });
    expect(attributeValue(attributes, "connector")).toBe("usb-c");
    expect(attributeValue(attributes, "role")).toBe("accessory");
  });

  it("extracts pack_size", () => {
    const attributes = extractAttributes({
      ...emptySnapshot(),
      title: "Water Bottle 6-pack",
    });
    expect(attributeValue(attributes, "pack_size")).toBe("6");
    expect(attributeValue(attributes, "role")).toBe("pack");
  });

  it("tokenizes Arabic titles", () => {
    expect(tokenize("حافظة آيفون")).toEqual(["حافظة", "آيفون"]);
  });

  it("reads compatible models from metafields", () => {
    const attributes = extractAttributes({
      ...emptySnapshot(),
      title: "Case",
      metafields: [
        {
          namespace: "custom",
          key: "compatible_models",
          value: "iPhone 17, iPhone 17 Pro",
          type: "single_line_text_field",
        },
      ],
    });
    expect(attributeValues(attributes, "compatible_models")).toContain("iphone 17");
  });

  it("classifies an Arabic-titled case from Shopify taxonomy, not title keywords", () => {
    const attributes = extractAttributes({
      ...emptySnapshot(),
      title: "حافظة آيفون",
      handle: "hafitha-iphone",
      category:
        "Electronics > Communications > Telephony > Mobile Phone Accessories > Mobile Phone Cases",
    });
    const role = attributes.find((item) => item.attribute === "role");
    expect(role?.normalizedValue).toBe("accessory");
    expect(role?.source).toBe("taxonomy");
    expect(attributeValue(attributes, "device_family")).toBe("mobile phone");
  });

  it("keeps the highest-confidence attribute when deduping", () => {
    const attributes: ExtractedAttribute[] = [
      {
        attribute: "role",
        normalizedValue: "core",
        originalValue: "core",
        source: "inferred",
        confidence: 0.6,
      },
      {
        attribute: "role",
        normalizedValue: "accessory",
        originalValue: "accessory",
        source: "taxonomy",
        confidence: 0.85,
      },
      {
        attribute: "compatible_models",
        normalizedValue: "iphone 17",
        originalValue: "iPhone 17",
        source: "ai",
        confidence: 0.75,
      },
      {
        attribute: "compatible_models",
        normalizedValue: "iphone 16",
        originalValue: "iPhone 16",
        source: "ai",
        confidence: 0.75,
      },
    ];
    const next = dedupeAttributes(attributes);
    expect(attributeValue(next, "role")).toBe("accessory");
    expect(next.filter((item) => item.attribute === "compatible_models")).toHaveLength(2);
  });
});
