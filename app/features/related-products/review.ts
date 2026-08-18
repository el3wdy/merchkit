import { adminGraphql } from "../../platform/graphql";
import type { AdminClient } from "../../platform/types";

export type RelatedProductRef = {
  id: string;
  title: string;
  handle: string;
  status: string;
};

export type RelatedProductRow = {
  id: string;
  title: string;
  handle: string;
  status: string;
  locked: boolean;
  updatedAt: string | null;
  related: RelatedProductRef[];
  relatedCount: number;
};

export type RelatedProductPage = {
  items: RelatedProductRow[];
  hasNextPage: boolean;
  endCursor: string | null;
  query: string;
  error: string | null;
};

type ProductsQuery = {
  products: {
    pageInfo: { hasNextPage: boolean; endCursor?: string | null };
    nodes: {
      id: string;
      title: string;
      handle: string;
      status: string;
      related?: {
        updatedAt?: string | null;
        value?: string | null;
        references?: {
          nodes: Array<{
            id?: string;
            title?: string;
            handle?: string;
            status?: string;
          } | null>;
        } | null;
      } | null;
      relatedLocked?: { jsonValue?: unknown } | null;
    }[];
  };
};

const PRODUCTS_REVIEW = `#graphql
  query MerchkitRelatedProductReview($cursor: String, $query: String) {
    products(first: 20, after: $cursor, query: $query, sortKey: TITLE) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        id
        title
        handle
        status
        related: metafield(namespace: "custom", key: "related_products") {
          updatedAt
          value
          references(first: 12) {
            nodes {
              ... on Product {
                id
                title
                handle
                status
              }
            }
          }
        }
        relatedLocked: metafield(namespace: "custom", key: "related_products_locked") {
          jsonValue
        }
      }
    }
  }
`;

type NodesQuery = {
  nodes: Array<{
    id?: string;
    title?: string;
    handle?: string;
    status?: string;
  } | null>;
};

const NODES_QUERY = `#graphql
  query MerchkitRelatedProductNodes($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Product {
        id
        title
        handle
        status
      }
    }
  }
`;

export async function loadRelatedProductPage(
  admin: AdminClient,
  options: { query?: string; after?: string | null },
): Promise<RelatedProductPage> {
  const search = options.query?.trim() ?? "";
  try {
    const data = await adminGraphql<ProductsQuery>(admin, PRODUCTS_REVIEW, {
      cursor: options.after || null,
      query: search || null,
    });

    const items = await Promise.all(
      data.products.nodes.map((node) => hydrateRow(admin, node)),
    );

    return {
      items,
      hasNextPage: data.products.pageInfo.hasNextPage,
      endCursor: data.products.pageInfo.endCursor ?? null,
      query: search,
      error: null,
    };
  } catch (error) {
    return {
      items: [],
      hasNextPage: false,
      endCursor: null,
      query: search,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function hydrateRow(
  admin: AdminClient,
  node: ProductsQuery["products"]["nodes"][number],
): Promise<RelatedProductRow> {
  const fromRefs = (node.related?.references?.nodes ?? [])
    .filter((item): item is NonNullable<typeof item> => Boolean(item?.id && item.title))
    .map((item) => ({
      id: item.id!,
      title: item.title!,
      handle: item.handle ?? "",
      status: item.status ?? "ACTIVE",
    }));

  const related =
    fromRefs.length > 0
      ? fromRefs
      : await loadRelatedByValue(admin, node.related?.value);

  return {
    id: node.id,
    title: node.title,
    handle: node.handle,
    status: node.status,
    locked: Boolean(node.relatedLocked?.jsonValue),
    updatedAt: node.related?.updatedAt ?? null,
    related,
    relatedCount: related.length,
  };
}

async function loadRelatedByValue(
  admin: AdminClient,
  value: string | null | undefined,
): Promise<RelatedProductRef[]> {
  if (!value) return [];
  let ids: string[] = [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (Array.isArray(parsed)) {
      ids = parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    return [];
  }
  if (!ids.length) return [];

  const data = await adminGraphql<NodesQuery>(admin, NODES_QUERY, {
    ids: ids.slice(0, 12),
  });

  return data.nodes
    .filter((item): item is NonNullable<typeof item> => Boolean(item?.id && item.title))
    .map((item) => ({
      id: item.id!,
      title: item.title!,
      handle: item.handle ?? "",
      status: item.status ?? "ACTIVE",
    }));
}

export function productAdminHref(id: string): string {
  const numericId = id.split("/").pop() ?? id;
  return `shopify://admin/products/${numericId}`;
}
