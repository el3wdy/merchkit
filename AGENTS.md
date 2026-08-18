# Shopify app development

This app is scaffolded from a Shopify app template. See the README for framework-specific details.

Use the [Shopify AI Toolkit](https://shopify.dev/docs/apps/build/ai-toolkit) for all Shopify API and platform work. If missing, install it in the agent host per that page (or `npx skills add Shopify/shopify-ai-toolkit --list` for skill-compatible hosts) — do not add tooling to this repo.

## Validate before finish

Do not treat code as done, and do not tell the user to deploy, until a fresh `npm run build` has passed after the last edit. `npm run typecheck` does not catch React Router “Server-only module referenced by client” errors. Client UI must not import modules that import `db.server`, `*.server.ts`, or `app/platform/jobs.ts` — put display helpers in a client-safe file instead. Run relevant tests plus `npm run build`.
