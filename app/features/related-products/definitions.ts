import type { MetafieldDefinitionInput } from "../../platform/types";

export const RELATED_NAMESPACE = "custom";
export const MERCHKIT_NAMESPACE = "merchkit";

export const MERCHKIT_KEYS = [
  "similar",
  "accessories",
  "compatible",
  "cross_sell",
  "alternatives",
  "upgrades",
] as const;

const PUBLISHED_CUSTOM_KEYS = new Set([
  "related_products",
  "related_collections",
  "related_products_locked",
  "related_collections_locked",
]);

export function isPublishedRelationshipMetafield(
  namespace: string,
  key: string,
): boolean {
  if (namespace === MERCHKIT_NAMESPACE) return true;
  return namespace === RELATED_NAMESPACE && PUBLISHED_CUSTOM_KEYS.has(key);
}

export const relatedMetafieldDefinitions: MetafieldDefinitionInput[] = [
  {
    name: "Related products",
    namespace: RELATED_NAMESPACE,
    key: "related_products",
    type: "list.product_reference",
    ownerType: "PRODUCT",
    description: "Published rollup of Merchkit relationships",
  },
  {
    name: "Related collections",
    namespace: RELATED_NAMESPACE,
    key: "related_collections",
    type: "list.collection_reference",
    ownerType: "COLLECTION",
    description: "Automatically generated related collections",
  },
  {
    name: "Primary collection",
    namespace: RELATED_NAMESPACE,
    key: "primary_collection",
    type: "collection_reference",
    ownerType: "PRODUCT",
    description: "Optional override for the primary collection used in related scoring",
  },
  {
    name: "Lock related products",
    namespace: RELATED_NAMESPACE,
    key: "related_products_locked",
    type: "boolean",
    ownerType: "PRODUCT",
    description: "When true, Merchkit will not overwrite related products",
  },
  {
    name: "Lock related collections",
    namespace: RELATED_NAMESPACE,
    key: "related_collections_locked",
    type: "boolean",
    ownerType: "COLLECTION",
    description: "When true, Merchkit will not overwrite related collections",
  },
  ...MERCHKIT_KEYS.map((key) => ({
    name: `Merchkit ${key.replace("_", " ")}`,
    namespace: MERCHKIT_NAMESPACE,
    key,
    type: "list.product_reference" as const,
    ownerType: "PRODUCT" as const,
    description: `Merchkit-managed ${key} relationships`,
  })),
];
