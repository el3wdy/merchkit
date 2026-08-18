import type { Config } from "@react-router/dev/config";

export default {
  // App Bridge patches window.fetch inside the admin iframe. Lazy discovery
  // then fails with "Failed to fetch" on /__manifest during client navigations.
  routeDiscovery: { mode: "initial" },
  allowedActionOrigins: [
    "kit.gulfstore.com",
    "admin.shopify.com",
    "*.myshopify.com",
  ],
} satisfies Config;
