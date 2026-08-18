# Control dashboard → Polaris migration

Date: 2026-08-16
Scope: `/control/*` (the external staff console at `kit.gulfstore.com/control`), plus the two
other non-embedded pages served from our own domain.

## Problem

`/control` is a complete merchant-management console built on a hand-rolled design system:
1,828 lines of `app/control/control.module.css` plus `app/control/ui.tsx` (custom `Stat`,
`HealthBadge`, `StatusBadge`, `Flash`, `ConfirmForm`, `TabLink`, `Pagination`). It works, but it
is an independent design system — exactly what the brief forbids. Every page must be rebuilt on
Shopify Polaris components and Shopify Admin UX patterns while keeping the existing loaders,
actions, Prisma models, capability checks, and business logic untouched.

## Decision: Polaris React v13, not Polaris web components

### What Polaris web components actually can and can't do here

Two claims needed checking against the docs rather than assumed, since getting this wrong would
mean recommending a real design-system split without cause.

**They can render standalone.** Polaris web components are not gated to Shopify's iframe. Per
shopify.dev: *"You can also manually add Polaris in any framework by adding [a] script tag to
your app's HTML head"* and *"they work with any framework or vanilla JavaScript, just like you
would a `<div>` or `<span>`."* Loaded from `cdn.shopify.com/shopifycloud/polaris.js`, `<s-page>`,
`<s-badge>`, `<s-table>`, `<s-modal>`, etc. render with no App Bridge session and no Shopify
authentication. An earlier version of this spec claimed otherwise — that was wrong.

**They can do more than plain content, too.** There is a documented "Index table" composition —
search, sortable columns, bulk selection, and bulk actions, built from `<s-table>` plus a
`slot="filters"` grid and `clickDelegate` on rows. An earlier version of this spec claimed web
components have "no index-filters experience... bulk actions" — also wrong; that pattern exists.

**What they genuinely cannot do standalone: the persistent app shell.** Side navigation and the
top bar are not Polaris components — they're *App Bridge* web components, and the docs are
explicit about the distinction: *"App Bridge web components control parts of the Shopify admin
that surround it [your app's iframe]... apps in App Home use Shopify's App Bridge JavaScript SDK
[to] interact with other Shopify admin components outside this iframe."* `NavMenu` and `TitleBar`
don't render their own chrome; they render *into* Shopify admin's chrome, around your iframe. The
Toast API and the save bar are the same: App Bridge APIs, not Polaris components.

`/control` has no iframe inside Shopify admin and no App Bridge session — staff sign in with an
internal password login, not Shopify OAuth. There is no admin chrome for `NavMenu`/`TitleBar` to
attach to. This is the real, load-bearing gap — not a general incapability of web components to
render outside Shopify.

### The decision, on the corrected reasoning

The app already contains both worlds:

- `/app/*` — embedded in Shopify Admin, already uses Polaris **web components** (`s-page`,
  `s-badge`, …) via App Bridge, including `s-app-nav` (App Bridge chrome). Correct for that
  surface. **Out of scope.**
- `/control/*` — standalone on our own domain, no App Bridge session. The page-content web
  components would render fine here; the app-shell ones (`s-app-nav`-equivalent navigation, a top
  bar with search and a user menu, `ContextualSaveBar`, `Toast`) would not, because they depend on
  Shopify admin's own surrounding chrome, which does not exist outside Shopify's platform.

`/control` needs one persistent shell — side navigation across ~20 sections, a top bar with global
search and a user menu, toast feedback, confirmation modals — reused on every page. Polaris React
provides that shell (`Frame`, `Navigation`, `TopBar`, `Toast`, `Modal`) as ordinary React
components with no Shopify session dependency. Building that shell by hand on top of standalone
web components — while using Polaris React's `Tabs`, `IndexFilters`, `Layout.AnnotatedSection`,
and grouped `ChoiceList` permission matrices for content the brief explicitly calls for — would
mean maintaining two component systems for one console. That is worse than the "independent
design system" problem this migration exists to fix.

So: `@shopify/polaris@^13.9.5` (React 18 peer, matching the project's React 18.3.1) for the whole
console — shell and content both — so the app stays on one design system rather than two.

**Known trade-off, stated precisely:** per the `polaris-react` repository's own README, *"The
Shopify Polaris React library is deprecated and no longer accepting contributions or feature
requests. Developers are encouraged to adopt Polaris Web Components for new development."*
Existing apps can keep using it without immediate issue, and Shopify ships
`@shopify/polaris-migrator` to help move between major versions. For a standalone external admin
whose app shell has no supported web-component equivalent, Polaris React remains the only
complete option that satisfies the brief — but it is a closed-for-new-development library, and
that should factor into any multi-year investment decision here.

## Architecture

### Shared Polaris layer — `app/control/polaris/`

Built first because every page depends on it.

| Module | Replaces | Purpose |
| --- | --- | --- |
| `provider.tsx` | — | `AppProvider` with `en` translations and a `linkComponent` bridging Polaris links to React Router `<Link>` so client navigation works everywhere. |
| `status.ts` | `ui.tsx` `HealthBadge` / `StatusBadge` / `labelFor` | Single source mapping domain statuses (subscription, service, health, job, webhook, alert) → Polaris `Badge` `tone`/`progress` + human label. |
| `toast.tsx` | `ui.tsx` `Flash` | Toast context over `Frame`; action results surface as Polaris toasts instead of inline divs. |
| `ConfirmAction.tsx` | `ui.tsx` `ConfirmForm` | Polaris `Modal` confirmation for destructive actions, preserving the existing `confirm` form field the server actions already validate. |
| `skeletons.tsx` | — | `SkeletonPage`, `SkeletonBodyText`, `SkeletonDisplayText` compositions for index and detail routes. |
| `states.tsx` | inline `emptyState` divs | `EmptyState` (no data), no-search-results, `Banner` error, and permission-denied states. |
| `RouteError.tsx` | — | Shared `ErrorBoundary` rendering a Polaris error page for 403/404/500. |

Formatting keeps using the existing `app/format.ts`.

### Shell — `app/routes/control.tsx`

`AppProvider` → `Frame` with:
- `topBar`: Polaris `TopBar` — navigation toggle, global `TopBar.SearchField` posting to
  `/control/search`, `TopBar.UserMenu` with staff name/role/email and log out.
- `navigation`: Polaris `Navigation` built from the **existing** `NAV` array with the **existing**
  `hasCapability` filter. No role-name checks anywhere.
- Impersonation `Banner` (tone `warning`) with an "Exit impersonation" action.
- Toast host.

`control.login.tsx` renders outside `Frame` (Polaris `Page` + `Card` + `FormLayout`).

Polaris CSS is imported inside the `/control` route tree so Vite scopes it to that chunk and it
never touches the public install page.

### Page inventory

`flatRoutes()` nests on dots, so any route with a `$id` child (jobs, webhooks, plans, staff, staff
roles) needed its plain page split into a pass-through `Outlet` layout plus a `._index` route —
otherwise the layout file would run its index query on every detail-page load. This mirrors the
pattern `control.stores.tsx` / `control.stores._index.tsx` already used before this migration
started.

| Route file(s) | Pattern |
| --- | --- |
| `control._index` | Overview: `Page` → attention `Banner` → metric `Card`s → filter `Form` → `IndexTable`s |
| `control.stores.tsx` (layout) + `control.stores._index` | `IndexFilters` (saved views, search, plan/service/status/country filters, sort) + `IndexTable` + bulk actions + row actions + `Pagination` |
| `control.stores.$id` | `Page` with breadcrumb, primary/secondary/overflow actions, `Tabs`, `Layout`, `Card` sections |
| `control.jobs.tsx` (layout) + `control.jobs._index` | `IndexFilters` + `IndexTable`, row links to job detail |
| `control.jobs.$id` | Job detail: status, timestamps, duration, cursor/progress, `log` output collapsed behind a disclosure, error message, retry/stop/resume actions via the existing `handleStoreAction` intents (`retry_job`, `stop_job`, `resume_job`) |
| `control.webhooks.tsx` (layout) + `control.webhooks._index` | `IndexFilters` + `IndexTable`, row links to webhook detail |
| `control.webhooks.$id` | Webhook detail: topic, store, status, received/processed times, `retryCount`, `changedFields`, error, delivery history for the same store+topic, and the raw `payload` behind a disclosure |
| `control.alerts` | `IndexTable` with acknowledge/resolve row actions |
| `control.plans.tsx` (layout) + `control.plans._index` | `IndexTable` of plans with price/trial/status |
| `control.plans.$id` | Plan detail: `Layout.AnnotatedSection`s for pricing, limits, and included capabilities, each with a `FormLayout` and help text |
| `control.revenue`, `control.usage` | `Page` + shared `analytics-tabs.tsx` (`Tabs`) + metric `Card`s + `IndexTable` breakdown |
| `control.staff.tsx` (layout) + `control.staff._index` | `IndexTable` of staff, "Add user" as a `Modal` off the page's primary action |
| `control.staff.$id` | Staff member detail |
| `control.staff.roles._index` | `IndexTable` of roles |
| `control.staff.roles.$id` | Role detail: capabilities grouped into collapsible, searchable `ChoiceList` sections by category (Stores, Billing, Operations, Platform) — a permission matrix, not a flat checkbox list |
| `control.settings` | Sectioned `Page` (`Layout.AnnotatedSection`) with grouped `FormLayout`s and help text |
| `control.audit`, `control.search` | `IndexTable` / `ResourceList` + empty/no-results states |
| `control.impersonate.$shop` | Interstitial `Page` + `Card` |
| `control.login` | `Page` + `Card` + `FormLayout` + error `Banner` |

Unchanged: everything under `/app/*` (embedded, already Polaris web components), all loaders,
actions, Prisma models, `app/control/*.ts` business logic, `app/platform/*`, `app/features/*`.

### Scope correction: the public install surface stays as it is

The original plan listed `app/routes/_index` and `app/routes/auth.login` for migration. Reading
them changed that call. Together they are one **public marketing and install surface** — hero,
how-it-works timeline, Liquid code samples, feature cards, CTA band — sharing
`app/routes/_index/styles.module.css`. Polaris is an admin design system; it has no vocabulary
for a marketing landing page, and Shopify's own app listing pages are not built with it.
Converting these would make them worse, and converting only `auth.login` would split one coherent
surface across two design languages.

The brief's target — "the merchant-management interface" — is `/control`. These two routes are
left alone deliberately, not skipped.

### Honest gaps in the brief

`WebhookEvent` records **inbound** Shopify webhooks this app receives; there are no
outbound-delivery `endpoint` / `last response` columns in the schema. The webhook index will show
topic, store, receiving route (derived from topic), status, received time, retry count, and the
processing error — which is the real equivalent — rather than inventing fields.

### Permissions

Every page keeps its current `requireStaff(request, "<capability>")` loader guard. UI visibility
is driven by `staff.capabilities` + `hasCapability` only. No role-name checks are introduced.
Actions the staff member lacks capability for are not rendered; loaders continue to be the
enforcement point.

### States

Each route gets: loading (Polaris skeletons via `HydrateFallback`/navigation state), empty,
no-search-results, error `Banner`, success toast, disabled controls during submission, and a
permission-denied path through the shared `ErrorBoundary`.

## Execution

Wave 0 (blocking, sequential): install Polaris, verify build, build the shared layer, rewrite the
shell and login.

Wave 1 (parallel): Stores index · Store detail · Jobs + job detail · Webhooks + webhook detail.

Wave 2 (parallel): Overview/Alerts/Audit/Search · Plans/Revenue/Usage · Staff/Settings ·
Impersonate + public pages.

Wave 3 (QA): typecheck, lint, `vitest run`, production build, delete `control.module.css` and the
legacy `ui.tsx` primitives, then a browser pass over every route.

## Verification

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` all pass.
- `grep` shows no remaining imports of `control.module.css` or the legacy `ui.tsx` primitives.
- Every `/control` route renders in the browser with Polaris markup, correct empty states, and
  usable layout at desktop and 768px.
- Existing vitest suites (server logic) stay green — this migration touches presentation only.
