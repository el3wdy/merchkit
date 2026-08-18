import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { acceptCatalogWebhook } from "../platform/webhook-events";
import { processStoredWebhook } from "../features/related-products/webhook-process";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { topic, shop, session, payload, admin, webhookId } =
    await authenticate.webhook(request);

  await acceptCatalogWebhook({
    shop,
    topic: String(topic),
    webhookId: webhookId || `${shop}:${Date.now()}`,
    payload: (payload ?? {}) as Record<string, unknown>,
    process:
      session && admin
        ? (eventId) => processStoredWebhook(admin, shop, eventId)
        : undefined,
  });

  return new Response();
};
