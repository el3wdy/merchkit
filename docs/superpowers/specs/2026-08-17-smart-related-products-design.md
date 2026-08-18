# Smart related-product classification (taxonomy + optional AI)

Date: 2026-08-17
Scope: `app/features/related-products/*` (the relationship-scoring engine), plus a local dev CLI
(`scripts/rebuild-shop-local.ts`). Live merchant: `gulfstorekw.myshopify.com`.

## Problem

The engine misclassifies accessory relationships. Reported symptom: an iPhone product recommends
other iPhones instead of cases/covers; a watch should recommend straps but nothing enforces that
relationship generally.

Root cause, found by reading the code:

- `snapshot.category` — Shopify's own Standard Product Taxonomy path for the product (e.g.
  `Electronics > Communications > Telephony > Mobile Phone Accessories > Mobile Phone Cases`) —
  is already fetched by `catalog-map.ts:198` and turned into an `ExtractedAttribute` by
  `extract.ts`, but **no downstream code reads it**. `classify.ts`, `compatibility.ts`, and
  `candidates.ts` never consult it.
- Instead, `inferRole()` in `intelligence/extract.ts` decides core-vs-accessory from a 14-word
  English keyword list (`ACCESSORY_HINTS = ["case", "cover", "charger", ...]`) matched against the
  product's own title/type/handle text. A product whose accessory-ness isn't spelled out in that
  exact English vocabulary — including anything titled in Arabic — is classified `"core"`, the
  same as the phone itself, and then matched against other phones as `"similar"`/`"alternative"`.
- Device/model detection (`extractFromText`) is hardcoded to an iPhone-only regex plus three other
  families (printer, camera, bottle). Watches, and everything else, get no family signal at all,
  so `compatibility.ts` has nothing to link a specific strap to a specific watch.

## Decision: taxonomy is the deterministic baseline; AI is an optional, capped fallback

Two tiers, chosen and confirmed with the merchant:

1. **Taxonomy (always on, free, synchronous).** Shopify's taxonomy category is a fixed,
   Shopify-maintained vocabulary, not merchant text — every store's "Mobile Phone Cases" category
   is the same string regardless of what the merchant typed in the product title. Using it
   decouples classification from the storefront's language entirely, which free-text keyword
   matching can't do.
2. **AI (optional, capped, never blocking).** Only invoked when taxonomy + text heuristics leave a
   product's role or device family genuinely undetermined. Gated behind two existing, previously
   unused switches: `PlatformSettings.aiProvider` (platform-wide kill switch, currently `"none"`)
   and the per-shop `ai_enrichment` feature flag (already resolved via `resolvedFeatures()`, already
   has a UI in the store Settings tab). If either is off, or the call fails for any reason, or the
   shop's monthly AI usage limit is reached, enrichment silently no-ops — the pipeline runs on
   taxonomy alone and nothing breaks or throws.

Rejected: AI-only classification (cost scales with full catalog, ignores a free signal Shopify
already provides) and taxonomy-only (confirmed by merchant as insufficient — some products won't
have a clean taxonomy category, and those need a fallback).

## Architecture

### New: `app/features/related-products/intelligence/taxonomy.ts`

Pure functions over `ProductSnapshot.category` (the `fullName` path string already being
fetched). No I/O, no dependency on anything else in the engine.

```ts
export type TaxonomySignal = {
  role: "core" | "accessory" | "pack" | null;
  deviceFamily: string | null;
};

export function taxonomySegments(categoryFullName: string): string[];
// Splits "A > B > C" into ["A", "B", "C"], trimmed, empty-safe.

export function taxonomySignal(categoryFullName: string): TaxonomySignal;
// role: "accessory" if any segment matches an accessory-vocabulary pattern
//   (Accessories, Cases, Covers, Straps, Bands, Chargers, Cables, Mounts, Stands,
//   Protectors, Adapters, Lenses, Ink, Toner, Cartridges — Shopify's own segment
//   names, matched case-insensitively).
// deviceFamily: the segment immediately preceding an "Accessories" segment, if any
//   (e.g. ".. > Mobile Phone Accessories > Mobile Phone Cases" -> family "Mobile Phone").
//   null when no such structure is present.
// role: null when no segment matches (taxonomy defers to the text heuristic already
//   in extract.ts, unchanged).

export function taxonomyDistance(a: string, b: string): number;
// 0..1. Counts shared leading segments between two category paths, normalized by the
// longer path's segment count. Identical paths -> 1. No shared root segment -> 0.
// Used as a general-purpose "how related are these two categories" signal, replacing
// the exact-match-only `productType === productType` check for cases where Shopify's
// taxonomy agrees but the merchant's free-text productType field doesn't.
```

### `intelligence/extract.ts` changes

- `inferRole(snapshot)`: try `taxonomySignal(snapshot.category).role` first (confidence 0.85,
  source `"taxonomy"`); fall back to the existing `ACCESSORY_HINTS` text match (confidence 0.6,
  unchanged) only when taxonomy gives no signal. No existing passing case regresses — this is
  strictly additive coverage.
- After the existing `extractFromText` device/family detection, if no `device_family` was found,
  fall back to `taxonomySignal(snapshot.category).deviceFamily`, confidence 0.8.
- `extractAttributes()`'s public signature and return shape (`ExtractedAttribute[]`) do not
  change. Existing callers (`catalog.ts`, `sync.ts`, `webhook-process.ts`, `store.ts`'s fallback
  path) need no changes for this tier.

### New: `app/features/related-products/intelligence/ai-enrich.ts`

```ts
export async function enrichWithAI(
  shop: string,
  snapshot: ProductSnapshot,
  baseAttributes: ExtractedAttribute[],
  options?: { forceEnabled?: boolean },
): Promise<ExtractedAttribute[]>;
```

Behavior, in order:

1. If `attributeValue(baseAttributes, "role")` is already non-null AND (`device_family` is set OR
   the role is `"core"` with no accessory ambiguity) — i.e. taxonomy/text already produced a
   confident classification — return `[]` immediately. This is the cost control: AI only runs for
   genuinely ambiguous products.
2. If `options?.forceEnabled` is `true` or `false` (explicitly provided — used by the CLI's
   `--ai`/`--no-ai` flags), skip straight to step 5 (if `true`) or return `[]` (if `false`),
   bypassing steps 3–4 entirely. This is a per-invocation override for local testing; it never
   applies to normal ingestion (`catalog.ts`/`sync.ts`/`webhook-process.ts` call this with no
   `options`, so they always go through the real platform/shop resolution below).
3. Load `loadPlatformSettings()`; if `aiProvider !== "anthropic"` (currently only supported
   provider), return `[]`.
4. Load `resolvedFeatures(shop)`; if `ai_enrichment !== true`, return `[]`.
5. Check monthly usage: `usageValue(shop, "ai_enrichment")` against
   `loadAccount(shop).limits.aiProcessingLimit` (mirrors the existing pattern in
   `assertPlanAllowsRebuild`). If at or over limit, return `[]` — no error. (Skipped when
   `forceEnabled: true` came from the CLI — a local dry run against a pulled-down snapshot should
   not be capped by the live shop's metered usage.)
6. Call Anthropic (`claude-haiku-4-5`, chosen for cost/latency — this is a small structured
   classification task, not one needing a frontier model) with a tool-use / structured-output
   schema:
   - Input: title, description (truncated to ~500 chars), productType, category, tags.
   - Output schema: `{ role: "core" | "accessory" | "pack", device_family: string | null,
     compatible_with: string[] }`.
7. On any error (network, timeout, malformed response, rate limit) — catch inside this function,
   log, return `[]`. **This function must never throw.** That is the literal mechanism behind "AI
   can be turned off and everything keeps working": every caller treats its result as pure
   addition, never a dependency.
8. On success: map the result to `ExtractedAttribute[]` with `source: "ai"`, confidence `0.75`.
   Call `bumpUsage(shop, "ai_enrichment", 1, costCents)` with a fixed per-call cost estimate,
   unless `forceEnabled: true` came from the CLI (a local dry run must not bump the live shop's
   metered usage counter).

### Attribute precedence: a real bug to avoid, not a detail

`attributeValue()` in `extract.ts` resolves conflicts with `.find()` — first matching entry in
array order wins. It does **not** compare confidence. `extractAttributes()`'s internal `push()`
helper only dedupes within its own call (keeping the higher-confidence entry per attribute name);
it never sees attributes computed elsewhere. If `enrichWithAI`'s result were simply concatenated
onto `extractAttributes()`'s result, an AI-derived `role` could silently outrank or lose to a
taxonomy-derived `role` depending on array order alone — not confidence, not correctness.

Fix: export `push()`'s precedence logic from `extract.ts` as a standalone function and run the
merged list through it once, at the point where taxonomy and AI attributes are combined:

```ts
// intelligence/extract.ts — new export, extracted from the existing internal push() logic
export function dedupeAttributes(attributes: ExtractedAttribute[]): ExtractedAttribute[];
// For every attribute name except "compatible_models" (multi-value, kept as-is), keeps only the
// highest-confidence entry. Order-independent — this is what makes the 0.85/0.75/0.6 confidence
// tiers (taxonomy/AI/text) actually meaningful instead of an unenforced comment.
```

### Call-site changes (`catalog.ts`, `sync.ts`, `webhook-process.ts`)

Each currently does roughly:

```ts
const attributes = extractAttributes(snapshot);
await saveProfile(shop, gid, attributes);
```

Becomes:

```ts
const attributes = extractAttributes(snapshot);
const aiAttributes = await enrichWithAI(shop, snapshot, attributes).catch(() => []);
await saveProfile(shop, gid, dedupeAttributes([...attributes, ...aiAttributes]));
```

The synchronous fallback path in `store.ts:280` (`loadEngineProducts`, used inside the scoring
loop) is **not** changed — it must stay synchronous and taxonomy-only. AI enrichment only ever
runs from the three ingestion call sites above, never from inside `generateRelationships`'s
per-candidate loop, so a rebuild over a large catalog can't trigger unbounded concurrent AI calls.

### `engine/rank.ts` change

`relevanceScore()` gains one additional term: `taxonomyDistance(source.snapshot.category,
target.snapshot.category) * 0.15`, replacing none of the existing terms — same-collection,
same-vendor, same-type, same-device-family, matching-tag all stay exactly as they are. This is
additive precision, not a rewrite of the scoring model.

`classify.ts` and `compatibility.ts` need **no changes** — they already read whatever is present
under the `"role"`, `"device_family"`, `"model"`, `"compatible_models"`, `"connector"` attribute
keys, agnostic to whether taxonomy, text, or AI produced the value.

### Plan limit enforcement

New function in `app/control/service.ts`, mirroring `assertPlanAllowsRebuild`:

```ts
export async function aiEnrichmentAllowed(shop: string): Promise<boolean>;
// Returns false (not throws) when the shop's monthly ai_enrichment usage count
// has reached account.limits.aiProcessingLimit. Unlimited when the limit is null/-1
// (existing isUnlimited() convention).
```

Called from step 4 of `enrichWithAI` above. Deliberately returns a boolean rather than throwing —
unlike `assertPlanAllowsRebuild` (which blocks an entire staff-initiated action and should surface
an error), a per-product AI skip during a webhook or sync must never fail the request.

### New dependency

`@anthropic-ai/sdk` added to `package.json`. New required env var `ANTHROPIC_API_KEY`, read only
inside `ai-enrich.ts`; its absence must not crash the app at boot — `enrichWithAI` checks for it
and treats a missing key the same as `aiProvider === "none"` (silent no-op).

### Settings UI (small, optional polish)

`app/routes/control.settings.tsx` already has `aiProvider`/`aiModel` as free-text `TextField`s.
Change `aiProvider` to a `Select` with options `None (disabled)` / `Anthropic Claude` so staff
can't typo a provider name that silently disables AI. `ai_enrichment` per-shop toggle already has
a working UI (the feature-override `ChoiceList` grid built during the Polaris migration) — no
change needed there.

## Rebuild CLI: `scripts/rebuild-shop-local.ts`

New flags, parsed the same way `pull-shop-db.mjs` already parses its own (`--flag` set +
positional shop query):

| Flag | Behavior |
| --- | --- |
| `--no-ai` | Force AI off for this run, regardless of platform/shop settings. |
| `--ai` | Force AI on for this run, regardless of platform/shop settings (still respects the API key being present and the usage limit). |
| `--compare` | Run scoring twice against the same local snapshot — once with AI forced off, once forced on — without writing either result to the database. Prints a diff: relationships whose `type` changed between the two runs, grouped by product. |
| `--product=<handle-or-gid>` | Restrict scoring to a single product (resolved the same way `resolveShop` resolves shop queries — exact match, else unique substring match, else list ambiguous matches and exit). |
| `--explain` | For each written relationship, also print the `evidence`/`conflicts` arrays already present on `RelationshipEdge` — currently computed but never printed by this script. |
| `--dry-run` | Score and print the summary, but skip `replaceAutoRelationships` — no database write. Same flag name and meaning as `pull-shop-db.mjs --dry-run`, for consistency. |

Implementation: `generateRelationships()` in `engine/pipeline.ts` gains an `aiEnabled?: boolean`
option that flows into a new pre-pass — before scoring, the script (or, later, the `/control`
rebuild action) computes AI attributes per product by calling `enrichWithAI(shop, snapshot,
attributes, { forceEnabled: aiEnabled })` and merges them into each `EngineProduct.attributes`
(via `dedupeAttributes`, see above) before calling `scorePair`. Passing `aiEnabled` explicitly
bypasses the normal platform/shop resolution for that run only, per `enrichWithAI` step 2 —
`--ai` forces it on for a shop that has AI disabled in production, `--no-ai` forces it off for a
shop that has AI enabled, and omitting both flags falls through to the real platform/shop
settings, exactly like normal ingestion does. `--compare` calls the pre-pass twice — once with
`aiEnabled: false`, once with `aiEnabled: true` — scores both, and diffs `RelationshipEdge[]` by
`(sourceGid, targetGid) -> type`.

This override plumbing is shared, not CLI-only: the same `aiEnabled` option is available to the
`/control` "Rebuild" action in `store-actions.ts` for a future staff-facing toggle. Adding that
UI control is out of scope for this spec (no staff-facing request for it) — only the shared
pipeline option is built now, so adding the UI later is a small, additive change.

## Error handling

- `enrichWithAI` never throws (see above) — this is the core guarantee behind "disable AI and
  everything still works."
- Missing `ANTHROPIC_API_KEY` behaves identically to `aiProvider === "none"`.
- A malformed/unparseable AI response is treated as a failure (return `[]`), not a partial result.
- `taxonomy.ts` functions are pure and total — an empty or malformed `category` string returns
  `{ role: null, deviceFamily: null }` / distance `0`, never throws.

## Testing

- `tests/related-products/taxonomy.test.ts` (new): table-driven tests for `taxonomySignal` and
  `taxonomyDistance` against real Shopify taxonomy path strings (Mobile Phones vs. Mobile Phone
  Cases vs. Mobile Phone Chargers; Watches vs. Watch Bands; two unrelated top-level categories;
  empty string; single-segment string).
- `tests/related-products/ai-enrich.test.ts` (new): mocks the Anthropic SDK client (no real
  network calls in CI). Cases: platform AI off → `[]`; shop feature off → `[]`; usage limit
  reached → `[]`; already-confident base attributes → `[]` without calling the mock client at all
  (asserts the client was never invoked — proves the cost-control skip); SDK throws → `[]`,
  no error propagates; successful call → attributes mapped with `source: "ai"` and usage bumped.
- `tests/related-products/classify.test.ts` (existing — extend, do not replace): add cases proving
  an Arabic-titled product with an English Shopify taxonomy category of "Mobile Phone Cases"
  classifies as `"accessory"` against a phone in the same family, without AI and without any
  keyword match on the product's own (Arabic) title.
- Manual verification: `npm run db:pull-shop -- gulfstorekw.myshopify.com`, then
  `npm run db:rebuild-shop -- gulfstorekw.myshopify.com --compare --explain` against the real
  catalog snapshot, inspected before any change is pushed to production.

## What does not change

- `app/features/related-products/score.ts` (the simpler, settings-weighted collection/tag scorer)
  is untouched — it's a separate, simpler mode and out of scope here.
- `classify.ts`'s branching structure, `compatibility.ts`'s connector/model-matching logic, and
  `pipeline.ts`'s per-type selection limits are unchanged.
- No Prisma schema changes — `ProductAttribute` already has the `source`/`confidence` columns this
  design needs (`"taxonomy"` and `"ai"` are just new values for the existing `source` string
  column).
