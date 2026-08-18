import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import {
  Badge,
  Banner,
  BlockStack,
  Card,
  DescriptionList,
  InlineGrid,
  Layout,
  Page,
  Text,
} from "@shopify/polaris";
import { requireStaff } from "../control/auth.server";
import { loadAccount } from "../control/accounts";
import { storeHref } from "../control/store-urls";
import { catalogMetrics } from "../features/related-products/local-review.server";
import { latestJobRun } from "../platform/jobs";
import {
  formatNumber,
  useFormatStamp,
  subscriptionBadge,
  webhookHealthBadge,
} from "../control/polaris";
import { ControlRouteError } from "../control/polaris/RouteError";
import { MetricCard } from "../control/store-detail/MetricCard";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const staff = await requireStaff(request, "can_impersonate_store");
  const shop = decodeURIComponent(params.shop ?? "");
  if (staff.impersonatingShop !== shop) {
    throw new Response("Start impersonation from the store page first", {
      status: 403,
    });
  }
  const account = await loadAccount(shop);
  if (!account) throw new Response("Store not found", { status: 404 });
  const [metrics, rebuild, catalog] = await Promise.all([
    catalogMetrics(shop),
    latestJobRun(shop, "related-products"),
    latestJobRun(shop, "catalog-sync"),
  ]);
  return { staff, account, metrics, rebuild, catalog };
};

export default function ImpersonatePage() {
  const formatStamp = useFormatStamp();
  const { staff, account, metrics, rebuild, catalog } =
    useLoaderData<typeof loader>();

  return (
    <Page fullWidth
      backAction={{ content: "Store detail", url: storeHref(account.id) }}
      title={account.name || account.shop}
      subtitle={account.shop}
      titleMetadata={
        <>
          <Badge>{account.planName ?? "No plan"}</Badge>{" "}
          <Badge {...subscriptionBadge(account.subscriptionStatus)} />
        </>
      }
    >
      <Layout>
        <Layout.Section>
          <BlockStack gap="400">
            <Banner tone="warning" title="You are in a Merchkit support session">
              <p>
                Signed in as {staff.email}, viewing {account.shop}. This session is
                recorded in the audit log. Exit from the banner at the top of the page
                when you are done.
              </p>
            </Banner>

            <InlineGrid columns={{ xs: 1, sm: 2, md: 3 }} gap="300">
              <MetricCard label="Products" value={formatNumber(metrics.products)} />
              <MetricCard
                label="Relationships"
                value={formatNumber(metrics.relationships)}
              />
              <MetricCard
                label="Webhook health"
                value={webhookHealthBadge(metrics.webhookHealth).children}
                badge={<Badge {...webhookHealthBadge(metrics.webhookHealth)} />}
              />
            </InlineGrid>

            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Recent processing
                </Text>
                <DescriptionList
                  items={[
                    {
                      term: "Last catalog sync",
                      description: formatStamp(catalog?.finishedAt ?? null),
                    },
                    {
                      term: "Last relationship rebuild",
                      description: formatStamp(rebuild?.finishedAt ?? null),
                    },
                  ]}
                />
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
      </Layout>
    </Page>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
