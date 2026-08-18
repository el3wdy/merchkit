export type ProductOption = {
  name: string;
  values: string[];
};

export type ProductVariantSnap = {
  sku: string;
  barcode: string;
  price: number;
  options: { name: string; value: string }[];
};

export type ProductMetafieldSnap = {
  namespace: string;
  key: string;
  value: string;
  type: string;
};

export type CollectionRef = {
  id: string;
  handle: string;
  title: string;
};

export type ProductSnapshot = {
  title: string;
  description: string;
  category: string;
  productType: string;
  vendor: string;
  tags: string[];
  collections: CollectionRef[];
  options: ProductOption[];
  variants: ProductVariantSnap[];
  metafields: ProductMetafieldSnap[];
  status: string;
  published: boolean;
  price: number;
  inventory: number | null;
  tracksInventory: boolean;
  handle: string;
  locked: boolean;
  primaryCollectionId: string | null;
  imageUrl?: string;
};

export type ExtractedAttribute = {
  attribute: string;
  normalizedValue: string;
  originalValue: string;
  source: string;
  confidence: number;
};

export const RELATIONSHIP_TYPES = [
  "similar",
  "accessory",
  "compatible",
  "cross_sell",
  "alternative",
  "upgrade",
  "replacement",
  "bundle",
  "multipack",
  "complete_the_set",
] as const;

export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export type ConfidenceLevel = "high" | "medium" | "low" | "rejected";

export type EngineProduct = {
  id: string;
  handle: string;
  status: string;
  published: boolean;
  available: boolean;
  locked: boolean;
  snapshot: ProductSnapshot;
  attributes: ExtractedAttribute[];
};

export type RelationshipEdge = {
  sourceGid: string;
  targetGid: string;
  type: RelationshipType;
  status: "accepted" | "rejected" | "manual";
  relevance: number;
  compatibility: number;
  relationshipScore: number;
  confidence: number;
  confidenceLevel: ConfidenceLevel;
  evidence: string[];
  conflicts: string[];
  origin: "auto" | "manual";
  locked: boolean;
  position: number;
};

export const MERCHANDISING_FIELDS = [
  "title",
  "description",
  "category",
  "productType",
  "vendor",
  "tags",
  "collections",
  "options",
  "variants",
  "metafields",
  "status",
  "published",
  "handle",
  "primaryCollectionId",
] as const;

export const INVENTORY_FIELDS = ["inventory", "tracksInventory", "price"] as const;
