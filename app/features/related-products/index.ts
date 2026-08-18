import type { Feature } from "../../platform/types";
import { relatedMetafieldDefinitions } from "./definitions";
import { handleRelatedWebhook, rebuildRelated } from "./sync";
import { recordManagedMetafields } from "../../platform/metafield-lifecycle";
import { getShopSyncState } from "./store";
import { startRebuild } from "../../platform/jobs";
import { durableAdmin } from "../../platform/durable-admin";

export const relatedProductsFeature: Feature = {
  id: "related-products",
  name: "Related products",
  nav: { label: "Related products", path: "/app/related-products" },
  metafieldDefinitions: relatedMetafieldDefinitions,
  webhookTopics: [
    "PRODUCTS_CREATE",
    "PRODUCTS_UPDATE",
    "PRODUCTS_DELETE",
    "COLLECTIONS_CREATE",
    "COLLECTIONS_UPDATE",
    "COLLECTIONS_DELETE",
  ],
  async onInstall(_admin, shop) {
    await recordManagedMetafields(shop);
    const state = await getShopSyncState(shop);
    if (state.initialSyncStatus === "pending") {
      await startRebuild(shop, "related-products", (jobId, signal) =>
        rebuildRelated(durableAdmin(shop), shop, jobId, signal),
        "Generating relationships from the local catalog, then publishing metafields to Shopify…",
      );
    }
  },
  onWebhook: handleRelatedWebhook,
  onRebuild: rebuildRelated,
};
