import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import {
  BlockStack,
  Box,
  Card,
  IndexTable,
  InlineGrid,
  Link as PolarisLink,
  Page,
  Text,
} from "@shopify/polaris";
import prisma from "../db.server";
import { requireStaff } from "../control/auth.server";
import { storeIdMap } from "../control/accounts";
import { storeHrefForShop } from "../control/store-urls";
import { hasCapability } from "../control/capabilities";
import { currentPeriod, platformUsage } from "../control/usage";
import { AnalyticsTabs } from "../control/analytics-tabs";
import {
  formatMoneyAmount,
  formatNumber,
  labelFor,
  ResourceEmptyState,
  useUrlFilters,
} from "../control/polaris";
import { MetricCard } from "../control/store-detail/MetricCard";
import { ControlRouteError } from "../control/polaris/RouteError";

const PAGE_SIZE = 50;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const staff = await requireStaff(request, "can_view_usage");
  const period = currentPeriod();
  const totals = await platformUsage(period);
  const requestedPage = Number(new URL(request.url).searchParams.get("page") ?? "1");
  const totalRows = await prisma.usageCounter.count({ where: { period } });
  const pages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
  const page = Math.min(
    Math.max(Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1, 1),
    pages,
  );
  const rows = await prisma.usageCounter.findMany({
    where: { period },
    orderBy: [{ shop: "asc" }, { key: "asc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });
  const revenue = await prisma.shopAccount.findMany({
    where: {
      subscriptionStatus: { in: ["active", "past_due"] },
      isInternal: false,
    },
    select: { shop: true, customPriceCents: true, planId: true },
  });
  const plans = await prisma.plan.findMany();
  const price = new Map(plans.map((plan) => [plan.id, plan.monthlyPriceCents]));
  const revenueByShop = Object.fromEntries(
    revenue.map((row) => [
      row.shop,
      row.customPriceCents ?? (row.planId ? (price.get(row.planId) ?? 0) : 0),
    ]),
  );
  const storeIds = await storeIdMap(rows.map((row) => row.shop));
  const storeCount = await prisma.usageCounter.groupBy({
    by: ["shop"],
    where: { period },
  });
  return {
    period,
    totals,
    rows,
    storeIds,
    revenueByShop,
    showCost: hasCapability(staff.capabilities, "can_view_cost"),
    totalRows,
    page,
    pages,
    pageSize: PAGE_SIZE,
    storeCount: storeCount.length,
  };
};

export default function UsagePage() {
  const {
    period,
    totals,
    rows,
    storeIds,
    revenueByShop,
    showCost,
    totalRows,
    page,
    pages,
    pageSize,
    storeCount,
  } = useLoaderData<typeof loader>();
  const { hrefWith } = useUrlFilters();

  const cost = Object.values(totals).reduce(
    (sum, row) => sum + row.costCents,
    0,
  );
  const revenue = Object.values(revenueByShop).reduce(
    (sum, value) => sum + value,
    0,
  );
  const eventCount = Object.values(totals).reduce(
    (sum, row) => sum + row.count,
    0,
  );

  return (
    <Page
      title="Usage"
      subtitle={period}
      fullWidth
    >
      <BlockStack gap="400">
        <AnalyticsTabs current="usage" />

        <InlineGrid columns={{ xs: 1, sm: 2, md: 4 }} gap="300">
          <MetricCard
            label="Events"
            value={formatNumber(eventCount)}
            detail="Metered activity this period"
          />
          <MetricCard
            label="Stores"
            value={formatNumber(storeCount)}
            detail="Stores with recorded usage"
          />
          {showCost ? (
            <>
              <MetricCard
                label="Operating cost"
                value={formatMoneyAmount(cost)}
                detail="Metered cost across every store"
              />
              <MetricCard
                label="Revenue"
                value={formatMoneyAmount(revenue)}
                detail="Active and past-due subscriptions"
              />
            </>
          ) : (
            Object.entries(totals)
              .slice(0, 2)
              .map(([key, row]) => (
                <MetricCard
                  key={key}
                  label={labelFor(key)}
                  value={formatNumber(row.count)}
                  detail="Events recorded this period"
                />
              ))
          )}
        </InlineGrid>

        <Card padding="0">
          <Box padding="400" paddingBlockEnd="300">
            <BlockStack gap="100">
              <Text as="h2" variant="headingMd">
                Per-store breakdown
              </Text>
              <Text as="p" variant="bodySm" tone="subdued">
                One row per store and metered activity type for {period}.
                Counters reset at the start of each period.
              </Text>
            </BlockStack>
          </Box>
          <IndexTable
            resourceName={{ singular: "usage record", plural: "usage records" }}
            itemCount={rows.length}
            selectable={false}
            lastColumnSticky
            emptyState={
              <ResourceEmptyState
                heading="No usage recorded yet"
                action={{ content: "View stores", url: "/control/stores" }}
              >
                Nothing metered has run on the platform during this period.
                Counters appear here as stores sync catalogs and process
                relationships.
              </ResourceEmptyState>
            }
            headings={[
              { title: "Store" },
              { title: "Activity" },
              { title: "Count", alignment: "end" },
              ...(showCost
                ? [{ title: "Cost", alignment: "end" as const }]
                : []),
            ]}
            pagination={
              totalRows > pageSize
                ? {
                    hasPrevious: page > 1,
                    hasNext: page < pages,
                    previousURL: hrefWith({ page: page - 1 }),
                    nextURL: hrefWith({ page: page + 1 }),
                    label: `${formatNumber((page - 1) * pageSize + 1)}–${formatNumber(Math.min(page * pageSize, totalRows))} of ${formatNumber(totalRows)}`,
                  }
                : undefined
            }
          >
            {rows.map((row, index) => (
              <IndexTable.Row id={row.id} key={row.id} position={index}>
                <IndexTable.Cell>
                  <PolarisLink url={storeHrefForShop(storeIds, row.shop, "billing")}>
                    {row.shop}
                  </PolarisLink>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" variant="bodyMd">
                    {labelFor(row.key)}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" variant="bodyMd" numeric alignment="end">
                    {formatNumber(row.count)}
                  </Text>
                </IndexTable.Cell>
                {showCost ? (
                  <IndexTable.Cell>
                    <Text as="span" variant="bodyMd" numeric alignment="end">
                      {formatMoneyAmount(row.costCents)}
                    </Text>
                  </IndexTable.Cell>
                ) : null}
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
