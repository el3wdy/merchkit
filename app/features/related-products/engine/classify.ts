import type { EngineProduct, RelationshipType } from "../intelligence/types";
import { attributeValue, inferRole } from "../intelligence/extract";

export function classifyRelationship(
  source: EngineProduct,
  target: EngineProduct,
): RelationshipType {
  const sourceRole = attributeValue(source.attributes, "role") ?? inferRole(source.snapshot);
  const targetRole = attributeValue(target.attributes, "role") ?? inferRole(target.snapshot);
  const sourceFamily = attributeValue(source.attributes, "device_family");
  const targetFamily = attributeValue(target.attributes, "device_family");
  const sourceGen = Number(attributeValue(source.attributes, "generation") ?? 0);
  const targetGen = Number(attributeValue(target.attributes, "generation") ?? 0);
  const sourceType = source.snapshot.productType.toLowerCase();
  const targetType = target.snapshot.productType.toLowerCase();
  const targetPack = attributeValue(target.attributes, "pack_size");

  if (targetRole === "pack" || Boolean(targetPack && Number(targetPack) > 1)) {
    if (sameFamilyOrType(source, target)) return "multipack";
    return "bundle";
  }

  if (sourceRole === "core" && targetRole === "accessory") {
    if (relatedEnough(sourceFamily, targetFamily, source, target)) return "accessory";
  } else if (sourceRole === "accessory" && targetRole === "core") {
    if (relatedEnough(sourceFamily, targetFamily, source, target)) return "compatible";
  }

  if (
    sourceFamily &&
    sourceFamily === targetFamily &&
    sourceGen > 0 &&
    targetGen > sourceGen
  ) {
    return "upgrade";
  }

  if (sourceType && sourceType === targetType && sourceRole === targetRole) {
    if (source.snapshot.vendor && source.snapshot.vendor !== target.snapshot.vendor) {
      return "alternative";
    }
    return "similar";
  }

  if (sharesCollection(source, target) && sourceRole === targetRole) {
    return "similar";
  }

  if (sourceRole === "core" && targetRole === "core") return "alternative";
  return "similar";
}

/**
 * An accessory-role product is only "accessory"/"compatible" with a specific
 * core product when something actually ties them together — otherwise every
 * accessory in the catalog would match every core product it merely shares a
 * marketing collection with (this was the real bug: a phone case coming back
 * "compatible" with an Apple Pencil and a printer ink cartridge — neither has
 * any signal linking it to a phone).
 *
 * Checked in order of confidence:
 * 1. Both sides already carry the same device_family string.
 * 2. One side's family word (e.g. "mobile phone", from taxonomy) appears in
 *    the other side's own title/productType/category text. Checked as
 *    substring containment rather than shared taxonomy-path depth, because a
 *    device and its accessories often live in taxonomy branches that only
 *    share a shallow prefix (e.g. Watches sits under "Jewelry", Watch Bands
 *    under "Clothing Accessories" — different sub-trees despite being real
 *    accessories of each other).
 * 3. Both sides declare a connector (e.g. "lightning", "usb-c"). Whether the
 *    connectors actually match is `compatibility.ts`'s job downstream — this
 *    only decides the pair is worth that check at all, e.g. a Lightning
 *    cable and a USB-C iPhone should reach the connector-conflict check and
 *    come back explicitly rejected, not silently look "unrelated".
 */
function relatedEnough(
  sourceFamily: string | null,
  targetFamily: string | null,
  source: EngineProduct,
  target: EngineProduct,
): boolean {
  if (sourceFamily && targetFamily && sourceFamily === targetFamily) return true;
  if (familyMentionedIn(sourceFamily, target) || familyMentionedIn(targetFamily, source)) {
    return true;
  }
  if (sourceFamily && targetFamily) {
    // Both sides committed to a specific, different family (e.g. "iphone" vs
    // "ipad") — a coincidentally shared connector standard is not evidence
    // they're related, it's evidence most modern electronics use USB-C.
    // Only fall through to the connector check below when at least one side
    // never determined a family at all (genuine ambiguity, not a confirmed
    // mismatch) — e.g. a generic "Lightning Cable" with no family signal.
    return false;
  }
  return Boolean(
    attributeValue(source.attributes, "connector") &&
      attributeValue(target.attributes, "connector"),
  );
}

function familyMentionedIn(family: string | null, product: EngineProduct): boolean {
  if (!family) return false;
  const needle = family.toLowerCase().trim();
  if (!needle) return false;
  const haystack =
    `${product.snapshot.title} ${product.snapshot.productType} ${product.snapshot.category}`.toLowerCase();
  return haystack.includes(needle);
}

function sameFamilyOrType(source: EngineProduct, target: EngineProduct): boolean {
  const sourceFamily = attributeValue(source.attributes, "device_family");
  const targetFamily = attributeValue(target.attributes, "device_family");
  if (sourceFamily && sourceFamily === targetFamily) return true;
  return Boolean(
    source.snapshot.productType &&
      source.snapshot.productType === target.snapshot.productType,
  );
}

function sharesCollection(source: EngineProduct, target: EngineProduct): boolean {
  const targetIds = new Set(target.snapshot.collections.map((item) => item.id));
  return source.snapshot.collections.some((item) => targetIds.has(item.id));
}
