import type { RelatedProductsSettings } from "./settings";

export type CatalogCollection = {
  id: string;
  handle: string;
  title: string;
  productIds: string[];
  locked: boolean;
};

export type CatalogProduct = {
  id: string;
  status: string;
  vendor: string;
  productType: string;
  tags: string[];
  handle: string;
  price: number;
  availableForSale: boolean;
  collectionIds: string[];
  primaryCollectionId: string | null;
  locked: boolean;
};

export function scoreProductPair(
  source: CatalogProduct,
  candidate: CatalogProduct,
  collections: Map<string, CatalogCollection>,
  settings: RelatedProductsSettings,
): number {
  const excluded = excludedSet(settings);
  const sourceCols = eligibleCollections(source, collections, excluded);
  const candidateCols = eligibleCollections(candidate, collections, excluded);
  const candidateIds = new Set(candidateCols.map((collection) => collection.id));
  const shared = sourceCols.filter((collection) => candidateIds.has(collection.id));
  const primaryId = resolvePrimaryCollectionId(source, sourceCols, collections);
  const { weights } = settings;

  let score = 0;
  let additionalShared = 0;
  for (const collection of shared) {
    if (collection.id === primaryId) {
      score += weights.same_primary_collection;
    } else {
      additionalShared += 1;
    }
  }
  score += additionalShared * weights.additional_shared_collection;

  if (source.productType && source.productType === candidate.productType) {
    score += weights.same_product_type;
  }
  if (source.vendor && source.vendor === candidate.vendor) {
    score += weights.same_vendor;
  }

  const important = new Set(
    settings.important_tags.map((tag) => tag.toLowerCase()),
  );
  if (important.size) {
    const candidateTags = new Set(
      candidate.tags.map((tag) => tag.toLowerCase()),
    );
    for (const tag of source.tags) {
      const normalized = tag.toLowerCase();
      if (important.has(normalized) && candidateTags.has(normalized)) {
        score += weights.matching_important_tag;
      }
    }
  }

  if (pricesSimilar(source.price, candidate.price, settings.price_similarity_percent)) {
    score += weights.similar_price;
  }

  if (!candidate.availableForSale) {
    score += weights.out_of_stock;
  }

  return score;
}

export function scoreCollectionPair(
  source: CatalogCollection,
  candidate: CatalogCollection,
): number {
  const sourceIds = new Set(source.productIds);
  const shared = candidate.productIds.filter((id) => sourceIds.has(id)).length;
  const union = new Set([...source.productIds, ...candidate.productIds]).size;
  const jaccard = union ? shared / union : 0;

  let score = 0;
  if (jaccard >= 0.15 || shared >= 3) {
    score += 10;
  }

  const sourceTokens = tokenize(`${source.title} ${source.handle}`);
  const candidateTokens = tokenize(`${candidate.title} ${candidate.handle}`);
  const tokenHits = [...sourceTokens].filter((token) =>
    candidateTokens.has(token),
  ).length;
  if (tokenHits > 0) {
    score += 5;
  }

  if (isHandleParentChild(source.handle, candidate.handle)) {
    score += 3;
  }

  return score;
}

export function topRelatedProductIds(
  source: CatalogProduct,
  products: CatalogProduct[],
  collections: Map<string, CatalogCollection>,
  settings: RelatedProductsSettings,
): string[] {
  const excluded = excludedSet(settings);
  const sourceCols = eligibleCollections(source, collections, excluded);
  const candidateIds = new Set<string>();
  for (const collection of sourceCols) {
    for (const productId of collection.productIds) {
      if (productId !== source.id) candidateIds.add(productId);
    }
  }

  const ranked = products
    .filter((candidate) => candidateIds.has(candidate.id))
    .filter((candidate) => candidate.status === "ACTIVE")
    .map((candidate) => ({
      id: candidate.id,
      score: scoreProductPair(source, candidate, collections, settings),
    }))
    .filter((entry) => entry.score >= settings.min_score)
    .sort((left, right) => right.score - left.score)
    .slice(0, settings.top_n);

  return ranked.map((entry) => entry.id);
}

export function topRelatedCollectionIds(
  source: CatalogCollection,
  collections: CatalogCollection[],
  settings: RelatedProductsSettings,
): string[] {
  const excluded = excludedSet(settings);
  if (excluded.has(source.handle) || source.productIds.length === 0) {
    return [];
  }

  const ranked = collections
    .filter((candidate) => candidate.id !== source.id)
    .filter((candidate) => !excluded.has(candidate.handle))
    .filter((candidate) => candidate.productIds.length > 0)
    .map((candidate) => ({
      id: candidate.id,
      score: scoreCollectionPair(source, candidate),
    }))
    .filter((entry) => entry.score >= settings.min_score)
    .sort((left, right) => right.score - left.score)
    .slice(0, settings.top_n);

  return ranked.map((entry) => entry.id);
}

function excludedSet(settings: RelatedProductsSettings): Set<string> {
  return new Set(
    settings.excluded_collection_handles.map((handle) => handle.toLowerCase()),
  );
}

function eligibleCollections(
  product: CatalogProduct,
  collections: Map<string, CatalogCollection>,
  excluded: Set<string>,
): CatalogCollection[] {
  return product.collectionIds
    .map((id) => collections.get(id))
    .filter((collection): collection is CatalogCollection => {
      if (!collection) return false;
      return !excluded.has(collection.handle.toLowerCase());
    });
}

function resolvePrimaryCollectionId(
  product: CatalogProduct,
  eligible: CatalogCollection[],
  collections: Map<string, CatalogCollection>,
): string | null {
  if (product.primaryCollectionId) {
    const override = collections.get(product.primaryCollectionId);
    if (override) return override.id;
  }

  if (!eligible.length) return null;

  return [...eligible].sort(
    (left, right) => left.productIds.length - right.productIds.length,
  )[0].id;
}

function pricesSimilar(
  left: number,
  right: number,
  percent: number,
): boolean {
  if (!(left > 0) || !(right > 0)) return false;
  const delta = Math.abs(left - right);
  const base = Math.min(left, right);
  return delta / base <= percent / 100;
}

function tokenize(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length > 2),
  );
}

function isHandleParentChild(left: string, right: string): boolean {
  if (left.includes(right) || right.includes(left)) return true;
  const leftParts = left.split("-").filter((part) => part.length > 3);
  return leftParts.some((part) => right.includes(part));
}
