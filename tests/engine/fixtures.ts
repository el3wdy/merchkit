import type { EngineProduct, ProductSnapshot } from "../../app/features/related-products/intelligence/types";
import { emptySnapshot } from "../../app/features/related-products/snapshot";
import { extractAttributes } from "../../app/features/related-products/intelligence/extract";

const ACCESSORIES = {
  id: "gid://shopify/Collection/accessories",
  handle: "accessories",
  title: "Accessories",
};

const OFFICE = {
  id: "gid://shopify/Collection/office",
  handle: "office",
  title: "Office",
};

const CAMERA = {
  id: "gid://shopify/Collection/camera",
  handle: "camera",
  title: "Camera",
};

const BOTTLES = {
  id: "gid://shopify/Collection/bottles",
  handle: "bottles",
  title: "Bottles",
};

const FASHION = {
  id: "gid://shopify/Collection/fashion",
  handle: "fashion",
  title: "Fashion",
};

export function makeProduct(
  id: string,
  title: string,
  extra: Partial<ProductSnapshot> = {},
): EngineProduct {
  const snapshot: ProductSnapshot = {
    ...emptySnapshot(),
    title,
    handle: title.toLowerCase().replace(/\s+/g, "-"),
    status: "ACTIVE",
    published: true,
    ...extra,
  };
  return {
    id: `gid://shopify/Product/${id}`,
    handle: snapshot.handle,
    status: snapshot.status,
    published: snapshot.published,
    available: true,
    locked: snapshot.locked,
    snapshot,
    attributes: extractAttributes(snapshot),
  };
}

export function iphoneCatalog(): EngineProduct[] {
  return [
    makeProduct("iphone-17", "iPhone 17", {
      productType: "Smartphone",
      vendor: "Apple",
      collections: [ACCESSORIES],
    }),
    makeProduct("iphone-17-case", "iPhone 17 Case", {
      productType: "Case",
      vendor: "Apple",
      collections: [ACCESSORIES],
    }),
    makeProduct("iphone-16-case", "iPhone 16 Case", {
      productType: "Case",
      vendor: "Apple",
      collections: [ACCESSORIES],
    }),
    makeProduct("usbc-cable", "USB-C Cable", {
      productType: "Cable",
      collections: [ACCESSORIES],
    }),
    makeProduct("usbc-charger", "USB-C Charger", {
      productType: "Charger",
      collections: [ACCESSORIES],
    }),
    makeProduct("lightning-cable", "Lightning Cable", {
      productType: "Cable",
      collections: [ACCESSORIES],
    }),
  ];
}

export function printerCatalog(): EngineProduct[] {
  return [
    makeProduct("hp-printer", "HP LaserJet Pro Printer", {
      productType: "Printer",
      vendor: "HP",
      collections: [OFFICE],
    }),
    makeProduct("hp-ink", "HP LaserJet Ink Cartridge", {
      productType: "Ink",
      vendor: "HP",
      collections: [OFFICE],
      description: "Compatible with HP LaserJet Pro",
    }),
    makeProduct("epson-ink", "Epson EcoTank Ink", {
      productType: "Ink",
      vendor: "Epson",
      collections: [OFFICE],
      description: "Compatible with Epson EcoTank",
    }),
  ];
}

export function cameraCatalog(): EngineProduct[] {
  return [
    makeProduct("sony-a7", "Sony A7 IV Camera", {
      productType: "Camera",
      vendor: "Sony",
      collections: [CAMERA],
    }),
    makeProduct("tripod", "Camera Tripod Mount", {
      productType: "Mount",
      collections: [CAMERA],
    }),
  ];
}

export function bottleCatalog(): EngineProduct[] {
  return [
    makeProduct("bottle", "Water Bottle", {
      productType: "Bottle",
      collections: [BOTTLES],
    }),
    makeProduct("six-pack", "Water Bottle 6-pack", {
      productType: "Bottle",
      collections: [BOTTLES],
    }),
  ];
}

export function fashionCatalog(): EngineProduct[] {
  return [
    makeProduct("blue-shirt", "Blue Oxford Shirt", {
      productType: "Shirt",
      vendor: "Acme",
      collections: [FASHION],
    }),
    makeProduct("red-shirt", "Red Oxford Shirt", {
      productType: "Shirt",
      vendor: "Acme",
      collections: [FASHION],
    }),
  ];
}

export function weakMetadataCatalog(): EngineProduct[] {
  return [
    makeProduct("plain-a", "Item A", { collections: [FASHION] }),
    makeProduct("plain-b", "Item B", { collections: [FASHION] }),
  ];
}

export function conflictCatalog(): EngineProduct[] {
  return [
    makeProduct("iphone-17", "iPhone 17", {
      productType: "Smartphone",
      collections: [ACCESSORIES],
    }),
    makeProduct("mixed-case", "iPhone 16 Case with Lightning Cable", {
      productType: "Case",
      collections: [ACCESSORIES],
    }),
  ];
}
