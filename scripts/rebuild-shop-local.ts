/**
 * Re-run related-product scoring against the local catalog. Writes
 * Relationship rows only — does not call Shopify or publish metafields.
 *
 * Usage:
 *   npx vite-node scripts/rebuild-shop-local.ts <shop>
 *   npx vite-node scripts/rebuild-shop-local.ts <shop> --no-ai
 *   npx vite-node scripts/rebuild-shop-local.ts <shop> --ai --dry-run --explain
 *   npx vite-node scripts/rebuild-shop-local.ts <shop> --compare --product=<handle-or-gid>
 */
import { extractAttributes } from "../app/features/related-products/intelligence/extract";
import { applyAiAttributes } from "../app/features/related-products/intelligence/ai-enrich";
import { generateRelationships } from "../app/features/related-products/engine/pipeline";
import { parseRelatedSettings } from "../app/features/related-products/settings";
import type {
  EngineProduct,
  RelationshipEdge,
} from "../app/features/related-products/intelligence/types";
import {
  loadEngineProducts,
  replaceAutoRelationships,
  saveProfile,
} from "../app/features/related-products/store";
import { getShopSettings } from "../app/platform/shop-settings";
import prisma from "../app/db.server";

type Args = {
  help?: boolean;
  shopQuery: string | null;
  ai: boolean;
  noAi: boolean;
  compare: boolean;
  explain: boolean;
  dryRun: boolean;
  productQuery: string | null;
};

function usage(): never {
  console.error(`Usage: npm run db:rebuild-shop -- <shop> [flags]

Flags:
  --no-ai                 Force AI off for this run
  --ai                    Force AI on (requires ANTHROPIC_API_KEY; does not meter usage)
  --compare               Score with AI off and on; print type diffs; no database write
  --product=<handle-or-gid>
                          Score a single source product against the full catalog
  --explain               Print evidence/conflicts for each relationship
  --dry-run               Score and print; do not write the database
`);
  process.exit(1);
}

function parseArgs(argv: string[]): Args {
  const flags = new Set<string>();
  const positional: string[] = [];
  let productQuery: string | null = null;
  for (const arg of argv) {
    if (arg === "-h" || arg === "--help") return {
      help: true,
      shopQuery: null,
      ai: false,
      noAi: false,
      compare: false,
      explain: false,
      dryRun: false,
      productQuery: null,
    };
    if (arg.startsWith("--product=")) {
      productQuery = arg.slice("--product=".length);
      continue;
    }
    if (arg.startsWith("--")) flags.add(arg);
    else positional.push(arg);
  }
  return {
    shopQuery: positional[0] ?? null,
    ai: flags.has("--ai"),
    noAi: flags.has("--no-ai"),
    compare: flags.has("--compare"),
    explain: flags.has("--explain"),
    dryRun: flags.has("--dry-run"),
    productQuery,
  };
}

async function resolveShop(query: string): Promise<string> {
  const needle = query.trim().toLowerCase();
  const accounts = await prisma.shopAccount.findMany({
    select: { shop: true, name: true },
  });
  const productShops = await prisma.productRecord.groupBy({
    by: ["shop"],
    _count: { _all: true },
  });
  const shops = new Map<string, string>();
  for (const row of accounts) shops.set(row.shop, row.name);
  for (const row of productShops) {
    if (!shops.has(row.shop)) shops.set(row.shop, "");
  }
  const entries = [...shops.entries()];
  const exact = entries.filter(([shop]) => shop.toLowerCase() === needle);
  if (exact.length === 1) return exact[0][0];
  const matches = entries.filter(
    ([shop, name]) =>
      shop.toLowerCase().includes(needle) || name.toLowerCase().includes(needle),
  );
  if (matches.length === 1) return matches[0][0];
  if (matches.length === 0) {
    throw new Error(`No local shop matched "${query}". Pull one first with npm run db:pull-shop.`);
  }
  throw new Error(
    `Ambiguous shop "${query}". Matches:\n${matches
      .map(([shop, name]) => `  ${shop}  ${name}`)
      .join("\n")}`,
  );
}

function resolveProduct(products: EngineProduct[], query: string): EngineProduct {
  const needle = query.trim().toLowerCase();
  const exact = products.filter(
    (product) =>
      product.id.toLowerCase() === needle ||
      product.handle.toLowerCase() === needle ||
      product.snapshot.title.toLowerCase() === needle,
  );
  if (exact.length === 1) return exact[0];
  const matches = products.filter(
    (product) =>
      product.id.toLowerCase().includes(needle) ||
      product.handle.toLowerCase().includes(needle) ||
      product.snapshot.title.toLowerCase().includes(needle),
  );
  if (matches.length === 1) return matches[0];
  if (matches.length === 0) {
    throw new Error(`No product matched "${query}".`);
  }
  throw new Error(
    `Ambiguous product "${query}". Matches:\n${matches
      .slice(0, 20)
      .map((product) => `  ${product.handle}  ${product.snapshot.title}  ${product.id}`)
      .join("\n")}${matches.length > 20 ? `\n  … ${matches.length - 20} more` : ""}`,
  );
}

function aiOptions(args: Args): { aiEnabled?: boolean } | undefined {
  if (args.ai && args.noAi) {
    throw new Error("Use only one of --ai or --no-ai");
  }
  if (args.ai) return { aiEnabled: true };
  if (args.noAi) return { aiEnabled: false };
  return undefined;
}

function labelFor(products: EngineProduct[], gid: string): string {
  const product = products.find((item) => item.id === gid);
  return product?.snapshot.title || product?.handle || gid;
}

function printEdges(
  edges: RelationshipEdge[],
  products: EngineProduct[],
  explain: boolean,
) {
  const accepted = edges.filter((edge) => edge.status === "accepted");
  for (const edge of accepted) {
    const line = `${labelFor(products, edge.sourceGid)} → ${labelFor(products, edge.targetGid)}  ${edge.type}  ${edge.relationshipScore.toFixed(2)}`;
    console.log(line);
    if (explain) {
      if (edge.evidence.length) console.log(`    evidence: ${edge.evidence.join("; ")}`);
      if (edge.conflicts.length) console.log(`    conflicts: ${edge.conflicts.join("; ")}`);
    }
  }
}

function printCompare(
  withoutAi: RelationshipEdge[],
  withAi: RelationshipEdge[],
  products: EngineProduct[],
  explain: boolean,
) {
  const keyOf = (edge: RelationshipEdge) => `${edge.sourceGid}\t${edge.targetGid}`;
  const accepted = (edges: RelationshipEdge[]) =>
    new Map(
      edges.filter((edge) => edge.status === "accepted").map((edge) => [keyOf(edge), edge]),
    );
  const left = accepted(withoutAi);
  const right = accepted(withAi);
  const keys = new Set([...left.keys(), ...right.keys()]);
  const grouped = new Map<string, string[]>();
  for (const key of keys) {
    const before = left.get(key);
    const after = right.get(key);
    if (before?.type === after?.type) continue;
    const sourceGid = (after ?? before)!.sourceGid;
    const targetGid = (after ?? before)!.targetGid;
    const change = `${labelFor(products, targetGid)}: ${before?.type ?? "—"} → ${after?.type ?? "—"}`;
    const lines = grouped.get(sourceGid) ?? [];
    lines.push(change);
    if (explain) {
      const edge = after ?? before;
      if (edge?.evidence.length) lines.push(`    evidence: ${edge.evidence.join("; ")}`);
      if (edge?.conflicts.length) lines.push(`    conflicts: ${edge.conflicts.join("; ")}`);
    }
    grouped.set(sourceGid, lines);
  }
  if (!grouped.size) {
    console.log("No relationship type changes between --no-ai and --ai.");
    return;
  }
  console.log(`Type changes (${grouped.size} source products):`);
  for (const [sourceGid, lines] of grouped) {
    console.log(`\n${labelFor(products, sourceGid)}`);
    for (const line of lines) console.log(`  ${line}`);
  }
}

function summarize(edges: RelationshipEdge[], label: string) {
  const accepted = edges.filter((edge) => edge.status === "accepted");
  const byType = new Map<string, number>();
  for (const edge of accepted) {
    byType.set(edge.type, (byType.get(edge.type) ?? 0) + 1);
  }
  console.log(
    `${label}: ${accepted.length.toLocaleString()} accepted / ${edges.length.toLocaleString()} scored`,
  );
  for (const [type, count] of [...byType.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${type.padEnd(18)} ${count}`);
  }
}

async function score(
  shop: string,
  products: EngineProduct[],
  sourceIds: string[] | undefined,
  settings: ReturnType<typeof parseRelatedSettings>,
  options?: { aiEnabled?: boolean },
) {
  const enriched = await applyAiAttributes(shop, products, options);
  const edges = generateRelationships(enriched, {
    sourceIds,
    rules: settings.advanced_rules,
  });
  return { products: enriched, edges };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.shopQuery) usage();

  const shop = await resolveShop(args.shopQuery);
  const settings = parseRelatedSettings(
    (await getShopSettings(shop)).features["related-products"],
  );
  const loaded = await loadEngineProducts(shop);
  if (!loaded.length) {
    throw new Error(`No local products for ${shop}. Run npm run db:pull-shop -- ${shop}`);
  }

  // Always recompute — this script exists to test engine/extraction changes
  // locally, so it must never fall back to whatever was already persisted in
  // ProductAttribute by an earlier run (that would silently mask exactly the
  // kind of extraction change this script is meant to exercise).
  const products = loaded.map((product) => ({
    ...product,
    attributes: extractAttributes(product.snapshot),
  }));

  const source = args.productQuery ? resolveProduct(products, args.productQuery) : null;
  const sourceIds = source ? [source.id] : undefined;
  const scope = source
    ? `source=${source.handle}`
    : `${products.length.toLocaleString()} products`;

  console.log(
    `Scoring ${shop} (${scope}, min_confidence=${settings.advanced_rules.min_confidence ?? 0})…`,
  );

  if (args.compare) {
    const off = await score(shop, products, sourceIds, settings, { aiEnabled: false });
    const on = await score(shop, products, sourceIds, settings, { aiEnabled: true });
    summarize(off.edges, "AI off");
    summarize(on.edges, "AI on");
    printCompare(off.edges, on.edges, on.products, args.explain);
    console.log("Compare mode did not write the database.");
    return;
  }

  const before = await prisma.relationship.count({ where: { shop } });
  const { products: enriched, edges } = await score(
    shop,
    products,
    sourceIds,
    settings,
    aiOptions(args),
  );
  summarize(edges, args.dryRun ? "Dry run" : "Scored");
  if (args.explain) printEdges(edges, enriched, true);

  if (args.dryRun) {
    console.log("Dry run: database not written.");
    return;
  }

  const bySource = new Map<string, RelationshipEdge[]>();
  for (const edge of edges) {
    const list = bySource.get(edge.sourceGid) ?? [];
    list.push(edge);
    bySource.set(edge.sourceGid, list);
  }

  const sources = sourceIds
    ? enriched.filter((product) => sourceIds.includes(product.id))
    : enriched;

  let done = 0;
  for (const product of sources) {
    await saveProfile(shop, product.id, product.attributes);
    await replaceAutoRelationships(shop, product.id, bySource.get(product.id) ?? []);
    done += 1;
    if (done === 1 || done === sources.length || done % 100 === 0) {
      const percent = Math.round((done / sources.length) * 100);
      process.stdout.write(
        `  ${done.toLocaleString()} / ${sources.length.toLocaleString()} (${percent}%)\r`,
      );
    }
  }
  process.stdout.write("\n");

  const after = await prisma.relationship.count({ where: { shop } });
  const accepted = await prisma.relationship.count({
    where: { shop, status: "accepted" },
  });
  console.log(
    `Relationships: ${before.toLocaleString()} → ${after.toLocaleString()} (${accepted.toLocaleString()} accepted)`,
  );
  console.log("Shopify was not contacted. Inspect results in /control/stores.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
