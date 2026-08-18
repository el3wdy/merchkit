# Merchkit

Store-agnostic Shopify merchandising app. Features plug into a shared shell (auth, webhooks, jobs, metafields). Related products is the first feature.

Any shop can install it. There is no merchant-specific branding in the app.

## Production deploy

Live: https://kit.gulfstore.com  
Full steps: [DEPLOY.md](./DEPLOY.md)

```bash
cd apps/merchkit
./scripts/deploy-live.sh
```

## Control center

Internal staff UI: `/control`  
Default local login: `owner@merchkit.local` / `merchkit-control`  
Override with `CONTROL_STAFF_EMAIL` and `CONTROL_STAFF_PASSWORD`.

## Local development

```bash
cd apps/merchkit
shopify app dev
```

### Work on a live shop's results locally

Pull one shop's catalog from production SQLite into `prisma/dev.sqlite`. Session tokens are never copied, and publish is turned off on the local copy so scoring cannot write metafields to Shopify.

```bash
npm run db:pull-shop -- --list
npm run db:pull-control
npm run db:pull-live -- gulfstorekw.myshopify.com
npm run db:rebuild-shop -- gulfstorekw.myshopify.com --compare --explain
```

`db:pull-control` copies production `/control` into local SQLite: settings, plans, staff/roles, every store account, feature overrides, and `ANTHROPIC_API_KEY` if local `.env` does not already have one. No catalog download.

`db:pull-live -- <shop>` does the same, plus that shop's catalog. Session tokens and Shopify app secrets are never copied. Publish stays off locally so scoring cannot write metafields to Shopify.

Catalog-only (no Control settings): `npm run db:pull-shop -- gulfstorekw.myshopify.com`.

Inspect the copy in `/control/stores` (`owner@merchkit.local` / `merchkit-control`). Re-run `db:rebuild-shop` after engine changes. Do not deploy until the local results look right.

Install on a development store, open Related products, save settings, then Rebuild. The app writes:

- Product `custom.related_products` (`list.product_reference`)
- Collection `custom.related_collections` (`list.collection_reference`)

Themes read those metafields. Optional merchant overrides:

- `custom.primary_collection`
- `custom.related_products_locked`
- `custom.related_collections_locked`

## Add a feature

1. Copy `app/features/_example/` to `app/features/your-feature/`
2. Implement the `Feature` contract (`id`, `nav`, metafield definitions, webhooks, `onInstall` / `onWebhook` / `onRebuild`)
3. Register it in `app/features/index.ts`:

```ts
import { yourFeature } from "./your-feature";
registerFeature(yourFeature);
```

Do not put business rules in `app/platform`.

## Related products scoring

Default weights:

- +10 same primary collection (override metafield, else smallest eligible collection)
- +5 each additional shared collection
- +4 same product type
- +3 same vendor
- +2 each matching important tag
- +2 similar price (±25%)
- -100 out of stock

Excluded collection handles default to `all` and `frontpage`.
