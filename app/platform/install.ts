import { listFeatures } from "./features";
import { ensureMetafieldDefinitions } from "./metafields";
import { getShopSettings, saveShopSettings } from "./shop-settings";
import type { AdminClient } from "./types";
import { assertInstallationAllowed, ensureShopAccount } from "../control/accounts";
import { loadShopSnapshot } from "./shop-snapshot";

export async function runInstall(admin: AdminClient, shop: string): Promise<void> {
  console.error("[merchkit] runInstall start", shop);
  await assertInstallationAllowed(shop);
  const snapshot = await loadShopSnapshot(admin, shop);
  await ensureShopAccount(shop, {
    name: snapshot.name,
    email: snapshot.email,
    country: snapshot.country,
    currency: snapshot.currencyCode,
    shopifyStoreGid: snapshot.storeGid,
    storeUrl: snapshot.storeUrl,
  });
  const settings = await getShopSettings(shop);

  for (const feature of listFeatures()) {
    console.error("[merchkit] installing feature", feature.id);
    await ensureMetafieldDefinitions(admin, feature.metafieldDefinitions);
    if (!settings.features[feature.id]) {
      settings.features[feature.id] = { enabled: true };
    }
    await feature.onInstall(admin, shop);
  }

  await saveShopSettings(shop, settings);
  console.error("[merchkit] runInstall done", shop);
}
