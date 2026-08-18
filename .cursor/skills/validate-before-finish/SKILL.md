---
name: validate-before-finish
description: >-
  Merchkit gate before finishing code. Use after any app/control/platform/route
  change, before claiming done or telling the user to deploy. Typecheck does
  not catch React Router client/server import errors; run npm run build
  (react-router build) plus relevant tests.
---

# Validate before finish (Merchkit)

Do not finish a code change until a fresh `npm run build` has passed in this turn.

## Why

Deploy runs `react-router build` on the VPS. `npm run typecheck` does **not** catch:

```
[commonjs--resolver] Server-only module referenced by client
'../db.server' imported by 'app/platform/jobs.ts'
```

That happens when a **client** component (route default export, Control tab, Polaris UI) imports a module that eventually imports `db.server`, `*.server.ts`, Prisma, or other server-only code.

## Before saying done

Run, in this turn, after the last edit:

1. Tests for what changed (`npx vitest run <files>`).
2. `npm run build` (this is the deploy gate).

If build fails, fix it. Do not tell the user to re-run `./scripts/deploy-live.sh` on a broken client graph.

## Client-safe vs server-only

| Client may import | Client must not import |
|---|---|
| Pure helpers (strings, labels, formatters) | `app/db.server.ts` |
| `app/platform/job-copy.ts` and similar | `app/platform/jobs.ts` (Prisma, queues) |
| Polar is / UI modules | `*.server.ts`, Shopify auth, Control auth |

If a route UI needs a helper from a server file, extract the helper into a module with **no** server imports.

## Not sufficient

- `npm run typecheck` alone
- Tests alone
- A build from an earlier turn after more edits
