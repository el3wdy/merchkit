import { useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { Form, useLoaderData } from "react-router";
import {
  Badge,
  BlockStack,
  Box,
  Banner,
  Button,
  Card,
  EmptyState,
  IndexTable,
  InlineGrid,
  InlineStack,
  Layout,
  Link as PolarisLink,
  Page,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import { requireStaff } from "../control/auth.server";
import { backfillShopAccounts, storeIdMap } from "../control/accounts";
import { storeHrefForShop } from "../control/store-urls";
import { dashboardMetrics } from "../control/metrics";
import { refreshAlerts } from "../control/alerts";
import {
  alertStatusBadge,
  formatMoneyAmount,
  formatNumber,
  useFormatStamp,
  healthBadge,
  labelFor,
  severityBadge,
  EMPTY_STATE_IMAGE,
} from "../control/polaris";
import { ControlRouteError } from "../control/polaris/RouteError";
import { MetricCard } from "../control/store-detail/MetricCard";
import { SERVICE_STATUSES, SUBSCRIPTION_STATUSES } from "../control/types";
import prisma from "../db.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireStaff(request, "can_view_stores");
  await backfillShopAccounts();
  await refreshAlerts().catch(() => undefined);
  const url = new URL(request.url);
  const filters = {
    from: url.searchParams.get("from") ?? "",
    to: url.searchParams.get("to") ?? "",
    planId: url.searchParams.get("planId") ?? "",
    subscriptionStatus: url.searchParams.get("subscriptionStatus") ?? "",
    serviceStatus: url.searchParams.get("serviceStatus") ?? "",
    country: url.searchParams.get("country") ?? "",
    currency: url.searchParams.get("currency") ?? "",
  };
  const [metrics, plans, openAlerts, attention, recentActivity] = await Promise.all([
    dashboardMetrics({
      from: filters.from || undefined,
      to: filters.to || undefined,
      planId: filters.planId || undefined,
      subscriptionStatus: filters.subscriptionStatus || undefined,
      serviceStatus: filters.serviceStatus || undefined,
      country: filters.country || undefined,
      currency: filters.currency || undefined,
    }),
    prisma.plan.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.alert.count({ where: { status: "open" } }),
    prisma.alert.findMany({
      where: { status: { in: ["open", "acknowledged"] } },
      orderBy: { createdAt: "desc" },
      take: 12,
    }),
    prisma.activityEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: 12,
    }),
  ]);
  const storeIds = await storeIdMap([
    ...attention.map((alert) => alert.shop),
    ...recentActivity.map((event) => event.shop),
  ]);
  return { metrics, plans, filters, openAlerts, attention, recentActivity, storeIds };
};

export default function ControlHome() {
  const formatStamp = useFormatStamp();
  const { metrics, plans, filters, openAlerts, attention, recentActivity, storeIds } =
    useLoaderData<typeof loader>();
  const [showFilters, setShowFilters] = useState(
    Object.values(filters).some(Boolean),
  );
  const [form, setForm] = useState(filters);
  const setField = (key: keyof typeof filters) => (value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const failures = metrics.failedJobs + metrics.failedWebhooks;
  const requiresAttention =
    openAlerts > 0 || failures > 0 || metrics.suspendedStores > 0;

  return (
    <Page fullWidth
      title="Home"
      secondaryActions={[
        {
          content: showFilters ? "Hide filters" : "Filters",
          onAction: () => setShowFilters((open) => !open),
        },
      ]}
    >
      <Layout>
        <Layout.Section>
          <BlockStack gap="400">
            {requiresAttention ? (
              <Banner
                title="Platform activity needs review"
                tone={failures > 0 ? "critical" : "warning"}
                action={
                  openAlerts > 0
                    ? { content: "Review alerts", url: "/control/alerts" }
                    : undefined
                }
              >
                <BlockStack gap="200">
                  <Text as="p" variant="bodyMd">
                    {openAlerts > 0
                      ? `${openAlerts} open ${openAlerts === 1 ? "alert requires" : "alerts require"} review.`
                      : "A monitored platform operation needs review."}
                  </Text>
                  <InlineStack gap="200" wrap>
                    {metrics.failedJobs > 0 ? (
                      <Button url="/control/jobs?view=failed" size="slim">
                        {`${metrics.failedJobs} failed jobs`}
                      </Button>
                    ) : null}
                    {metrics.failedWebhooks > 0 ? (
                      <Button url="/control/webhooks?status=failed" size="slim">
                        {`${metrics.failedWebhooks} failed webhooks`}
                      </Button>
                    ) : null}
                    {metrics.suspendedStores > 0 ? (
                      <Button url="/control/stores?serviceStatus=suspended" size="slim">
                        {`${metrics.suspendedStores} suspended stores`}
                      </Button>
                    ) : null}
                  </InlineStack>
                </BlockStack>
              </Banner>
            ) : null}

            {showFilters ? (
              <Card>
                <Form method="get">
                  <BlockStack gap="400">
                    <BlockStack gap="100">
                      <Text as="h2" variant="headingMd">
                        Reporting period
                      </Text>
                      <Text as="p" variant="bodySm" tone="subdued">
                        Changes apply to the metrics below.
                      </Text>
                    </BlockStack>
                    <InlineGrid columns={{ xs: 1, sm: 2, md: 4 }} gap="300">
                      <TextField
                        label="From"
                        type="date"
                        name="from"
                        value={form.from}
                        onChange={setField("from")}
                        autoComplete="off"
                      />
                      <TextField
                        label="To"
                        type="date"
                        name="to"
                        value={form.to}
                        onChange={setField("to")}
                        autoComplete="off"
                      />
                      <Select
                        label="Plan"
                        name="planId"
                        options={[
                          { label: "All plans", value: "" },
                          ...plans.map((plan) => ({ label: plan.name, value: plan.id })),
                        ]}
                        value={form.planId}
                        onChange={setField("planId")}
                      />
                      <Select
                        label="Subscription"
                        name="subscriptionStatus"
                        options={[
                          { label: "All subscriptions", value: "" },
                          ...SUBSCRIPTION_STATUSES.map((value) => ({
                            label: labelFor(value),
                            value,
                          })),
                        ]}
                        value={form.subscriptionStatus}
                        onChange={setField("subscriptionStatus")}
                      />
                      <Select
                        label="Service"
                        name="serviceStatus"
                        options={[
                          { label: "All service states", value: "" },
                          ...SERVICE_STATUSES.map((value) => ({
                            label: labelFor(value),
                            value,
                          })),
                        ]}
                        value={form.serviceStatus}
                        onChange={setField("serviceStatus")}
                      />
                      <TextField
                        label="Country"
                        name="country"
                        value={form.country}
                        onChange={setField("country")}
                        autoComplete="off"
                      />
                      <TextField
                        label="Currency"
                        name="currency"
                        value={form.currency}
                        onChange={setField("currency")}
                        autoComplete="off"
                      />
                    </InlineGrid>
                    <InlineStack gap="200">
                      <Button submit variant="primary">
                        Apply
                      </Button>
                      <Button url="/control">Clear</Button>
                    </InlineStack>
                  </BlockStack>
                </Form>
              </Card>
            ) : null}

            <InlineGrid columns={{ xs: 1, sm: 2, md: 4 }} gap="300">
              <MetricCard
                label="Active stores"
                value={formatNumber(metrics.activeStores)}
              />
              <MetricCard
                label="Paying subscriptions"
                value={formatNumber(metrics.payingStores)}
              />
              <MetricCard label="MRR" value={formatMoneyAmount(metrics.mrr)} />
              <MetricCard
                label="Operational failures"
                value={formatNumber(failures)}
                badge={<Badge {...healthBadge(failures > 0 ? "critical" : "healthy")} />}
              />
            </InlineGrid>

            <Card padding="0">
              <Box padding="400" paddingBlockEnd="200">
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h2" variant="headingMd">
                    Needs attention
                  </Text>
                  <PolarisLink url="/control/alerts">All alerts</PolarisLink>
                </InlineStack>
              </Box>
              <IndexTable
                  resourceName={{ singular: "alert", plural: "alerts" }}
                  itemCount={attention.length}
                  selectable={false}
                  lastColumnSticky
                  headings={[
                    { title: "Issue" },
                    { title: "Store" },
                    { title: "Severity" },
                    { title: "Raised" },
                    { title: "Status" },
                  ]}
                  emptyState={
                    <EmptyState heading="Nothing needs attention" image={EMPTY_STATE_IMAGE}>
                      <p>Alerts raised across the platform will show up here.</p>
                    </EmptyState>
                  }
                >
                  {attention.map((alert, index) => (
                    <IndexTable.Row id={alert.id} key={alert.id} position={index}>
                      <IndexTable.Cell>
                        <PolarisLink url="/control/alerts">{alert.message}</PolarisLink>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        {alert.shop ? (
                          <PolarisLink url={storeHrefForShop(storeIds, alert.shop)}>
                            {alert.shop}
                          </PolarisLink>
                        ) : (
                          "—"
                        )}
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Badge {...severityBadge(alert.severity)} />
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        {formatStamp(alert.createdAt)}
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Badge {...alertStatusBadge(alert.status)} />
                      </IndexTable.Cell>
                    </IndexTable.Row>
                  ))}
                </IndexTable>
            </Card>

            <Card padding="0">
              <Box padding="400" paddingBlockEnd="200">
                <Text as="h2" variant="headingMd">
                  Recent activity
                </Text>
              </Box>
              <IndexTable
                  resourceName={{ singular: "event", plural: "events" }}
                  itemCount={recentActivity.length}
                  selectable={false}
                  lastColumnSticky
                  headings={[
                    { title: "Event" },
                    { title: "Store" },
                    { title: "Actor" },
                    { title: "Time" },
                  ]}
                  emptyState={
                    <EmptyState heading="No recent activity" image={EMPTY_STATE_IMAGE}>
                      <p>Merchant and platform events will appear here.</p>
                    </EmptyState>
                  }
                >
                  {recentActivity.map((event, index) => (
                    <IndexTable.Row id={event.id} key={event.id} position={index}>
                      <IndexTable.Cell>{event.message}</IndexTable.Cell>
                      <IndexTable.Cell>
                        <PolarisLink
                          url={storeHrefForShop(storeIds, event.shop, "activity")}
                        >
                          {event.shop}
                        </PolarisLink>
                      </IndexTable.Cell>
                      <IndexTable.Cell>{event.actor ?? "System"}</IndexTable.Cell>
                      <IndexTable.Cell>
                        {formatStamp(event.createdAt)}
                      </IndexTable.Cell>
                    </IndexTable.Row>
                  ))}
                </IndexTable>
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
