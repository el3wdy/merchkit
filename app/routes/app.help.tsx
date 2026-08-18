import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useState } from "react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  return null;
};

const TOPICS = [
  {
    id: "quick-start",
    title: "Quick start",
    body: "Sync the catalog, generate relationships, then confirm a live product page. Merchkit writes matches onto each product as metafields. The theme already reads custom.related_products.",
  },
  {
    id: "matching",
    title: "How matching works",
    body: "Merchkit copies a local catalog, infers product roles, then scores candidates that share a collection, type, or model. Accessory and Compatible pairs must match connectors and models. Locked products and locked links are skipped on rebuild.",
  },
  {
    id: "publishing",
    title: "Storefront publishing",
    body: "Related items appear from metafields on the product, not from a live Merchkit request. custom.related_products is the combined list. merchkit.accessories and merchkit.similar are optional extra rails.",
  },
  {
    id: "troubleshooting",
    title: "Troubleshooting",
    body: "No products: sync the catalog. Products with no matches: generate relationships. Storefront empty after a finished build: confirm the theme uses custom.related_products, then refresh the product page. Draft products are copied but not published.",
  },
  {
    id: "support",
    title: "Contact / support",
    body: "Share the catalog copy log from Catalog → Diagnostics if a sync fails or looks stuck. Activity shows job history and webhook processing.",
  },
] as const;

export default function HelpPage() {
  const [open, setOpen] = useState<string>("quick-start");
  return (
    <s-page heading="Help" inlineSize="base">
      <s-section>
        <s-box padding="base" background="subdued" borderRadius="base">
          <s-grid gridTemplateColumns="1fr auto" gap="base" alignItems="center">
            <s-grid gap="small-200">
              <s-heading>Get your storefront ready</s-heading>
              <s-paragraph>
                Sync your catalog, generate matches, and confirm a product page
                in Shopify.
              </s-paragraph>
            </s-grid>
            <s-button variant="primary" href="/app/sync">
              Open catalog
            </s-button>
          </s-grid>
        </s-box>
      </s-section>

      <s-section heading="Guides">
        <s-box border="base" borderRadius="base" background="base">
          {TOPICS.map((topic, index) => (
            <s-box key={topic.id}>
              {index > 0 ? <s-divider /> : null}
              <s-box padding="small">
                <s-grid
                  gridTemplateColumns="1fr auto"
                  gap="base"
                  alignItems="start"
                >
                  <s-stack direction="block" gap="small-200">
                    <s-heading>{topic.title}</s-heading>
                    {open === topic.id ? (
                      <s-box
                        padding="base"
                        background="subdued"
                        borderRadius="base"
                      >
                        <s-paragraph>{topic.body}</s-paragraph>
                      </s-box>
                    ) : null}
                  </s-stack>
                  <s-button
                    variant="tertiary"
                    type="button"
                    icon={open === topic.id ? "chevron-up" : "chevron-down"}
                    accessibilityLabel={`Toggle ${topic.title}`}
                    onClick={() => setOpen(open === topic.id ? "" : topic.id)}
                  />
                </s-grid>
              </s-box>
            </s-box>
          ))}
        </s-box>
      </s-section>

      <s-section heading="Common destinations">
        <s-button-group gap="base" accessibilityLabel="Common destinations">
          <s-button href="/app/sync">Catalog</s-button>
          <s-button href="/app/review">Products</s-button>
          <s-button href="/app/activity">Activity</s-button>
          <s-button href="/app/related-products">Settings</s-button>
        </s-button-group>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
