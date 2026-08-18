import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  deleteManagedDefinition,
  recordManagedMetafields,
} from "../platform/metafield-lifecycle";
import { ensureMetafieldDefinitions } from "../platform/metafields";
import { relatedMetafieldDefinitions } from "../features/related-products/definitions";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  throw redirect("/app/related-products");
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "ensure") {
    await ensureMetafieldDefinitions(admin, relatedMetafieldDefinitions);
    await recordManagedMetafields(session.shop);
    return { ok: true, message: "Metafield definitions are installed" };
  }
  if (intent === "delete") {
    await deleteManagedDefinition(
      admin,
      session.shop,
      String(form.get("definitionId") ?? ""),
      String(form.get("namespace") ?? ""),
      String(form.get("key") ?? ""),
      String(form.get("ownerType") ?? "PRODUCT"),
      form.get("deleteValues") === "on",
    );
    return { ok: true, message: "Deleted Merchkit metafield" };
  }
  return { ok: false, message: "Unknown action" };
};

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
