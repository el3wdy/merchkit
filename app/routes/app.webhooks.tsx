import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { clearQueuedWebhooks } from "../platform/webhook-events";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  throw redirect("/app/activity?tab=webhooks");
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "clear_queued") {
    const removed = await clearQueuedWebhooks(session.shop);
    return {
      ok: true,
      message: removed ? `Cleared ${removed} queued events` : "Queue was already empty",
    };
  }
  return { ok: false, message: "Unknown action" };
};

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
