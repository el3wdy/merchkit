import type { ProductSnapshot } from "./intelligence/types";
import { emptySnapshot } from "./snapshot";

export const PRODUCT_SELECTION = `
        id
        title
        description
        status
        vendor
        productType
        tags
        handle
        updatedAt
        publishedAt
        totalInventory
        tracksInventory
        category {
          name
          fullName
        }
        options {
          name
          values
        }
        priceRangeV2 {
          minVariantPrice {
            amount
          }
        }
        collections(first: 50) {
          nodes {
            id
            handle
            title
          }
        }
        variants(first: 30) {
          nodes {
            sku
            barcode
            price
            selectedOptions {
              name
              value
            }
          }
        }
        metafields(first: 30) {
          nodes {
            namespace
            key
            value
            type
          }
        }
        primaryCollection: metafield(namespace: "custom", key: "primary_collection") {
          value
        }
        relatedLocked: metafield(namespace: "custom", key: "related_products_locked") {
          jsonValue
        }
        featuredImage {
          url
          altText
        }
`;

export const PRODUCT_SELECTION_BULK = `
        id
        title
        description
        status
        vendor
        productType
        tags
        handle
        updatedAt
        publishedAt
        totalInventory
        tracksInventory
        options {
          name
          values
        }
        priceRangeV2 {
          minVariantPrice {
            amount
          }
        }
        collections {
          edges {
            node {
              id
              handle
              title
              relatedLocked: metafield(namespace: "custom", key: "related_collections_locked") {
                jsonValue
              }
            }
          }
        }
        variants {
          edges {
            node {
              sku
              barcode
              price
              selectedOptions {
                name
                value
              }
            }
          }
        }
        metafields {
          edges {
            node {
              namespace
              key
              value
              type
            }
          }
        }
        primaryCollection: metafield(namespace: "custom", key: "primary_collection") {
          value
        }
        relatedLocked: metafield(namespace: "custom", key: "related_products_locked") {
          jsonValue
        }
        featuredImage {
          url
          altText
        }
`;

export type RichProductNode = {
  id: string;
  title?: string | null;
  description?: string | null;
  status: string;
  vendor?: string | null;
  productType?: string | null;
  tags?: string[];
  handle: string;
  updatedAt?: string | null;
  publishedAt?: string | null;
  totalInventory?: number | null;
  tracksInventory?: boolean | null;
  category?: { name?: string | null; fullName?: string | null } | null;
  options?: { name: string; values?: string[] }[] | null;
  priceRangeV2?: { minVariantPrice?: { amount?: string } | null } | null;
  collections?: {
    nodes?: { id: string; handle: string; title: string; relatedLocked?: { jsonValue?: unknown } | null }[];
    edges?: { node: { id: string; handle: string; title: string; relatedLocked?: { jsonValue?: unknown } | null } }[];
  };
  variants?: {
    nodes?: VariantNode[];
    edges?: { node: VariantNode }[];
  };
  metafields?: {
    nodes?: MetaNode[];
    edges?: { node: MetaNode }[];
  };
  primaryCollection?: { value?: string | null } | null;
  relatedLocked?: { jsonValue?: unknown } | null;
  featuredImage?: { url?: string | null; altText?: string | null } | null;
};

type VariantNode = {
  sku?: string | null;
  barcode?: string | null;
  price?: string | null;
  selectedOptions?: { name: string; value: string }[];
};

type MetaNode = {
  namespace: string;
  key: string;
  value?: string | null;
  type?: string | null;
};

export function snapshotFromNode(node: RichProductNode): ProductSnapshot {
  const collections =
    node.collections?.nodes ??
    node.collections?.edges?.map((edge) => edge.node) ??
    [];
  const variants =
    node.variants?.nodes ?? node.variants?.edges?.map((edge) => edge.node) ?? [];
  const metafields =
    node.metafields?.nodes ?? node.metafields?.edges?.map((edge) => edge.node) ?? [];

  return {
    ...emptySnapshot(),
    title: node.title ?? "",
    description: node.description ?? "",
    category: node.category?.fullName || node.category?.name || "",
    productType: node.productType ?? "",
    vendor: node.vendor ?? "",
    tags: node.tags ?? [],
    collections: collections.map((collection) => ({
      id: collection.id,
      handle: collection.handle,
      title: collection.title,
    })),
    options: (node.options ?? []).map((option) => ({
      name: option.name,
      values: option.values ?? [],
    })),
    variants: variants.map((variant) => ({
      sku: variant.sku ?? "",
      barcode: variant.barcode ?? "",
      price: Number(variant.price ?? 0),
      options: variant.selectedOptions ?? [],
    })),
    metafields: metafields.map((metafield) => ({
      namespace: metafield.namespace,
      key: metafield.key,
      value: metafield.value ?? "",
      type: metafield.type ?? "single_line_text_field",
    })),
    status: node.status,
    published: Boolean(node.publishedAt) || node.status === "ACTIVE",
    price: Number(node.priceRangeV2?.minVariantPrice?.amount ?? 0),
    inventory: node.totalInventory ?? null,
    tracksInventory: node.tracksInventory !== false,
    handle: node.handle,
    locked: Boolean(node.relatedLocked?.jsonValue),
    primaryCollectionId: node.primaryCollection?.value ?? null,
    imageUrl: node.featuredImage?.url ?? undefined,
  };
}

export function shopifyUpdatedAt(node: RichProductNode): Date | null {
  if (!node.updatedAt) return null;
  const date = new Date(node.updatedAt);
  return Number.isNaN(date.getTime()) ? null : date;
}
