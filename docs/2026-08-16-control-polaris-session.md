# Control dashboard Polaris session — 16 Aug 2026

What landed in the last working session: finish the `/control` Polaris React migration, get it building on the VPS, and polish the remaining store-detail / job / webhook screens.

Live: https://kit.gulfstore.com/control

## Scope

`/control` is the standalone staff console on our domain. It must look and behave like Shopify Admin, using Polaris React (`@shopify/polaris@^13.9.5`), not a custom design system.

Out of scope (unchanged):

- `/app/*` — embedded merchant panel; already Polaris **web components** + App Bridge
- Public install / marketing pages (`/`, `auth.login`)

Backend, APIs, auth, Prisma models, Shopify integration, and capability checks were reused. No role-name checks (`admin` / `owner` / `staff`). UI gates on capabilities such as `can_view_stores`, `can_run_sync`, `can_manage_config`.

## What was already in place before this session

Claude had already migrated most of `/control` to Polaris:

- Shared layer in `app/control/polaris/` (provider, badges, toasts, confirm modal, skeletons, empty/error/permission states)
- App shell: `Frame`, `TopBar`, `Navigation`, impersonation banner
- Overview, Stores index, store detail tabs, Jobs index + detail, Webhooks index + detail, Alerts, Audit, Search, Revenue, Usage, Staff, Settings, Plans, Impersonate, Login
- Deleted legacy `app/control/ui.tsx` and `app/control/control.module.css`

Last Claude note before this session: Overview tab typechecked; remaining store-detail tabs and job/webhook detail pages still being checked.

## What this session did

### 1. Unblocked production

The first live deploy failed:

```
Rollup failed to resolve import "@shopify/polaris"
```

`package.json` had Polaris, but the VPS never ran `npm ci`. Redeployed with:

```bash
./scripts/deploy-live.sh --deps
```

Build succeeded, PM2 restarted `merchkit`, and `/control/login` now serves Polaris CSS (`control-*.css`) with `Polaris-*` markup. No leftover CSS-module classes.

### 2. Finished remaining Polaris gaps

| Change | Why |
| --- | --- |
| Shopify empty-state illustration on every `EmptyState` | Blank `image=""` looked unfinished |
| Job / webhook **Page** header actions as Polaris descriptors | Retry / stop / resume / refresh sit in the page header; confirmation still uses `Modal` |
| Shared `CodeBlock` for job logs, webhook payloads, limit JSON | Replaced ad-hoc `<pre style=…>` |
| Operations tab: human job labels + capability-correct Retry | Catalog-sync retry needs `can_run_sync`, not `can_run_rebuild` |
| Feature overrides without permission → `PermissionDenied` | That is not an empty resource |
| `HydrateFallback` skeleton on the control layout | Loading state matches Polaris, not a generic spinner |
| Webhook detail links via Polaris `Link` | Same client navigation as the rest of the console |

### 3. Verified

- `npm run typecheck` — pass
- `npm test` — 53 tests pass
- `npm run lint` — no errors (pre-existing duplicate-import warnings elsewhere)
- Production build on the VPS — pass
- Live login HTML contains Polaris classes, not `control.module.css`

## Dashboard structure (as shipped)

Side nav (capability-filtered):

- Overview
- Stores
- Operations: Alerts, Jobs, Webhooks
- Business: Plans, Revenue, Usage
- Access: Staff
- Platform: Settings, Audit log

**Not** separate nav items: Trials, Subscriptions, Suspended Stores. Those are saved views / filters on Stores.

Stores index: search, filters, sorting, plan/subscription/trial/sync status, pagination, bulk + row actions, `IndexTable`.

Store detail tabs: Overview, Catalog, Operations, Billing, Settings, Activity. Status badges (Active, Trial, Suspended, Expired, Connected, etc.). Primary / secondary / overflow actions.

Jobs: index filters (status, type, store, sort, pagination) + detail (execution, timestamps, collapsed log, retry/stop/resume).

Webhooks: inbound Shopify events (no outbound endpoint / last-response columns in the schema). Index and detail show topic, store, receiving route, status, received time, retries, error, payload behind a disclosure, delivery history for the same topic.

## Honest limits (unchanged)

- Polaris React is in maintenance mode at Shopify; it is still the only complete option for a standalone Admin-like shell without App Bridge.
- Webhook “endpoint” and “last response” were not invented. `WebhookEvent` is inbound.
- Empty-state art is Shopify’s CDN illustration used in Polaris examples.

## After deploy

Hard-refresh Safari once (Option-Command-R) so hashed `/assets` update.

Do **not** use `prisma db push --force-reset`. Default deploy does not run `npm ci`; use `./scripts/deploy-live.sh --deps` when `package.json` changes.

Design spec: `docs/superpowers/specs/2026-08-16-control-polaris-migration-design.md`
