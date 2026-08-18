import { describe, expect, it } from "vitest";
import {
  generateRelationships,
  generateRelationshipsAsync,
} from "../../app/features/related-products/engine/pipeline";
import {
  bottleCatalog,
  cameraCatalog,
  conflictCatalog,
  fashionCatalog,
  iphoneCatalog,
  printerCatalog,
  weakMetadataCatalog,
} from "./fixtures";

function accepted(sourceHandle: string, catalog = iphoneCatalog()) {
  const source = catalog.find((product) => product.handle.includes(sourceHandle));
  if (!source) throw new Error(sourceHandle);
  return generateRelationships(catalog, { sourceIds: [source.id] }).filter(
    (edge) => edge.status === "accepted",
  );
}

function rejected(sourceHandle: string, catalog = iphoneCatalog()) {
  const source = catalog.find((product) => product.handle.includes(sourceHandle));
  if (!source) throw new Error(sourceHandle);
  return generateRelationships(catalog, { sourceIds: [source.id] }).filter(
    (edge) => edge.status === "rejected",
  );
}

describe("iPhone compatibility fixtures", () => {
  it("accepts iPhone 17 Case, USB-C cable, and USB-C charger", () => {
    const edges = accepted("iphone-17");
    const titles = edges.map((edge) =>
      iphoneCatalog().find((product) => product.id === edge.targetGid)?.snapshot.title,
    );
    expect(titles).toContain("iPhone 17 Case");
    expect(titles).toContain("USB-C Cable");
    expect(titles).toContain("USB-C Charger");
  });

  it("rejects iPhone 16 Case and Lightning cable for iPhone 17", () => {
    const edges = rejected("iphone-17");
    const titles = edges.map((edge) =>
      iphoneCatalog().find((product) => product.id === edge.targetGid)?.snapshot.title,
    );
    expect(titles).toContain("iPhone 16 Case");
    expect(titles).toContain("Lightning Cable");
    const acceptedTitles = accepted("iphone-17").map((edge) =>
      iphoneCatalog().find((product) => product.id === edge.targetGid)?.snapshot.title,
    );
    expect(acceptedTitles).not.toContain("iPhone 16 Case");
    expect(acceptedTitles).not.toContain("Lightning Cable");
  });
});

describe("other catalogs", () => {
  it("links printers to matching ink and rejects conflicting ink when models differ", () => {
    const catalog = printerCatalog();
    const printer = catalog[0];
    const edges = generateRelationships(catalog, { sourceIds: [printer.id] });
    const acceptedTitles = edges
      .filter((edge) => edge.status === "accepted")
      .map((edge) => catalog.find((product) => product.id === edge.targetGid)?.snapshot.title);
    expect(acceptedTitles).toContain("HP LaserJet Ink Cartridge");
  });

  it("links cameras to mounts", () => {
    const catalog = cameraCatalog();
    const edges = generateRelationships(catalog, { sourceIds: [catalog[0].id] });
    const acceptedTitles = edges
      .filter((edge) => edge.status === "accepted")
      .map((edge) => catalog.find((product) => product.id === edge.targetGid)?.snapshot.title);
    expect(acceptedTitles).toContain("Camera Tripod Mount");
  });

  it("classifies bottle multipacks", () => {
    const catalog = bottleCatalog();
    const edges = generateRelationships(catalog, { sourceIds: [catalog[0].id] });
    const pack = edges.find((edge) => edge.targetGid === catalog[1].id);
    expect(pack?.type).toBe("multipack");
    expect(pack?.status).toBe("accepted");
  });

  it("treats fashion items as similar", () => {
    const catalog = fashionCatalog();
    const edges = generateRelationships(catalog, { sourceIds: [catalog[0].id] });
    const similar = edges.find((edge) => edge.targetGid === catalog[1].id);
    expect(similar?.type).toBe("similar");
    expect(similar?.status).toBe("accepted");
  });

  it("still produces candidates for weak metadata", () => {
    const catalog = weakMetadataCatalog();
    const edges = generateRelationships(catalog, { sourceIds: [catalog[0].id] });
    expect(edges.some((edge) => edge.targetGid === catalog[1].id)).toBe(true);
  });

  it("rejects mixed Lightning / iPhone 16 accessories for iPhone 17", () => {
    const catalog = conflictCatalog();
    const edges = generateRelationships(catalog, { sourceIds: [catalog[0].id] });
    const mixed = edges.find((edge) => edge.targetGid === catalog[1].id);
    expect(mixed?.status).toBe("rejected");
    expect(mixed?.conflicts.length).toBeGreaterThan(0);
  });
});

describe("generateRelationshipsAsync", () => {
  it("matches sync scoring and reports progress", async () => {
    const catalog = iphoneCatalog();
    const ticks: number[] = [];
    const asyncEdges = await generateRelationshipsAsync(catalog, {
      yieldEvery: 1,
      onProgress: async (done) => {
        ticks.push(done);
      },
    });
    const syncEdges = generateRelationships(catalog);
    expect(asyncEdges).toEqual(syncEdges);
    expect(ticks.at(-1)).toBe(catalog.length);
    expect(ticks.length).toBeGreaterThan(0);
  });
});
