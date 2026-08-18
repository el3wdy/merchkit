import { useState } from "react";
import { Form } from "react-router";
import {
  Badge,
  BlockStack,
  Button,
  Card,
  EmptyState,
  IndexTable,
  InlineGrid,
  InlineStack,
  Layout,
  Box,
  Text,
  TextField,
} from "@shopify/polaris";
import { ConfirmAction, EMPTY_STATE_IMAGE, formatNumber, labelFor, relationshipStatusBadge } from "../polaris";
import { MetricCard } from "./MetricCard";
import type { StoreTabProps } from "./types";

export function CatalogTab({ data, can }: StoreTabProps) {
  const { ops } = data;
  const [rebuildGids, setRebuildGids] = useState("");
  const canRebuild = can("can_run_rebuild");

  return (
    <Layout>
      <Layout.Section>
        <BlockStack gap="400">
          <InlineGrid columns={{ xs: 2, sm: 3, md: 4 }} gap="300">
            <MetricCard label="Products" value={formatNumber(ops.products)} />
            <MetricCard label="Active" value={formatNumber(ops.activeProducts)} />
            <MetricCard label="Draft" value={formatNumber(ops.draftProducts)} />
            <MetricCard label="Archived" value={formatNumber(ops.archivedProducts)} />
            <MetricCard
              label="With relationships"
              value={formatNumber(ops.productsWithRelationships)}
            />
            <MetricCard
              label="Without relationships"
              value={formatNumber(ops.productsWithoutRelationships)}
            />
            <MetricCard label="Accepted" value={formatNumber(ops.accepted)} />
            <MetricCard
              label="Avg per product"
              value={ops.products ? (ops.accepted / ops.products).toFixed(1) : "0"}
            />
          </InlineGrid>

          <Card padding="0">
            <Box padding="400" paddingBlockEnd="200">
              <Text as="h2" variant="headingMd">
                Relationship breakdown
              </Text>
            </Box>
            <IndexTable
                resourceName={{ singular: "group", plural: "groups" }}
                itemCount={data.typeCounts.length}
                selectable={false}
                lastColumnSticky
                headings={[
                  { title: "Type" },
                  { title: "Status" },
                  { title: "Origin" },
                  { title: "Locked" },
                  { title: "Count", alignment: "end" },
                  { title: "Avg confidence", alignment: "end" },
                ]}
                emptyState={
                  <EmptyState heading="No relationships yet" image={EMPTY_STATE_IMAGE}>
                    <p>
                      Run a rebuild to generate product relationships for this store.
                    </p>
                  </EmptyState>
                }
              >
                {data.typeCounts.map((row, index) => (
                  <IndexTable.Row
                    id={`${row.type}-${row.status}-${row.origin}-${index}`}
                    key={`${row.type}-${row.status}-${row.origin}-${index}`}
                    position={index}
                  >
                    <IndexTable.Cell>
                      <Text as="span" fontWeight="semibold">
                        {labelFor(row.type)}
                      </Text>
                    </IndexTable.Cell>
                    <IndexTable.Cell>
                      <Badge {...relationshipStatusBadge(row.status)} />
                    </IndexTable.Cell>
                    <IndexTable.Cell>{labelFor(row.origin)}</IndexTable.Cell>
                    <IndexTable.Cell>{row.locked ? "Yes" : "—"}</IndexTable.Cell>
                    <IndexTable.Cell>
                      <Text as="span" numeric alignment="end">
                        {formatNumber(row._count._all)}
                      </Text>
                    </IndexTable.Cell>
                    <IndexTable.Cell>
                      <Text as="span" numeric alignment="end">
                        {row._avg.confidence?.toFixed(2) ?? "—"}
                      </Text>
                    </IndexTable.Cell>
                  </IndexTable.Row>
                ))}
              </IndexTable>
          </Card>
        </BlockStack>
      </Layout.Section>

      <Layout.Section variant="oneThird">
        <Card>
          <BlockStack gap="400">
            <BlockStack gap="150">
              <Text as="h2" variant="headingMd">
                Rebuild relationships
              </Text>
              <Text as="p" variant="bodySm" tone="subdued">
                A full rebuild recalculates every relationship for this store and
                republishes the results to Shopify.
              </Text>
            </BlockStack>

            {canRebuild ? (
              <BlockStack gap="300">
                <ConfirmAction
                  intent="rebuild"
                  label="Full rebuild"
                  title="Run a full rebuild?"
                  description="Every product relationship is recalculated and republished. This can take a while on large catalogs."
                  variant="primary"
                />
                <Form method="post">
                  <input type="hidden" name="intent" value="rebuild_selected" />
                  <BlockStack gap="200">
                    <TextField
                      label="Rebuild specific products"
                      name="gids"
                      value={rebuildGids}
                      onChange={setRebuildGids}
                      placeholder="Paste Shopify product IDs, separated by commas"
                      helpText="Leave empty to rebuild the whole catalog with the button above."
                      autoComplete="off"
                    />
                    <InlineStack>
                      <Button submit disabled={!rebuildGids.trim()}>
                        Rebuild selected
                      </Button>
                    </InlineStack>
                  </BlockStack>
                </Form>
              </BlockStack>
            ) : (
              <Text as="p" variant="bodySm" tone="subdued">
                You do not have permission to run rebuilds for this store.
              </Text>
            )}
          </BlockStack>
        </Card>
      </Layout.Section>
    </Layout>
  );
}
