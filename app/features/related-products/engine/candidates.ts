import type { EngineProduct } from "../intelligence/types";
import { attributeValue, attributeValues } from "../intelligence/extract";

export type CandidateIndex = {
  byCollection: Map<string, Set<string>>;
  byType: Map<string, Set<string>>;
  byFamily: Map<string, Set<string>>;
  byModel: Map<string, Set<string>>;
  byCompatible: Map<string, Set<string>>;
  byRole: Map<string, Set<string>>;
  products: Map<string, EngineProduct>;
};

export function buildCandidateIndex(products: EngineProduct[]): CandidateIndex {
  const index: CandidateIndex = {
    byCollection: new Map(),
    byType: new Map(),
    byFamily: new Map(),
    byModel: new Map(),
    byCompatible: new Map(),
    byRole: new Map(),
    products: new Map(),
  };

  for (const product of products) {
    index.products.set(product.id, product);
    add(index.byType, product.snapshot.productType.toLowerCase(), product.id);
    add(index.byRole, attributeValue(product.attributes, "role") ?? "", product.id);
    add(index.byFamily, attributeValue(product.attributes, "device_family") ?? "", product.id);
    add(index.byModel, attributeValue(product.attributes, "model") ?? "", product.id);
    for (const collection of product.snapshot.collections) {
      add(index.byCollection, collection.id, product.id);
    }
    for (const model of attributeValues(product.attributes, "compatible_models")) {
      add(index.byCompatible, model, product.id);
    }
  }

  return index;
}

export function candidatesFor(
  source: EngineProduct,
  index: CandidateIndex,
  limit = 200,
): EngineProduct[] {
  const ids = new Set<string>();
  const take = (map: Map<string, Set<string>>, key: string | null) => {
    if (!key) return;
    for (const id of map.get(key) ?? []) ids.add(id);
  };

  for (const collection of source.snapshot.collections) {
    take(index.byCollection, collection.id);
  }
  take(index.byType, source.snapshot.productType.toLowerCase());
  take(index.byFamily, attributeValue(source.attributes, "device_family"));
  take(index.byModel, attributeValue(source.attributes, "model"));
  take(index.byCompatible, attributeValue(source.attributes, "model"));
  take(index.byRole, "accessory");

  ids.delete(source.id);
  const result: EngineProduct[] = [];
  for (const id of ids) {
    const product = index.products.get(id);
    if (product) result.push(product);
    if (result.length >= limit) break;
  }
  return result;
}

function add(map: Map<string, Set<string>>, key: string, id: string): void {
  if (!key) return;
  const bucket = map.get(key) ?? new Set<string>();
  bucket.add(id);
  map.set(key, bucket);
}
