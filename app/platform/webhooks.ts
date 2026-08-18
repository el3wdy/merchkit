import { getShopSettings, isFeatureEnabled } from "./shop-settings";
import { enqueueWebhook } from "./jobs";
import { listFeatures } from "./features";
import type { AdminClient } from "./types";
import { assertServiceAllows, isFeatureOn } from "../control/service";
import { bumpUsage } from "../control/usage";

export async function dispatchWebhook(
  topic: string,
  payload: Record<string, unknown>,
  admin: AdminClient,
  shop: string,
): Promise<void> {
  try {
    await assertServiceAllows(shop, "webhooks");
  } catch {
    return;
  }
  if (!(await isFeatureOn(shop, "webhooks"))) return;

  const settings = await getShopSettings(shop);
  const normalized = topic.toUpperCase().replace(/\//g, "_");

  for (const feature of listFeatures()) {
    const matches = feature.webhookTopics.some(
      (candidate) => candidate.toUpperCase().replace(/\//g, "_") === normalized,
    );
    if (!matches) continue;
    if (!isFeatureEnabled(settings, feature.id)) continue;

    enqueueWebhook(shop, feature.id, async () => {
      await bumpUsage(shop, "webhook_events");
      return feature.onWebhook(normalized, payload, admin, shop);
    });
  }
}
