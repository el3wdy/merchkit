import { adminGraphql, sleep } from "../../platform/graphql";
import type { AdminClient } from "../../platform/types";
import type { CatalogCollection, CatalogProduct } from "./score";
import {
  PRODUCT_SELECTION,
  PRODUCT_SELECTION_BULK,
  snapshotFromNode,
  shopifyUpdatedAt,
  type RichProductNode,
} from "./catalog-map";
import type { ProductSnapshot } from "./intelligence/types";
import { attributesForIngest } from "./intelligence/ai-enrich";
import {
  archiveMissingCatalogProducts,
  saveProfile,
  upsertCollectionRecord,
  upsertProductRecord,
} from "./store";
import { assertPlanAllowsProducts } from "../../control/service";
import { JobCancelledError } from "../../platform/jobs";

const PRODUCTS_PAGE = `#graphql
  query MerchkitProductsPage($cursor: String) {
    products(first: 50, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes { ${PRODUCT_SELECTION} }
    }
  }
`;

const COLLECTIONS_PAGE = `#graphql
  query MerchkitCollectionsPage($cursor: String) {
    collections(first: 50, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        handle
        title
        updatedAt
        relatedLocked: metafield(namespace: "custom", key: "related_collections_locked") {
          jsonValue
        }
      }
    }
  }
`;

const PRODUCT_ONE = `#graphql
  query MerchkitProductOne($id: ID!) {
    product(id: $id) { ${PRODUCT_SELECTION} }
  }
`;

const COLLECTION_ONE = `#graphql
  query MerchkitCollectionOne($id: ID!) {
    collection(id: $id) {
      id
      handle
      title
      updatedAt
      relatedLocked: metafield(namespace: "custom", key: "related_collections_locked") {
        jsonValue
      }
      products(first: 100) {
        nodes { id }
      }
    }
  }
`;

const BULK_RUN = `#graphql
  mutation MerchkitBulkRun($query: String!) {
    bulkOperationRunQuery(query: $query, groupObjects: true) {
      bulkOperation { id status }
      userErrors { field message }
    }
  }
`;

const BULK_CURRENT = `#graphql
  query MerchkitCurrentBulk {
    currentBulkOperation { id status errorCode url objectCount }
  }
`;

const BULK_PRODUCTS_QUERY = `{
  products {
    edges {
      node {
        ${PRODUCT_SELECTION_BULK}
      }
    }
  }
}`;

type CollectionNode = {
  id: string;
  handle: string;
  title: string;
  updatedAt?: string | null;
  relatedLocked?: { jsonValue?: unknown } | null;
};

export type Catalog = {
  products: CatalogProduct[];
  collections: Map<string, CatalogCollection>;
  snapshots: Map<string, ProductSnapshot>;
  updatedAt: Map<string, Date | null>;
};

export type CatalogProgressPhase =
  | "wait"
  | "start"
  | "export"
  | "download"
  | "parse"
  | "save_products"
  | "save_collections";

export type CatalogProgress = {
  message: string;
  done?: number;
  total?: number;
  phase?: CatalogProgressPhase;
  gid?: string;
};

export type CatalogProgressFn = (update: CatalogProgress) => Promise<void>;

export type CatalogWorkOptions = {
  onProgress?: CatalogProgressFn;
  shouldAbort?: () => Promise<void>;
  skipExisting?: boolean;
};

export function formatCatalogProgress(update: CatalogProgress): string {
  const { done, total, message, phase } = update;
  if (phase === "export" && done != null && !(total && total > 0)) {
    return `${message} · ${done.toLocaleString()} objects (not products)`;
  }
  if (done != null && total && total > 0) {
    const percent = catalogJobPercent(update) ?? 0;
    return `${message} · ${done.toLocaleString()} of ${total.toLocaleString()} (${percent}%)`;
  }
  if (done != null) {
    return `${message} · ${done.toLocaleString()} so far`;
  }
  return message;
}

export function catalogJobPercent(update: CatalogProgress): number | undefined {
  if (update.done != null && update.total && update.total > 0) {
    return Math.min(100, Math.round((update.done / update.total) * 100));
  }
  return undefined;
}

export async function loadCatalog(
  admin: AdminClient,
  options?: CatalogWorkOptions,
): Promise<Catalog> {
  try {
    return await loadCatalogBulk(admin, options);
  } catch (error) {
    if (error instanceof JobCancelledError) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    await options?.onProgress?.({
      message: `Bulk export failed (${reason}). Fetching products from Shopify page by page`,
      phase: "export",
    });
    return loadCatalogPaged(admin, options);
  }
}

export async function persistCatalog(
  shop: string,
  catalog: Catalog,
  options?: CatalogWorkOptions,
): Promise<number> {
  const total = catalog.products.length;
  await assertPlanAllowsProducts(shop, total);
  let count = 0;
  await options?.onProgress?.({
    message: "Saving products",
    done: count,
    total,
    phase: "save_products",
  });
  for (const product of catalog.products) {
    await options?.shouldAbort?.();
    const snapshot = catalog.snapshots.get(product.id);
    if (!snapshot) continue;
    await upsertProductRecord(
      shop,
      product.id,
      snapshot,
      catalog.updatedAt.get(product.id) ?? null,
    );
    await saveProfile(shop, product.id, await attributesForIngest(shop, snapshot));
    count += 1;
    if (count === 1 || count === total || count % 25 === 0) {
      await options?.onProgress?.({
        message: "Saving products",
        done: count,
        total,
        phase: "save_products",
        gid: product.id,
      });
    }
  }
  await options?.onProgress?.({
    message: "Saving collections",
    done: 0,
    total: catalog.collections.size,
    phase: "save_collections",
  });
  let collectionsDone = 0;
  for (const collection of catalog.collections.values()) {
    await options?.shouldAbort?.();
    await upsertCollectionRecord(
      shop,
      collection.id,
      collection.handle,
      collection.title,
      collection.productIds,
      collection.locked,
      null,
    );
    collectionsDone += 1;
    if (
      collectionsDone === catalog.collections.size ||
      collectionsDone % 20 === 0
    ) {
      await options?.onProgress?.({
        message: "Saving collections",
        done: collectionsDone,
        total: catalog.collections.size,
        phase: "save_collections",
      });
    }
  }
  await archiveMissingCatalogProducts(
    shop,
    catalog.products.map((product) => product.id),
  );
  return count;
}

export async function fetchOneProduct(
  admin: AdminClient,
  productGid: string,
): Promise<{ snapshot: ProductSnapshot; updatedAt: Date | null } | null> {
  const data = await adminGraphql<{ product: RichProductNode | null }>(
    admin,
    PRODUCT_ONE,
    { id: productGid },
  );
  if (!data.product) return null;
  return {
    snapshot: snapshotFromNode(data.product),
    updatedAt: shopifyUpdatedAt(data.product),
  };
}

export async function fetchOneCollection(
  admin: AdminClient,
  collectionGid: string,
): Promise<CollectionNode & { productIds: string[] } | null> {
  const data = await adminGraphql<{
    collection: (CollectionNode & { products?: { nodes?: { id: string }[] } }) | null;
  }>(admin, COLLECTION_ONE, { id: collectionGid });
  if (!data.collection) return null;
  return {
    ...data.collection,
    productIds: data.collection.products?.nodes?.map((node) => node.id) ?? [],
  };
}

export async function loadProductNeighborhood(
  admin: AdminClient,
  productGid: string,
): Promise<Catalog> {
  const fetched = await fetchOneProduct(admin, productGid);
  const catalog = emptyCatalog();
  if (!fetched) return catalog;
  ingestSnapshot(productGid, fetched.snapshot, fetched.updatedAt, catalog);
  return catalog;
}

export async function loadCollectionNeighborhood(
  admin: AdminClient,
  collectionGid: string,
): Promise<Catalog> {
  const collection = await fetchOneCollection(admin, collectionGid);
  const catalog = emptyCatalog();
  if (!collection) return catalog;
  catalog.collections.set(collection.id, {
    id: collection.id,
    handle: collection.handle,
    title: collection.title,
    productIds: collection.productIds,
    locked: Boolean(collection.relatedLocked?.jsonValue),
  });
  return catalog;
}

async function loadCatalogPaged(
  admin: AdminClient,
  options?: CatalogWorkOptions,
): Promise<Catalog> {
  const onProgress = options?.onProgress;
  const catalog = emptyCatalog();
  let cursor: string | null = null;
  let hasNext = true;
  await onProgress?.({
    message: "Fetching products from Shopify",
    phase: "export",
  });
  while (hasNext) {
    await options?.shouldAbort?.();
    const page: {
      products: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: RichProductNode[];
      };
    } = await adminGraphql(admin, PRODUCTS_PAGE, { cursor });
    for (const node of page.products.nodes) {
      ingestSnapshot(node.id, snapshotFromNode(node), shopifyUpdatedAt(node), catalog);
    }
    hasNext = page.products.pageInfo.hasNextPage;
    cursor = page.products.pageInfo.endCursor;
    await onProgress?.({
      message: "Fetching products from Shopify",
      done: catalog.products.length,
      phase: "export",
    });
  }

  let collectionCursor: string | null = null;
  let collectionsHaveNext = true;
  await onProgress?.({
    message: "Fetching collections from Shopify",
    phase: "parse",
  });
  while (collectionsHaveNext) {
    await options?.shouldAbort?.();
    const page: {
      collections: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: CollectionNode[];
      };
    } = await adminGraphql(admin, COLLECTIONS_PAGE, { cursor: collectionCursor });
    for (const node of page.collections.nodes) {
      const existing = catalog.collections.get(node.id) ?? {
        id: node.id,
        handle: node.handle,
        title: node.title,
        productIds: [],
        locked: Boolean(node.relatedLocked?.jsonValue),
      };
      existing.locked = Boolean(node.relatedLocked?.jsonValue);
      existing.handle = node.handle;
      existing.title = node.title;
      catalog.collections.set(node.id, existing);
    }
    collectionsHaveNext = page.collections.pageInfo.hasNextPage;
    collectionCursor = page.collections.pageInfo.endCursor;
    await onProgress?.({
      message: "Fetching collections from Shopify",
      done: catalog.collections.size,
      phase: "parse",
    });
  }
  return catalog;
}

async function loadCatalogBulk(
  admin: AdminClient,
  options?: CatalogWorkOptions,
): Promise<Catalog> {
  const onProgress = options?.onProgress;
  await onProgress?.({
    message: "Waiting for Shopify to be ready",
    phase: "wait",
  });
  await waitForIdleBulk(admin, options);
  await options?.shouldAbort?.();
  await onProgress?.({
    message: "Starting catalog export from Shopify",
    phase: "start",
  });
  const started = await adminGraphql<{
    bulkOperationRunQuery: {
      bulkOperation: { id: string; status: string } | null;
      userErrors: { message: string }[];
    };
  }>(admin, BULK_RUN, { query: BULK_PRODUCTS_QUERY });
  if (started.bulkOperationRunQuery.userErrors.length) {
    throw new Error(
      started.bulkOperationRunQuery.userErrors.map((error) => error.message).join("; "),
    );
  }
  const url = await pollBulkUrl(admin, options);
  await options?.shouldAbort?.();
  await onProgress?.({
    message: "Downloading catalog from Shopify",
    phase: "download",
  });
  const response = await fetch(url);
  const text = await response.text();
  const catalog = emptyCatalog();
  const lines = text.split("\n").filter((line) => line.trim());
  let parsed = 0;
  await onProgress?.({
    message: "Reading catalog file",
    done: 0,
    total: lines.length,
    phase: "parse",
  });

  for (const line of lines) {
    if (!line.trim()) continue;
    parsed += 1;
    const node = JSON.parse(line) as RichProductNode & {
      __parentId?: string;
      sku?: string;
      barcode?: string;
      namespace?: string;
      key?: string;
      value?: string;
      type?: string;
    };
    if (node.id?.includes("/Product/")) {
      ingestSnapshot(node.id, snapshotFromNode(node), shopifyUpdatedAt(node), catalog);
    } else if (node.id?.includes("/Collection/") && node.__parentId) {
      const snapshot = catalog.snapshots.get(node.__parentId);
      if (snapshot && !snapshot.collections.some((item) => item.id === node.id)) {
        snapshot.collections.push({
          id: node.id,
          handle: node.handle ?? "",
          title: node.title ?? "",
        });
      }
      const existing = catalog.collections.get(node.id) ?? {
        id: node.id,
        handle: node.handle ?? "",
        title: node.title ?? "",
        productIds: [] as string[],
        locked: Boolean(node.relatedLocked?.jsonValue),
      };
      if (node.__parentId && !existing.productIds.includes(node.__parentId)) {
        existing.productIds.push(node.__parentId);
      }
      existing.locked = Boolean(node.relatedLocked?.jsonValue) || existing.locked;
      catalog.collections.set(node.id, existing);
      const product = catalog.products.find((item) => item.id === node.__parentId);
      if (product && !product.collectionIds.includes(node.id)) {
        product.collectionIds.push(node.id);
      }
    }
    if (parsed === 1 || parsed === lines.length || parsed % 400 === 0) {
      await options?.shouldAbort?.();
      await onProgress?.({
        message: `Reading catalog · ${catalog.products.length} products`,
        done: parsed,
        total: lines.length,
        phase: "parse",
      });
    }
  }

  await onProgress?.({
    message: `Read ${catalog.products.length} products`,
    done: catalog.products.length,
    total: catalog.products.length || 1,
    phase: "parse",
  });
  return catalog;
}

function emptyCatalog(): Catalog {
  return {
    products: [],
    collections: new Map(),
    snapshots: new Map(),
    updatedAt: new Map(),
  };
}

function ingestSnapshot(
  id: string,
  snapshot: ProductSnapshot,
  updatedAt: Date | null,
  catalog: Catalog,
): void {
  catalog.snapshots.set(id, snapshot);
  catalog.updatedAt.set(id, updatedAt);
  const product: CatalogProduct = {
    id,
    status: snapshot.status,
    vendor: snapshot.vendor,
    productType: snapshot.productType,
    tags: snapshot.tags,
    handle: snapshot.handle,
    price: snapshot.price,
    availableForSale:
      snapshot.tracksInventory === false ||
      snapshot.inventory == null ||
      snapshot.inventory > 0,
    collectionIds: snapshot.collections.map((item) => item.id),
    primaryCollectionId: snapshot.primaryCollectionId,
    locked: snapshot.locked,
  };
  const index = catalog.products.findIndex((item) => item.id === id);
  if (index >= 0) catalog.products[index] = product;
  else catalog.products.push(product);

  for (const collection of snapshot.collections) {
    const existing = catalog.collections.get(collection.id) ?? {
      id: collection.id,
      handle: collection.handle,
      title: collection.title,
      productIds: [],
      locked: false,
    };
    if (!existing.productIds.includes(id)) existing.productIds.push(id);
    catalog.collections.set(collection.id, existing);
  }
}

async function waitForIdleBulk(
  admin: AdminClient,
  options?: CatalogWorkOptions,
): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await options?.shouldAbort?.();
    const data = await adminGraphql<{
      currentBulkOperation: { status: string } | null;
    }>(admin, BULK_CURRENT);
    const status = data.currentBulkOperation?.status;
    if (!status || status === "COMPLETED" || status === "FAILED" || status === "CANCELED") {
      return;
    }
    await options?.onProgress?.({
      message: "Waiting for Shopify to finish another export",
      phase: "wait",
    });
    await sleep(2000);
  }
  throw new Error("Timed out waiting for an existing bulk operation");
}

async function pollBulkUrl(
  admin: AdminClient,
  options?: CatalogWorkOptions,
): Promise<string> {
  for (let attempt = 0; attempt < 180; attempt += 1) {
    await options?.shouldAbort?.();
    const data = await adminGraphql<{
      currentBulkOperation: {
        status: string;
        errorCode?: string | null;
        url?: string | null;
        objectCount?: string | number | null;
      } | null;
    }>(admin, BULK_CURRENT);
    const operation = data.currentBulkOperation;
    if (!operation) throw new Error("Bulk operation disappeared");
    const objectCount = Number(operation.objectCount) || 0;
    if (operation.status === "COMPLETED" && operation.url) {
      await options?.onProgress?.({
        message: "Catalog export finished. Next: download and count products",
        done: objectCount || undefined,
        total: objectCount || undefined,
        phase: "export",
      });
      return operation.url;
    }
    if (operation.status === "FAILED" || operation.status === "CANCELED") {
      throw new Error(operation.errorCode ?? operation.status);
    }
    await options?.onProgress?.({
      message: "Exporting catalog from Shopify",
      done: objectCount || undefined,
      phase: "export",
    });
    await sleep(2000);
  }
  throw new Error("Timed out waiting for bulk operation results");
}

export function productGidFromPayload(payload: Record<string, unknown>): string | null {
  return gidFromPayload(payload, "Product");
}

export function collectionGidFromPayload(
  payload: Record<string, unknown>,
): string | null {
  return gidFromPayload(payload, "Collection");
}

export function gidFromPayload(
  payload: Record<string, unknown>,
  type: "Product" | "Collection",
): string | null {
  const adminGraphqlApiId = payload.admin_graphql_api_id;
  if (typeof adminGraphqlApiId === "string") return adminGraphqlApiId;
  const id = payload.id;
  if (typeof id === "number" || typeof id === "string") {
    return `gid://shopify/${type}/${id}`;
  }
  return null;
}

export function payloadUpdatedAt(payload: Record<string, unknown>): Date | null {
  const raw = payload.updated_at;
  if (typeof raw !== "string") return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}
