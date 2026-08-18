import { useState } from "react";
import { Form } from "react-router";
import {
  Badge,
  BlockStack,
  Button,
  ButtonGroup,
  Card,
  EmptyState,
  IndexTable,
  InlineGrid,
  InlineStack,
  Layout,
  Box,
  Link as PolarisLink,
  Text,
  TextField,
} from "@shopify/polaris";
import {
  ConfirmAction,
  EMPTY_STATE_IMAGE,
  formatNumber,
  useFormatStamp,
  healthBadge,
  jobBadge,
  labelFor,
  webhookBadge,
  webhookHealthBadge,
} from "../polaris";
import { topicLabel } from "../webhook-topics";
import { MetricCard } from "./MetricCard";
import type { StoreTabProps } from "./types";

export function OperationsTab({ data, can }: StoreTabProps) {
  const formatStamp = useFormatStamp();
  const { ops, health } = data;
  const [syncGids, setSyncGids] = useState("");
  const canSync = can("can_run_sync");
  const canRebuild = can("can_run_rebuild");
  const canManageMetafields = can("can_manage_metafields");
  const needsReview = ops.failedJobs + ops.failedWebhooks;
  const openFailedJobIds = new Set(
    [ops.lastRebuild, ops.lastCatalog]
      .filter((job) => job?.status === "error")
      .map((job) => job!.id),
  );

  return (
    <Layout>
      <Layout.Section>
        <BlockStack gap="400">
          <InlineGrid columns={{ xs: 1, sm: 2, md: 4 }} gap="300">
            <MetricCard
              label="Last catalog sync"
              value={formatStamp(ops.lastCatalog?.finishedAt ?? null)}
            />
            <MetricCard
              label="Last rebuild"
              value={formatStamp(ops.lastRebuild?.finishedAt ?? null)}
            />
            <MetricCard label="Pending webhooks" value={formatNumber(ops.pendingWebhooks)} />
            <MetricCard
              label="Needs review"
              value={formatNumber(needsReview)}
              detail={
                needsReview === 0
                  ? "Latest jobs and webhooks are clear"
                  : "Current failed jobs or webhooks"
              }
              badge={<Badge {...healthBadge(health)} />}
            />
          </InlineGrid>

          <Card>
            <BlockStack gap="400">
              <BlockStack gap="150">
                <Text as="h2" variant="headingMd">
                  Catalog sync
                </Text>
                <Text as="p" variant="bodySm" tone="subdued">
                  Bring product changes into Merchkit. A full sync checks the complete
                  catalog and can take a long time on large stores.
                </Text>
              </BlockStack>

              {canSync ? (
                <BlockStack gap="300">
                  <ButtonGroup>
                    <Form method="post">
                      <input type="hidden" name="intent" value="sync_changed" />
                      <Button submit variant="primary">
                        Sync recent changes
                      </Button>
                    </Form>
                    <ConfirmAction
                      intent="sync_full"
                      label="Run full catalog sync"
                      title="Run a full catalog sync?"
                      description="Every product in the store is re-read from Shopify. This is expensive and should only be used when incremental sync has fallen behind."
                      requireTypedConfirmation
                      destructive
                    />
                  </ButtonGroup>
                  <Form method="post">
                    <input type="hidden" name="intent" value="sync_selected" />
                    <BlockStack gap="200">
                      <TextField
                        label="Sync specific products"
                        name="gids"
                        value={syncGids}
                        onChange={setSyncGids}
                        placeholder="Paste Shopify product IDs, separated by commas"
                        autoComplete="off"
                      />
                      <InlineStack>
                        <Button submit disabled={!syncGids.trim()}>
                          Sync selected products
                        </Button>
                      </InlineStack>
                    </BlockStack>
                  </Form>
                </BlockStack>
              ) : (
                <Text as="p" variant="bodySm" tone="subdued">
                  You do not have permission to run syncs for this store.
                </Text>
              )}
            </BlockStack>
          </Card>

          <Card padding="0">
            <Box padding="400" paddingBlockEnd="200">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h2" variant="headingMd">
                  Background jobs
                </Text>
                <PolarisLink url={`/control/jobs?q=${encodeURIComponent(data.account.shop)}`}>
                  View all jobs
                </PolarisLink>
              </InlineStack>
            </Box>
            <IndexTable
                resourceName={{ singular: "job", plural: "jobs" }}
                itemCount={data.jobs.length}
                selectable={false}
                lastColumnSticky
                headings={[
                  { title: "Type" },
                  { title: "Status" },
                  { title: "Started" },
                  { title: "Message" },
                  { title: "Actions" },
                ]}
                emptyState={
                  <EmptyState heading="No jobs have run yet" image={EMPTY_STATE_IMAGE}>
                    <p>Background work for this store will be listed here.</p>
                  </EmptyState>
                }
              >
                {data.jobs.map((job, index) => (
                  <IndexTable.Row id={job.id} key={job.id} position={index}>
                    <IndexTable.Cell>
                      <PolarisLink url={`/control/jobs/${job.id}`}>
                        {labelFor(job.featureId)}
                      </PolarisLink>
                    </IndexTable.Cell>
                    <IndexTable.Cell>
                      <Badge {...jobBadge(job.status)} />
                    </IndexTable.Cell>
                    <IndexTable.Cell>{formatStamp(job.startedAt)}</IndexTable.Cell>
                    <IndexTable.Cell>{job.message || "—"}</IndexTable.Cell>
                    <IndexTable.Cell>
                      {(job.featureId === "catalog-sync" ? canSync : canRebuild) &&
                      openFailedJobIds.has(job.id) ? (
                        <ConfirmAction
                          intent="retry_job"
                          label="Retry"
                          size="micro"
                          extra={{ jobId: job.id, featureId: job.featureId }}
                          description={`Retry this ${labelFor(job.featureId)} job for ${data.account.shop} from saved progress.`}
                        />
                      ) : null}
                    </IndexTable.Cell>
                  </IndexTable.Row>
                ))}
              </IndexTable>
          </Card>

          <Card padding="0">
            <Box padding="400" paddingBlockEnd="200">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h2" variant="headingMd">
                  Recent webhook events
                </Text>
                <PolarisLink
                  url={`/control/webhooks?q=${encodeURIComponent(data.account.shop)}`}
                >
                  View all events
                </PolarisLink>
              </InlineStack>
            </Box>
            <IndexTable
                resourceName={{ singular: "event", plural: "events" }}
                itemCount={data.webhooks.length}
                selectable={false}
                headings={[
                  { title: "Topic" },
                  { title: "Status" },
                  { title: "Received" },
                  { title: "Error" },
                ]}
                emptyState={
                  <EmptyState heading="No webhook events received" image={EMPTY_STATE_IMAGE}>
                    <p>
                      Shopify events for this store will appear here once the store is
                      active.
                    </p>
                  </EmptyState>
                }
              >
                {data.webhooks.map((event, index) => (
                  <IndexTable.Row id={event.id} key={event.id} position={index}>
                    <IndexTable.Cell>
                      <PolarisLink url={`/control/webhooks/${event.id}`}>
                        {topicLabel(event.topic)}
                      </PolarisLink>
                    </IndexTable.Cell>
                    <IndexTable.Cell>
                      <Badge {...webhookBadge(event.status)} />
                    </IndexTable.Cell>
                    <IndexTable.Cell>{formatStamp(event.receivedAt)}</IndexTable.Cell>
                    <IndexTable.Cell>{event.error || "—"}</IndexTable.Cell>
                  </IndexTable.Row>
                ))}
              </IndexTable>
          </Card>
        </BlockStack>
      </Layout.Section>

      <Layout.Section variant="oneThird">
        <BlockStack gap="400">
          <Card>
            <BlockStack gap="400">
              <BlockStack gap="150">
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h2" variant="headingMd">
                    Webhook delivery
                  </Text>
                  <Badge {...webhookHealthBadge(ops.webhookHealth)} />
                </InlineStack>
                <Text as="p" variant="bodySm" tone="subdued">
                  {formatNumber(ops.pendingWebhooks)} pending ·{" "}
                  {formatNumber(ops.failedWebhooks)} failed
                </Text>
              </BlockStack>
              {canSync ? (
                <ButtonGroup>
                  <ConfirmAction
                    intent="retry_webhooks"
                    label="Retry failed"
                    title="Retry failed webhook events?"
                    description={`Requeues every failed webhook event for ${data.account.shop} (up to 50 at a time). Each retry increments the event's retry count.`}
                    disabled={ops.failedWebhooks === 0}
                  />
                  <ConfirmAction
                    intent="reregister_webhooks"
                    label="Repair connection"
                    title="Re-register webhooks?"
                    description="Merchkit re-registers every webhook subscription with Shopify for this store. Use this when events have stopped arriving."
                  />
                </ButtonGroup>
              ) : null}
            </BlockStack>
          </Card>

          <Card>
            <BlockStack gap="400">
              <BlockStack gap="150">
                <Text as="h2" variant="headingMd">
                  Publishing setup
                </Text>
                <Text as="p" variant="bodySm" tone="subdued">
                  Restore the metafields Merchkit manages in Shopify, or publish the current
                  relationship values again.
                </Text>
              </BlockStack>
              {canManageMetafields ? (
                <ButtonGroup>
                  <ConfirmAction
                    intent="recreate_metafields"
                    label="Recreate metafields"
                    title="Recreate managed metafields?"
                    description="Merchkit recreates its metafield definitions in the merchant's Shopify admin. Existing values are preserved."
                  />
                  <Form method="post">
                    <input type="hidden" name="intent" value="republish" />
                    <Button submit>Republish values</Button>
                  </Form>
                </ButtonGroup>
              ) : (
                <Text as="p" variant="bodySm" tone="subdued">
                  You do not have permission to manage metafields.
                </Text>
              )}
            </BlockStack>
          </Card>

          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                Managed Shopify fields
              </Text>
              {data.metafields.length === 0 ? (
                <Text as="p" variant="bodySm" tone="subdued">
                  No managed metafields yet.
                </Text>
              ) : (
                <BlockStack gap="200">
                  {data.metafields.map((field) => (
                    <InlineStack key={field.id} align="space-between" blockAlign="center">
                      <Text as="span" variant="bodySm">
                        {field.namespace}.{field.key}
                      </Text>
                      <Badge>{field.ownerType}</Badge>
                    </InlineStack>
                  ))}
                </BlockStack>
              )}
            </BlockStack>
          </Card>
        </BlockStack>
      </Layout.Section>
    </Layout>
  );
}
