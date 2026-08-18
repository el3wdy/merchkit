export type TaxonomySignal = {
  role: "core" | "accessory" | "pack" | null;
  deviceFamily: string | null;
};

const ACCESSORY_WORDS = [
  "accessories",
  "cases",
  "covers",
  "straps",
  "bands",
  "chargers",
  "cables",
  "mounts",
  "stands",
  "protectors",
  "adapters",
  "lenses",
  "ink",
  "toner",
  "cartridges",
] as const;

const ACCESSORY_WORD_SET = new Set<string>(ACCESSORY_WORDS);

export function taxonomySegments(categoryFullName: string): string[] {
  if (!categoryFullName) return [];
  return categoryFullName
    .split(">")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function taxonomySignal(categoryFullName: string): TaxonomySignal {
  const segments = taxonomySegments(categoryFullName);
  if (!segments.length) return { role: null, deviceFamily: null };

  const pack = segments.some(isPackSegment);
  const accessoryIndex = segments.findIndex(isAccessorySegment);
  const accessoriesNamedIndex = lastIndex(segments, isNamedAccessoriesSegment);

  let role: TaxonomySignal["role"] = null;
  if (pack) role = "pack";
  else if (accessoryIndex >= 0) role = "accessory";

  const deviceFamily = deviceFamilyFrom(segments, accessoriesNamedIndex, accessoryIndex);
  return { role, deviceFamily };
}

export function taxonomyDistance(a: string, b: string): number {
  const left = taxonomySegments(a);
  const right = taxonomySegments(b);
  if (!left.length || !right.length) return 0;
  const limit = Math.min(left.length, right.length);
  let shared = 0;
  for (let i = 0; i < limit; i += 1) {
    if (left[i].toLowerCase() !== right[i].toLowerCase()) break;
    shared += 1;
  }
  if (!shared) return 0;
  return shared / Math.max(left.length, right.length);
}

function isPackSegment(segment: string): boolean {
  return /\bmultipack\b/i.test(segment) || /\b\d+\s*-?\s*pack\b/i.test(segment);
}

function lastWord(segment: string): string {
  const parts = segment.split(/[\s&]+/).filter(Boolean);
  return (parts[parts.length - 1] ?? "").toLowerCase();
}

function isNamedAccessoriesSegment(segment: string): boolean {
  if (!/accessories$/i.test(segment.trim())) return false;
  if (segment.includes("&")) return false;
  return true;
}

function isAccessorySegment(segment: string): boolean {
  if (isNamedAccessoriesSegment(segment)) return true;
  const word = lastWord(segment);
  if (!ACCESSORY_WORD_SET.has(word)) return false;
  if (word === "accessories" && segment.includes("&")) return false;
  return true;
}

function lastIndex(items: string[], match: (item: string) => boolean): number {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (match(items[i])) return i;
  }
  return -1;
}

function deviceFamilyFrom(
  segments: string[],
  accessoriesNamedIndex: number,
  accessoryIndex: number,
): string | null {
  // Shopify's taxonomy has a generic top-level "Electronics Accessories"
  // catch-all (used for cables/chargers not tied to one device type)
  // alongside specific ones like "Mobile Phone Accessories". Stripping
  // "Accessories" from the generic one just reproduces the root department
  // name — not a real family, just the whole department repeated — so
  // reject anything that collapses back to segments[0].
  const root = segments[0]?.toLowerCase();
  const specific = (value: string | null): string | null =>
    value && value.toLowerCase() !== root ? value : null;

  if (accessoriesNamedIndex >= 0) {
    const stripped = segments[accessoriesNamedIndex]
      .replace(/\s*accessories$/i, "")
      .trim();
    if (stripped) return specific(stripped);
    return specific(segments[accessoriesNamedIndex - 1] ?? null);
  }
  if (accessoryIndex > 0) return specific(segments[accessoryIndex - 1] ?? null);
  return null;
}
