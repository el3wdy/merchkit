import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import {
  BlockStack,
  Box,
  Button,
  Card,
  DescriptionList,
  IndexTable,
  InlineGrid,
  Page,
  Text,
} from "@shopify/polaris";
import { requireStaff } from "../control/auth.server";
import { billingAnalytics } from "../control/billing";
import { AnalyticsTabs } from "../control/analytics-tabs";
import {
  formatMoneyAmount,
  formatNumber,
  ResourceEmptyState,
} from "../control/polaris";
import { MetricCard } from "../control/store-detail/MetricCard";
import { ControlRouteError } from "../control/polaris/RouteError";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireStaff(request, "can_view_billing");
  return billingAnalytics();
};

export default function RevenuePage() {
  const data = useLoaderData<typeof loader>();

  const share = (mrr: number) =>
    data.mrr > 0 ? `${Math.round((mrr / data.mrr) * 100)}%` : "—";

  return (
    <Page
      title="Revenue"
      fullWidth
    >
      <BlockStack gap="400">
        <AnalyticsTabs current="revenue" />

        <InlineGrid columns={{ xs: 1, sm: 2, md: 4 }} gap="300">
          <MetricCard
            label="MRR"
            value={formatMoneyAmount(data.mrr)}
            detail="Active and past-due subscriptions"
          />
          <MetricCard
            label="New MRR"
            value={formatMoneyAmount(data.newMrr)}
            detail="From stores installed this month"
          />
          <MetricCard
            label="Churned MRR"
            value={formatMoneyAmount(data.churnedMrr)}
            detail="Revenue lost to cancellations"
          />
          <MetricCard
            label="Subscriptions"
            value={formatNumber(data.activeSubscriptions)}
            detail="Paying stores, including past due"
          />
        </InlineGrid>

        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              More detail
            </Text>
            <DescriptionList
              items={[
                { term: "ARR", description: formatMoneyAmount(data.arr) },
                {
                  term: "Expansion MRR",
                  description: formatMoneyAmount(data.expansionMrr),
                },
                {
                  term: "Contraction MRR",
                  description: formatMoneyAmount(data.contractionMrr),
                },
                { term: "Trials", description: formatNumber(data.trials) },
                {
                  term: "Trial conversion",
                  description: `${Math.round(data.trialConversion * 100)}%`,
                },
                {
                  term: "Cancelled",
                  description: formatNumber(data.cancelledStores),
                },
              ]}
            />
          </BlockStack>
        </Card>

        <Card padding="0">
          <Box padding="400" paddingBlockEnd="300">
            <BlockStack gap="100">
              <Text as="h2" variant="headingMd">
                Revenue by plan
              </Text>
              <Text as="p" variant="bodySm" tone="subdued">
                Counts exclude internal and test stores. A store contributes its
                custom price when one is set, otherwise the plan price.
              </Text>
            </BlockStack>
          </Box>
          <IndexTable
            resourceName={{ singular: "plan", plural: "plans" }}
            itemCount={data.byPlan.length}
            selectable={false}
            emptyState={
              <ResourceEmptyState
                heading="No plans configured"
                action={{ content: "Create a plan", url: "/control/plans" }}
              >
                Revenue is grouped by subscription plan. Once a plan exists and
                stores are assigned to it, the breakdown appears here.
              </ResourceEmptyState>
            }
            lastColumnSticky
            headings={[
              { title: "Plan" },
              { title: "Stores", alignment: "end" },
              { title: "MRR", alignment: "end" },
              { title: "Share of MRR", alignment: "end" },
            ]}
          >
            {data.byPlan.map((row, index) => (
              <IndexTable.Row id={row.id} key={row.id} position={index}>
                <IndexTable.Cell>
                  <Button
                    variant="plain"
                    url={`/control/plans/${row.id}`}
                    dataPrimaryLink
                  >
                    {row.name}
                  </Button>
                  <Text as="p" variant="bodySm" tone="subdued">
                    {row.handle}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" variant="bodyMd" numeric alignment="end">
                    {formatNumber(row.stores)}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" variant="bodyMd" numeric alignment="end">
                    {formatMoneyAmount(row.mrr)}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" variant="bodySm" numeric alignment="end" tone="subdued">
                    {share(row.mrr)}
                  </Text>
                </IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        </Card>
      </BlockStack>
    </Page>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
