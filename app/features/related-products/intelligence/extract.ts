import type { ExtractedAttribute, ProductSnapshot } from "./types";
import { normalizeAttributeName, normalizeModel, normalizeValue, tokenize } from "./normalize";
import { isPublishedRelationshipMetafield } from "../definitions";
import { taxonomySignal } from "./taxonomy";

const ACCESSORY_HINTS = [
  "case",
  "cover",
  "charger",
  "cable",
  "protector",
  "stand",
  "mount",
  "ink",
  "toner",
  "cartridge",
  "strap",
  "lens",
  "adapter",
  "screen",
];

export function extractAttributes(snapshot: ProductSnapshot): ExtractedAttribute[] {
  const found: ExtractedAttribute[] = [];
  const push = (
    attribute: string,
    original: string,
    source: string,
    confidence: number,
  ) => {
    const normalizedAttribute = normalizeAttributeName(attribute);
    const normalizedValue = normalizeValue(normalizedAttribute, original);
    if (!normalizedValue) return;
    if (
      found.some(
        (item) =>
          item.attribute === normalizedAttribute &&
          item.normalizedValue === normalizedValue,
      )
    ) {
      return;
    }
    if (normalizedAttribute !== "compatible_models") {
      const existingIndex = found.findIndex((item) => item.attribute === normalizedAttribute);
      if (existingIndex >= 0) {
        if (found[existingIndex].confidence >= confidence) return;
        found.splice(existingIndex, 1);
      }
    }
    found.push({
      attribute: normalizedAttribute,
      normalizedValue,
      originalValue: original,
      source,
      confidence,
    });
  };

  if (snapshot.vendor) push("brand", snapshot.vendor, "vendor", 0.95);
  if (snapshot.productType) push("product_type", snapshot.productType, "product_type", 0.9);
  if (snapshot.category) push("category", snapshot.category, "taxonomy", 0.9);

  for (const tag of snapshot.tags) {
    const [maybeName, maybeValue] = splitTag(tag);
    if (maybeValue) {
      push(maybeName, maybeValue, "tag", 0.8);
    }
  }

  for (const option of snapshot.options) {
    const attribute = normalizeAttributeName(option.name);
    for (const value of option.values) {
      push(attribute, value, `option:${option.name}`, 0.85);
    }
  }

  for (const variant of snapshot.variants) {
    for (const option of variant.options) {
      push(option.name, option.value, "variant", 0.8);
    }
  }

  for (const metafield of snapshot.metafields) {
    if (isPublishedRelationshipMetafield(metafield.namespace, metafield.key)) continue;
    const attribute = normalizeAttributeName(metafield.key);
    const values = splitMetafieldValues(metafield.value);
    for (const value of values) {
      push(attribute, value, `${metafield.namespace}.${metafield.key}`, 0.9);
    }
  }

  extractFromText(snapshot.title, "title", 0.75, push);
  extractFromText(snapshot.description, "description", 0.55, push);
  extractFromText(snapshot.handle.replace(/-/g, " "), "handle", 0.5, push);

  // Title-only, unlike the device families above: a generic accessory's
  // *description* routinely lists several compatible devices ("works with
  // iPhone, iPad, and Mac"), so matching device names anywhere in text
  // would pin a universal accessory to whichever device happened to be
  // mentioned. A product actually titled "... for iPad ..." is reliably
  // iPad-specific; a mention buried in marketing copy is not.
  if (/\bipad\b/i.test(snapshot.title)) {
    push("device_family", "ipad", "title", 0.7);
  }
  if (/\b(macbook|imac)\b/i.test(snapshot.title)) {
    push("device_family", "mac", "title", 0.7);
  }

  const tax = taxonomySignal(snapshot.category);
  if (!found.some((item) => item.attribute === "device_family") && tax.deviceFamily) {
    push("device_family", tax.deviceFamily, "taxonomy", 0.8);
  }

  if (tax.role) {
    push("role", tax.role, "taxonomy", 0.85);
  } else {
    push("role", inferTextRole(snapshot), "inferred", 0.6);
  }

  return found;
}

export function dedupeAttributes(attributes: ExtractedAttribute[]): ExtractedAttribute[] {
  const found: ExtractedAttribute[] = [];
  for (const item of attributes) {
    if (
      found.some(
        (existing) =>
          existing.attribute === item.attribute &&
          existing.normalizedValue === item.normalizedValue,
      )
    ) {
      continue;
    }
    if (item.attribute !== "compatible_models") {
      const existingIndex = found.findIndex((existing) => existing.attribute === item.attribute);
      if (existingIndex >= 0) {
        if (found[existingIndex].confidence >= item.confidence) continue;
        found.splice(existingIndex, 1);
      }
    }
    found.push(item);
  }
  return found;
}

export function attributeValue(
  attributes: ExtractedAttribute[],
  name: string,
): string | null {
  return attributes.find((item) => item.attribute === name)?.normalizedValue ?? null;
}

export function attributeValues(
  attributes: ExtractedAttribute[],
  name: string,
): string[] {
  return attributes
    .filter((item) => item.attribute === name)
    .map((item) => item.normalizedValue);
}

export function inferRole(snapshot: ProductSnapshot): "accessory" | "core" | "pack" {
  const taxRole = taxonomySignal(snapshot.category).role;
  if (taxRole === "accessory" || taxRole === "pack" || taxRole === "core") return taxRole;
  return inferTextRole(snapshot);
}

// Word-boundary, not substring: plain .includes(hint) matched "ink" inside
// "Pink" (a color option) and would equally match "stand" inside "standard"
// or "cover" inside "discover". \b anchors each hint to a real word.
const ACCESSORY_HINT_PATTERN = new RegExp(`\\b(${ACCESSORY_HINTS.join("|")})\\b`, "i");

function inferTextRole(snapshot: ProductSnapshot): "accessory" | "core" | "pack" {
  const haystack = `${snapshot.title} ${snapshot.productType} ${snapshot.handle}`.toLowerCase();
  if (/\b(\d+\s*[- ]?pack|pack of\s*\d+|multipack)\b/i.test(haystack)) return "pack";
  if (ACCESSORY_HINT_PATTERN.test(haystack)) return "accessory";
  return "core";
}

function extractFromText(
  text: string,
  source: string,
  confidence: number,
  push: (attribute: string, original: string, source: string, confidence: number) => void,
) {
  if (!text) return;
  const lower = text.toLowerCase();

  if (/\busb[-\s]?c\b/i.test(text) || /\btype[-\s]?c\b/i.test(text)) {
    push("connector", "usb-c", source, confidence);
  }
  if (/\blightning\b/i.test(text)) {
    push("connector", "lightning", source, confidence);
  }

  const iphone = lower.match(/iphone\s*(\d{1,2})\s*(pro\s*max|pro|plus|mini)?/i);
  if (iphone) {
    const model = normalizeModel(`iphone ${iphone[1]} ${iphone[2] ?? ""}`);
    push("model", model, source, confidence);
    push("generation", iphone[1], source, confidence);
    push("device_family", "iphone", source, confidence);
    const generation = Number(iphone[1]);
    if (generation >= 15) push("connector", "usb-c", source, confidence - 0.05);
    if (generation > 0 && generation <= 14) {
      push("connector", "lightning", source, confidence - 0.05);
    }
  }

  if (/\bprinter\b/i.test(text) || /\blaserjet\b/i.test(text)) {
    push("device_family", "printer", source, confidence - 0.1);
  }
  if (/\b(camera|dslr|mirrorless)\b/i.test(text)) {
    push("device_family", "camera", source, confidence - 0.1);
  }
  if (/\b(bottle|flask|tumbler)\b/i.test(text)) {
    push("device_family", "bottle", source, confidence - 0.1);
  }

  const pack = lower.match(/\b(?:pack of\s*)?(\d+)\s*[- ]?pack\b/) || lower.match(/\b(\d+)\s*pk\b/);
  if (pack) push("pack_size", pack[1], source, confidence);

  const compatible = text.match(
    /(?:compatible with|fits|for|works with)\s*:?\s*([^.|,\n]+)/i,
  );
  if (compatible) {
    for (const part of compatible[1].split(/[+/&,]| and /i)) {
      const model = part.trim();
      if (model.length > 2) push("compatible_models", model, source, confidence - 0.1);
    }
  }

  for (const token of tokenize(text)) {
    if (token.startsWith("iphone") && token.length > 6) {
      push("compatible_models", token, source, confidence - 0.15);
    }
  }
}

function splitTag(tag: string): [string, string | null] {
  const colon = tag.split(":");
  if (colon.length === 2) return [colon[0], colon[1]];
  const dash = tag.split("-");
  if (dash.length === 2 && /model|compat|device|connector/i.test(dash[0])) {
    return [dash[0], dash[1]];
  }
  return [tag, null];
}

function splitMetafieldValues(value: string): string[] {
  const trimmed = value.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) return parsed.map((item) => String(item));
    } catch {
      return [trimmed];
    }
  }
  return trimmed.split(/[\n,]+/).map((item) => item.trim()).filter(Boolean);
}
