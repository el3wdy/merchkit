# Merchkit UI Redesign Plan

Two product surfaces. One design language. Zero code in this document.

---

## Surface A: `/control` -- Owner Console

A standalone React app (not embedded in Shopify). Uses CSS Modules, its own shell, and custom components. Must look and behave like Shopify Admin without depending on App Bridge or Polaris web components.

### Gate 0: Asset Stability

Before any visual work:

- Fix CSS module delivery so every `/control/*` route loads the hashed stylesheet in both dev and production.
- Eliminate React hydration mismatches caused by server/client locale, timezone, or number formatting differences.
- Pin all date/number/currency formatting to a deterministic locale constant (`en-US`, `UTC`).
- Verify that production builds serve the correct hashed CSS assets after deployment.

Nothing else ships until Gate 0 passes.

---

### A1. Shell

Model after Shopify Admin:

| Element | Spec |
|---|---|
| Top bar | Dark, compact, full viewport width |
| Sidebar | Light gray, collapsible drawer below tablet |
| Background | Soft gray application surface |
| Content | White surfaces, restrained borders and shadows |
| Search | Centered in top bar |
| Account menu | Right side -- staff name, role, log out. Replaces the permanent `Owner . Owner` text and standalone Logout button |
| Impersonation | Persistent banner directly below top bar |
| Typography | System/Inter font stack (not Shopify Sans) |

No branded gradients, colorful nav, oversized cards, or decorative animation.

### A2. Navigation

| Group | Item | Route |
|---|---|---|
| -- | Overview | `/control` |
| -- | Stores | `/control/stores` |
| Operations | Alerts | `/control/alerts` |
| Operations | Jobs | `/control/jobs` |
| Operations | Webhooks | `/control/webhooks` |
| Business | Plans | `/control/plans` |
| Business | Revenue | `/control/revenue` |
| Business | Usage | `/control/usage` |
| Access | Staff | `/control/staff` |
| Platform | Settings | `/control/settings` |
| Platform | Audit log | `/control/audit` |

**Consolidations:**

- `/control/errors` --> redirect to Jobs with `?view=failed`
- `/control/sync` --> redirect to Jobs with `?view=catalog-sync`
- `/control/features` --> subsection inside Settings
- Settings subsections never appear as separate sidebar items
- Nav visibility is capability-driven; server authorization remains authoritative

### A3. Global Page Contract

Every page follows this hierarchy:

1. Breadcrumb (only when deeper than one level)
2. Page title + short description
3. One primary action (when necessary)
4. Max three secondary header actions
5. Saved views/tabs (when relevant)
6. Filter/search toolbar
7. Main content (table or settings form)
8. Pagination or contextual footer

**Rules:**

- No eyebrow headings unless they provide real navigation context
- No decorative record counts beside titles
- No nested cards inside cards
- No permanent success banners -- use toast
- Warnings/errors requiring action use a banner
- Destructive actions require confirmation dialogs
- Long-running operations show progress and can be revisited
- Row actions belong in overflow menus
- Only the primary workflow gets a filled dark button

---

### A4. Page Specs

#### Overview (`/control`)

Purpose: "What needs attention, and what changed?"

- **Heading:** Overview
- **Banner:** Only when failures, suspended stores, unpaid subscriptions, or open alerts exist
- **Metrics (4 compact):** Active stores, Paying subscriptions, MRR, Operational failures
- **Filter bar:** Date range + business filters
- **Needs attention table:** Issue, Affected store, Severity, Age, Owner/status, Action
- **Recent activity table:** Event, Store, Actor, Result, Time
- **Secondary:** Subscription distribution, processing health summaries
- No seven-card metric wall

#### Stores Index (`/control/stores`)

Full-width resource index.

**Saved views:** All, Active, Trial, Past due, Suspended, Cancelled, Uninstalled

**Filters:** Search, Plan, Subscription status, Service status, Catalog health, Webhook health, Country, Last activity, Sort, Clear filters

**Table columns:**

| Column | Content |
|---|---|
| Store | Name, domain, country |
| Subscription | Status badge |
| Plan | Name |
| Service | Status badge |
| Products | Formatted count |
| Catalog | Health status |
| Webhooks | Health status |
| Last activity | Deterministic localized time |
| Actions | Overflow |

- Server pagination, URL-backed filters/sort/page
- Primary cell opens the store
- Mobile: structured list, not broken wide table
- Empty filters: "Clear filters"; empty system: operational explanation
- Bulk actions only if safe bulk operations exist

#### Store Detail (`/control/stores/:shop`)

**Reduce from 13 tabs to 6:**

| Tab | Absorbs |
|---|---|
| Overview | Status summary, merchant/install details, recent activity |
| Catalog | Products, relationships, catalog jobs, relationship processing |
| Operations | Sync, webhooks, jobs (saved views: All, Running, Failed, Webhooks, Sync) |
| Billing | Subscription, usage, trial dates, custom price, billing history |
| Settings | Service state, processing flags, feature overrides, limits, support fields |
| Activity | Notes timeline, audit events, staff actor/IP |

**Header:**
- Breadcrumb: Stores
- Store name + Shopify domain
- Badges: subscription, service, plan, health
- Primary: "Open as merchant" (permission-dependent)
- Secondary: "Open Shopify admin"
- Overflow: suspend/resume, maintenance, reinstall/repair

**Key patterns:**
- Billing changes open focused forms, not simultaneous editors
- Effective JSON is inside an Advanced diagnostic disclosure only
- Product ID batch operations use a modal, not permanent forms
- "Add note" is the primary action on Activity tab
- Critical stop/cancel actions require confirmation

#### Plans (`/control/plans`)

Plans are owner-managed resources, not merchant pricing cards.

**Index columns:**

| Column | Content |
|---|---|
| Plan | Name + handle |
| Price | Monthly + currency |
| Trial | Days |
| Products | Limit |
| Relationships | Limit |
| AI processing | Monthly limit |
| Subscribers | Active store count |
| Status | Available/inactive |
| Actions | Overflow |

Row click opens `/control/plans/:id`.

**Detail sections:** Basic info, Pricing/trial, Capacity limits, Processing limits, Features (grouped by capability), Support level, Availability, Assigned-store impact, Change history

**Requirements:**
- One Save action or Save Bar
- Warn before leaving with unsaved changes
- "Unlimited" is a checkbox/toggle per limit
- Show merchant count before material changes
- Disabling or reassigning requires confirmation
- Remove permanently expanded "Manage plan" editors

#### Alerts (`/control/alerts`)

Owner inbox pattern.

- **Saved views:** Open, Acknowledged, Resolved, All
- **Filters:** Severity, category, store, age
- **Columns:** Issue, Store, Severity, Opened, Owner, Status
- **Row actions:** Acknowledge, Resolve, Open source
- Bulk acknowledge/resolve only when safe

#### Jobs (`/control/jobs`)

- **Saved views:** All, Running, Failed, Catalog sync, Relationship builds, Maintenance
- **Columns:** Job, Store, Type, Status, Progress, Started, Duration, Result, Actions
- `/control/errors` redirects to Failed view
- `/control/sync` redirects to Catalog sync view

#### Webhooks (`/control/webhooks`)

- **Columns:** Topic, Store/resource, Processing status, Attempts, Received, Last error, Actions
- Failed payload/exception info in a detail drawer or page, not inline in the table

#### Revenue & Usage (`/control/revenue`, `/control/usage`)

Shared analytics shell with tabs: Revenue | Usage & cost

**Revenue:**
- Filters: date, plan, country, currency
- Metrics: MRR, paying stores, trial conversions, past-due amount
- Revenue by plan table
- Trend chart only with trustworthy historical data

**Usage:**
- AI processing, sync workload, relationship processing, cost totals
- Per-store table: plan allowance, actual, percentage, overage
- Warning states at thresholds
- No color-only chart meaning

#### Staff (`/control/staff`)

**Index columns:** Name, Email, Role, Status, Last active, MFA state (if available), Actions

"Add staff" opens a dialog or separate page -- no permanent creation form.

**Role detail:**
- Name + description
- Permissions grouped: Stores, Subscriptions, Operations, Billing & cost, Configuration, Staff & security
- Human-readable labels with consequence descriptions
- Permission counts
- Save action + unsaved-change protection
- Deactivation and sensitive permission elevation require confirmation

#### Settings (`/control/settings`)

Shopify-style local settings sidebar within the page:

**Sections:** General, Billing defaults, Processing, Health monitoring, AI & intelligence, Retention, Feature flags

Each section: constrained width, clear title/explanation, visible labels, helper text, inline validation, progressive disclosure for dangerous config, one shared Save Bar.

**Feature flags table:** Key, Description, Default state, Scope, Stores overridden, Last changed, Action

#### Audit Log (`/control/audit`)

- Full-width immutable table
- **Filters:** Actor, action, store, resource, date
- **Columns:** Time, Actor, Action, Target, Result, IP/context
- Row click opens structured before/after diff
- Sensitive values redacted
- No mutation actions

#### Global Search

Top bar search supports: Stores, Staff, Jobs, Webhooks, Alerts, Plans

Results grouped by resource type with concise metadata and direct navigation. `/control/search` remains the full-results fallback.

---

### A5. Button & Feedback Contract

| Purpose | Pattern |
|---|---|
| Main page task | One primary dark button |
| Supporting action | Secondary button |
| Navigation/low-risk | Tertiary or text button |
| 3+ actions | Overflow menu |
| Destructive action | Critical button after confirmation dialog |
| Successful mutation | Toast |
| Action-required problem | Banner |
| Field failure | Inline error |
| Background operation | Progress/status indicator |
| Unsaved form | Save Bar |

---

## Surface B: `/app` -- Merchant Panel (Shopify Embedded)

Runs inside Shopify Admin. Uses `s-*` Polaris web components, App Bridge APIs, and Shopify's host shell. No custom shell, sidebar, font, or brand palette.

### B1. Design Principles

- Shopify owns shell, nav, typography, colors, spacing, borders, elevation, light/dark
- Use native: `s-page`, `s-section`, `s-stack`, `s-grid`, `s-table`, `s-button`, `s-badge`, `s-banner`, `s-thumbnail`, `s-modal`, Save Bar API, Resource Picker API
- Custom CSS limited to unavoidable functional layout only
- Resource pages: full width. Settings/detail: constrained width
- One primary action per page, max three secondary
- Row actions: tertiary buttons or overflow menu
- Banners only when merchant must act
- Success = toast. Errors = banner with retry
- Every mutation: action-level loading, disabled duplicate submission, error recovery, preserved focus

### B2. Navigation

Six items in `s-app-nav`:

| Item | Route | Responsibility |
|---|---|---|
| Home | `/app` | Setup wizard, attention items, summary |
| Products | `/app/review` | Review and manage relationships |
| Catalog | `/app/sync` | Shopify catalog sync |
| Activity | `/app/activity` | Jobs, rebuilds, webhook processing |
| Settings | `/app/related-products` | Matching, exclusions, publishing |
| Help | `/app/help` | Support and troubleshooting hub |

**Redirects:** `/app/webhooks` --> `/app/activity?tab=webhooks`, `/app/metafields` --> `/app/related-products`

No in-page navigation buttons. Tabs only for content beneath a stable header (e.g., Activity --> Jobs | Webhooks).

### B3. Page Specs

#### Home -- Setup (`/app`, incomplete)

- **Heading:** Set up Merchkit
- One setup guide section (not card collection)
- Checklist: Sync catalog --> Configure rules --> Generate relationships --> Publish data
- Only current step expanded; completed steps collapse to checkmarked rows
- One primary CTA per step
- Banner only when blocked, stalled, or failed

#### Home -- Active (`/app`, post-setup)

- **Heading:** Overview
- **Primary action:** contextual -- "Review products", "Generate relationships", or "Retry"
- **Summary:** Shopify products, Products with relationships, Published relationships, Catalog status
- **Automation table:** Process, Status, Last run, Next scheduled, Action
- Plan/account info is low-priority aside, not a dashboard card

#### Products Index (`/app/review`)

`s-section padding="none"` with native `s-table`.

**Filters:** Search, Shopify status, Relationship state, Automation state, Product type, Vendor

**Columns:**

| Column | Content |
|---|---|
| Product | `s-thumbnail` + title + vendor/type |
| Shopify status | Active, draft, archived |
| Relationships | Count |
| Automation | Automatic, locked, excluded |
| Last generated | Deterministic time |
| Actions | Overflow |

- URL-backed search/filters/sort/pagination
- Server pagination (25-50 per page)
- Native loading state, prev/next pagination
- Mobile: `listSlot` representation
- Empty catalog: "Sync catalog" CTA
- Empty filtered: "Clear filters"
- No permanent informational banners
- Bulk selection only with real bulk actions

#### Product Detail (`/app/review/:id`)

**Header:**
- Breadcrumb: Products
- Product title
- Primary: "Generate matches" or "Retry"
- Secondary: "Open in Shopify"
- Overflow: Lock/unlock, regenerate, reset exclusions

**Layout:** Main column (related products table) + aside (current product info)

**Related products table:**

| Column | Content |
|---|---|
| Product | Thumbnail + title + vendor |
| Relationship | Similar, complementary, accessory |
| Source | Automatic or manual |
| Match | Score + evidence |
| State | Active, locked, excluded |
| Actions | Overflow |

**Row actions:** Keep, Lock, Change type, Remove (confirm), Never suggest again (confirm)

Badges are static indicators, never clickable. "Add product" uses Resource Picker API, not pasted GIDs (manual GID only in Advanced fallback). Excluded/skipped suggestions go in a secondary disclosure table.

**Empty state:** Explanation + "Generate matches" primary + "Add product" secondary

#### Settings (`/app/related-products`)

Configuration only -- no rebuild controls or operational logs.

**Sections:** General, Generation limits, Matching signals, Exclusions, Publishing, Advanced

- Shopify Settings template pattern
- Save Bar API for unsaved changes
- No permanent page-header Save button
- Advanced scoring weights behind progressive disclosure
- Visible labels, helper text, inline validation
- Collection exclusions use Shopify selection controls, not comma-separated handles
- Metafield definitions: compact table with state + overflow actions
- "Repair definitions" is secondary; "Remove definition" requires critical confirmation modal

#### Catalog (`/app/sync`)

- Primary: "Sync catalog"
- Secondary: "Sync recent changes"
- "Stop"/"Resume" only when applicable
- Banner only for running, failed, paused, or action-required states
- **Sync history table:** Mode, Status, Started, Duration, Products changed, Result/action
- Raw logs in diagnostic disclosure or modal, not permanent textarea

#### Activity (`/app/activity`)

Unified operational page. **Tabs:** Jobs | Webhooks

**Jobs table:** Operation, Scope, Status, Progress, Started, Duration, Result

**Webhook table:** Topic, Resource, Status, Retries, Received, Error

Both: filters, server pagination, loading states, mobile list mappings.

"Clear queued" in page overflow menu with critical confirmation modal.

#### Help (`/app/help`)

Short support hub replacing documentation wall:

- Quick start
- How matching works
- Storefront publishing
- Troubleshooting
- Contact/support

Disclosures for detail. Error states link to relevant Help anchors.

### B4. Feedback Matrix

| Situation | Pattern |
|---|---|
| Save/action succeeded | Toast |
| Field invalid | Inline field error |
| Merchant must act | Banner |
| Background task running | Status/progress section |
| No resources | Empty state with one CTA |
| Destructive action | `s-modal` confirmation + critical button |
| Table loading | Table loading state |
| Permission missing | Explanation + recovery |
| Unexpected failure | Banner with retry + support link |

---

## Implementation Phases

### Phase 1: Stability

- **Gate 0:** Fix CSS asset delivery for `/control`
- Eliminate hydration mismatches (deterministic formatting)
- Preserve all server actions, authorization, deep links, form intents, Shopify API behavior
- Verify Polaris/App Bridge component compatibility

### Phase 2: Shell & Navigation

- `/control`: Dark top bar, light sidebar, account menu, impersonation banner, mobile drawer, capability-driven nav
- `/app`: Six-item `s-app-nav`, backward-compatible route redirects
- Both: establish page-width, header, action, badge, banner, spacing contracts
- Remove duplicated nav and routine Refresh actions

### Phase 3: Shared UI Patterns

- `/control`: Page headers, buttons, badges, banners, confirmation dialogs, forms, tables, filters, saved views, pagination, empty/loading/error states
- `/app`: Table, product-cell, status, empty-state, error-state, confirmation, action-menu, deterministic formatting patterns (all native Polaris, no custom component system)

### Phase 4: Core Pages

- `/control`: Overview, Stores index, Store detail (6 tabs), Alerts, Jobs, Webhooks
- `/app`: Products index, Product detail with Resource Picker and row action menus, responsive table/list

### Phase 5: Configuration & Operations

- `/control`: Plans, Revenue, Usage
- `/app`: Settings with Save Bar, Catalog, Activity (consolidated jobs + webhooks)
- Move logs and destructive actions behind disclosures/confirmations

### Phase 6: Home & Support

- `/control`: Staff, roles, Platform settings, Feature flags, Audit log, Search
- `/app`: Progressive setup checklist, compact overview, contextual Help hub

### Phase 7: QA

- Browsers: Safari, Chrome
- Widths: 375, 768, 1024, 1440
- Keyboard navigation and focus flow
- Screen reader labels and ARIA
- All states: loading, empty, filtered-empty, warning, failure, success, permission-denied
- `/control`: role/capability matrix, impersonation entry/exit
- `/app`: compare Products and Settings against Shopify Admin equivalents
- Zero hydration warnings, no blank iframe states, no duplicate submissions, no broken history, no lost filters
- Production asset and cache smoke testing
- Deploy only after visual approval

---

## Definition of Done

### `/control`

- Never renders raw unstyled HTML
- Shell visually belongs to the same product family as Shopify Admin
- Every resource collection uses a consistent table pattern
- No permanent form walls or nested card grids
- One clear primary action per page
- No duplicated navigation or operational pages
- Destructive operations are confirmed and audited
- Filters and pagination survive refresh/back
- Tables usable on Safari and mobile
- All server actions, permissions, audit behavior, and URLs remain functional

### `/app`

- No custom Shopify imitation shell
- No pasted Product IDs in normal workflow
- No routine success banners
- No nested card walls
- One unmistakable primary action per page
- Every resource collection: native table on desktop, list on mobile
- Every destructive action confirmed
- Every form protects unsaved changes
- All backend capabilities and permissions intact
- Zero React hydration errors
- Feels like another Shopify Admin area, not a website embedded inside Shopify
