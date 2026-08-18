import {
  Badge,
  BlockStack,
  Banner,
  Card,
  DescriptionList,
  EmptyState,
  IndexTable,
  InlineGrid,
  InlineStack,
  Layout,
  Box,
  Link as PolarisLink,
  List,
  Text,
} from "@shopify/polaris";
import {
  EMPTY_STATE_IMAGE,
  connectionBadge,
  formatNumber,
  formatMoneyAmount,
  useFormatStamp,
  healthBadge,
  labelFor,
  serviceBadge,
  subscriptionBadge,
} from "../polaris";
import { MetricCard } from "./MetricCard";
import type { StoreTabProps } from "./types";

export function OverviewTab({ data, href }: StoreTabProps) {
  const formatStamp = useFormatStamp();
  const { account, ops, health } = data;

  const attention: string[] = [];
  if (ops.failedJobs > 0) {
    attention.push(`${ops.failedJobs} failed job${ops.failedJobs === 1 ? "" : "s"}`);
  }
  if (ops.failedWebhooks > 0) {
    attention.push(
      `${ops.failedWebhooks} failed webhook${ops.failedWebhooks === 1 ? "" : "s"}`,
    );
  }
  if (account.subscriptionStatus === "past_due") {
    attention.push("Subscription payment needs attention");
  }
  if (attention.length === 0 && health !== "healthy") {
    attention.push(`Store health is ${labelFor(health).toLowerCase()}`);
  }

  const recentActivity = data.activity.slice(0, 5);

  return (
    <Layout>
      <Layout.Section>
        <BlockStack gap="400">
          {attention.length > 0 ? (
            <Banner
              title="Attention required"
              tone={health === "critical" ? "critical" : "warning"}
              action={{ content: "Review operations", url: href("operations") }}
            >
              <List type="bullet">
                {attention.map((item) => (
                  <List.Item key={item}>{item}</List.Item>
                ))}
              </List>
            </Banner>
          ) : null}

          <InlineGrid columns={{ xs: 1, sm: 2, md: 3 }} gap="300">
            <MetricCard
              label="Products"
              value={formatNumber(ops.products)}
              detail={`${Math.round(ops.coverage * 100)}% have relationships`}
            />
            <MetricCard
              label="Relationships"
              value={formatNumber(ops.accepted)}
              detail={`${formatNumber(ops.manual)} manual · ${formatNumber(ops.locked)} locked`}
            />
            <MetricCard
              label="Webhook health"
              value={labelFor(ops.webhookHealth)}
              detail={`Last received ${formatStamp(ops.lastWebhookAt)}`}
            />
          </InlineGrid>

          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                Store information
              </Text>
              <DescriptionList
                items={[
                  { term: "Shopify domain", description: account.shop },
                  { term: "Store name", description: account.name || "—" },
                  { term: "Owner", description: account.ownerName || "Not available" },
                  { term: "Owner email", description: account.email || "Not available" },
                  { term: "Country", description: account.country || "Not available" },
                  { term: "Currency", description: account.currency || "Not available" },
                ]}
              />
            </BlockStack>
          </Card>

          <Card>
            <BlockStack gap="300">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h2" variant="headingMd">
                  Shopify connection
                </Text>
                <Badge {...connectionBadge(account.uninstalledAt)} />
              </InlineStack>
              <DescriptionList
                items={[
                  { term: "Installed", description: formatStamp(account.installedAt) },
                  {
                    term: "Uninstalled",
                    description: account.uninstalledAt
                      ? formatStamp(account.uninstalledAt)
                      : "Still installed",
                  },
                  {
                    term: "Last activity",
                    description: formatStamp(account.lastActivityAt),
                  },
                  {
                    term: "Webhook processing",
                    description: account.webhookProcessingEnabled ? "Enabled" : "Disabled",
                  },
                  {
                    term: "Metafield publishing",
                    description: account.publishEnabled ? "Enabled" : "Disabled",
                  },
                ]}
              />
            </BlockStack>
          </Card>

          <Card padding="0">
            <BlockStack gap="0">
              <Box padding="400" paddingBlockEnd="200">
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h2" variant="headingMd">
                    Recent activity
                  </Text>
                  <PolarisLink url={href("activity")}>View all activity</PolarisLink>
                </InlineStack>
              </Box>
              <IndexTable
                  resourceName={{ singular: "event", plural: "events" }}
                  itemCount={recentActivity.length}
                  selectable={false}
                  headings={[{ title: "When" }, { title: "Event" }, { title: "Details" }]}
                  emptyState={
                    <EmptyState heading="No activity yet" image={EMPTY_STATE_IMAGE}>
                      <p>Activity for this store will appear here as it happens.</p>
                    </EmptyState>
                  }
                >
                  {recentActivity.map((event, index) => (
                    <IndexTable.Row id={event.id} key={event.id} position={index}>
                      <IndexTable.Cell>
                        {formatStamp(event.createdAt)}
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Badge>{labelFor(event.type)}</Badge>
                      </IndexTable.Cell>
                      <IndexTable.Cell>{event.message}</IndexTable.Cell>
                    </IndexTable.Row>
                  ))}
                </IndexTable>
            </BlockStack>
          </Card>
        </BlockStack>
      </Layout.Section>

      <Layout.Section variant="oneThird">
        <BlockStack gap="400">
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                Subscription
              </Text>
              <BlockStack gap="150">
                <Text as="p" variant="headingSm">
                  {account.planName ?? "No plan"}
                </Text>
                <InlineStack gap="150">
                  <Badge {...subscriptionBadge(account.subscriptionStatus)} />
                </InlineStack>
                <Text as="p" variant="bodySm" tone="subdued">
                  {account.trialEndsAt
                    ? `Trial ends ${formatStamp(account.trialEndsAt)}`
                    : `${formatMoneyAmount(account.monthlyPriceCents, account.currency ?? "USD")} per month`}
                </Text>
              </BlockStack>
              <PolarisLink url={href("billing")}>Manage subscription</PolarisLink>
            </BlockStack>
          </Card>

          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                Service
              </Text>
              <BlockStack gap="150">
                <InlineStack gap="150">
                  <Badge {...serviceBadge(account.serviceStatus)} />
                  <Badge {...healthBadge(health)} />
                </InlineStack>
                <Text as="p" variant="bodySm" tone="subdued">
                  Last sync {formatStamp(ops.lastCatalog?.finishedAt ?? null)}
                </Text>
              </BlockStack>
              <PolarisLink url={href("settings")}>Service settings</PolarisLink>
            </BlockStack>
          </Card>

          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                Catalog summary
              </Text>
              {/* A two-column DescriptionList wraps badly in the one-third
                  column, so the sidebar uses label/value rows instead. */}
              <BlockStack gap="200">
                {[
                  ["Total products", ops.products],
                  ["With relationships", ops.productsWithRelationships],
                  ["Without relationships", ops.productsWithoutRelationships],
                ].map(([label, value]) => (
                  <InlineStack key={String(label)} align="space-between" blockAlign="center">
                    <Text as="span" variant="bodySm" tone="subdued">
                      {label}
                    </Text>
                    <Text as="span" variant="bodySm" numeric fontWeight="medium">
                      {formatNumber(Number(value))}
                    </Text>
                  </InlineStack>
                ))}
              </BlockStack>
              <PolarisLink url={href("catalog")}>View catalog</PolarisLink>
            </BlockStack>
          </Card>
        </BlockStack>
      </Layout.Section>
    </Layout>
  );
}
