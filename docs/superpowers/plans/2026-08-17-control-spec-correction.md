# Control Migration Spec Correction — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this
> plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Correct two inaccuracies in the already-shipped Polaris migration design spec — an
overstated claim about Polaris web components' capabilities, and a page inventory that no longer
matches the routes that were actually built — so the spec is a truthful record of what exists and
why.

**Architecture:** No code changes. This plan edits one file,
`docs/superpowers/specs/2026-08-16-control-polaris-migration-design.md`, in place. The `/control`
Polaris migration itself is complete and verified (typecheck, lint, 63/63 tests, production build,
22-route SSR smoke test, browser QA) — nothing here touches `app/`.

**Tech Stack:** Markdown only.

## Global Constraints

- Every factual claim about Polaris web components must be traceable to a specific
  shopify-dev-mcp or Context7 doc snippet fetched during this conversation — no restating the
  original (partially wrong) claim from memory.
- Do not change the spec's Decision (Polaris React for the shell) — only the reasoning behind it.
  The corrected facts still support that decision; they just support it more narrowly and more
  accurately.
- The page inventory table must match `ls app/routes/ | grep control` exactly — no aspirational or
  stale entries.

---

### Task 1: Correct the web-components capability claim

**Files:**
- Modify: `docs/superpowers/specs/2026-08-16-control-polaris-migration-design.md:16-35`

**Interfaces:** None — documentation only.

- [ ] **Step 1: Replace the "Decision" section**

Find this exact block (current lines 16–35):

```markdown
## Decision: Polaris React v13, not Polaris web components

The app already contains both worlds:

- `/app/*` — embedded in Shopify Admin, already uses Polaris **web components** (`s-page`,
  `s-badge`, …) via App Bridge. Correct for that surface. **Out of scope.**
- `/control/*` — standalone on our own domain. App Bridge is not available, so `s-*` components
  and `s-app-nav` cannot render.

Polaris web components also do not provide an app shell (no frame, side navigation, or top bar),
an index-filters experience, saved views, bulk actions, action lists, tabs, or skeleton loaders.
The brief explicitly names `FormLayout`, `BlockStack`, `InlineStack`, `RadioButton`, `ActionList`,
`Tabs`, `Modal`, `Popover`, `IndexTable` — those are Polaris **React** component names, several
with no web-component equivalent.

So: `@shopify/polaris@^13.9.5` (React 18 peer, matching the project's React 18.3.1).

**Known trade-off, stated plainly:** Shopify has put Polaris React into maintenance mode; its
forward investment is in web components for embedded surfaces. For a standalone external admin
it remains the only complete, supported option, and it is the only one that satisfies the brief.
```

Replace it with:

```markdown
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
```

- [ ] **Step 2: Re-read the replaced section**

Open the file and confirm the "Decision" heading now reads "Decision: Polaris React v13, not
Polaris web components" followed immediately by the "What Polaris web components actually can
and can't do here" subheading — no leftover text from the old version above or below the
replacement.

- [ ] **Step 3: Commit**

```bash
git add docs/superpowers/specs/2026-08-16-control-polaris-migration-design.md
git commit -m "docs: correct Polaris web-components capability claims in migration spec"
```

---

### Task 2: Reconcile the page inventory with the routes that shipped

**Files:**
- Modify: `docs/superpowers/specs/2026-08-16-control-polaris-migration-design.md` (the "Page
  inventory" section — location shifts after Task 1's edit; search for the `### Page inventory`
  heading).

**Interfaces:** None — documentation only.

- [ ] **Step 1: Confirm the actual route list**

Run: `ls app/routes/ | grep control | sort`

Expected output (29 files):

```
control._index.tsx
control.alerts.tsx
control.audit.tsx
control.errors.tsx
control.features.tsx
control.impersonate.$shop.tsx
control.jobs.$id.tsx
control.jobs._index.tsx
control.jobs.tsx
control.login.tsx
control.logout.tsx
control.plans.$id.tsx
control.plans._index.tsx
control.plans.tsx
control.revenue.tsx
control.search.tsx
control.settings.tsx
control.staff.$id.tsx
control.staff._index.tsx
control.staff.roles.$id.tsx
control.staff.roles._index.tsx
control.staff.tsx
control.stores.$id.tsx
control.stores._index.tsx
control.stores.tsx
control.sync.tsx
control.tsx
control.usage.tsx
control.webhooks.$id.tsx
control.webhooks._index.tsx
control.webhooks.tsx
```

If the output differs, stop and reconcile against reality before continuing — the table must
describe what exists, not what this plan expects.

- [ ] **Step 2: Replace the "Page inventory" section**

Find this exact block:

```markdown
### Page inventory

Existing routes to migrate:

| Route | Pattern |
| --- | --- |
| `control._index` | Overview: `Page` → attention `Banner` → metric `Card`s → filter `Form` → `IndexTable`s |
| `control.stores._index` | `IndexFilters` (saved views, search, plan/service/status/country filters, sort) + `IndexTable` + bulk actions + row actions + `Pagination` |
| `control.stores.$id` | `Page` with breadcrumb, primary/secondary/overflow actions, `Tabs`, `Layout`, `Card` sections |
| `control.jobs` | `IndexFilters` + `IndexTable`, row links to job detail |
| `control.webhooks` | `IndexFilters` + `IndexTable`, row links to webhook detail |
| `control.alerts` | `IndexTable` with acknowledge/resolve row actions |
| `control.plans` | `Page` + per-plan `Card` + `FormLayout` |
| `control.revenue`, `control.usage` | `Page` + `Tabs` + metric `Card`s + `DataTable`/`IndexTable` |
| `control.staff` | `IndexTable` for staff, `Card`+`FormLayout` for invite, `ChoiceList` for role capabilities |
| `control.settings` | Sectioned `Page` (`Layout.AnnotatedSection`) with grouped `FormLayout`s and help text |
| `control.audit`, `control.search` | `IndexTable` + empty/no-results states |
| `control.impersonate.$shop` | Interstitial `Page` + `Card` |
| `control.login` | `Page` + `Card` + `FormLayout` + error `Banner` |

New routes (backend data and actions already exist):

- `control.jobs.$id` — job detail: status, timestamps, duration, cursor/progress, `log` output
  collapsed behind a disclosure, error message, retry/stop/resume actions via the existing
  `handleStoreAction` intents (`retry_job`, `stop_job`, `resume_job`).
- `control.webhooks.$id` — webhook detail: topic, store, status, received/processed times,
  `retryCount`, `changedFields`, error, and the raw `payload` behind a disclosure.
```

Replace it with:

```markdown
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
```

- [ ] **Step 3: Verify every route file has a table entry**

Cross-check the "Route file(s)" column against the Task 2 Step 1 output. Every one of the 29
files must appear in the table except `control.errors.tsx`, `control.features.tsx`,
`control.sync.tsx`, `control.logout.tsx` (redirect-only or POST-only routes with no page to
describe) — confirm those four really are redirect/action-only by checking they contain no
`export default function`:

Run: `grep -L "export default function" app/routes/control.errors.tsx app/routes/control.features.tsx app/routes/control.sync.tsx app/routes/control.logout.tsx`

Expected: all four filenames printed (none has a default export).

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/specs/2026-08-16-control-polaris-migration-design.md
git commit -m "docs: reconcile spec page inventory with shipped control routes"
```

---

## Self-Review

**Spec coverage:** Task 1 corrects the two verified-wrong claims (standalone rendering,
index-table capability) identified in conversation; it does not touch the parts of the Decision
section that were already accurate (App Bridge chrome dependency, the final choice of Polaris
React). Task 2 brings the page inventory table to parity with `ls app/routes/`. No other section
of the spec (Shared Polaris layer, Permissions, States, Execution, Verification) was found to be
inaccurate during this conversation, so no task touches them.

**Placeholder scan:** Both tasks contain the exact replacement markdown to paste in, not
descriptions of what to write — no TBD/TODO markers.

**Type consistency:** N/A — no code, no function signatures.
