import { useSearchParams } from "react-router";
import {
  Badge,
  BlockStack,
  Card,
  ChoiceList,
  EmptyState,
  IndexTable,
  Layout,
  Box,
  Text,
} from "@shopify/polaris";
import { EMPTY_STATE_IMAGE, useFormatStamp, labelFor } from "../polaris";
import type { StoreTabProps } from "./types";

export function ActivityTab({ data }: StoreTabProps) {
  const formatStamp = useFormatStamp();
  const [params, setParams] = useSearchParams();
  const eventType = data.eventType;

  return (
    <Layout>
      <Layout.Section>
        <BlockStack gap="400">
          {data.eventTypes.length > 0 ? (
            <Card>
              <ChoiceList
                title="Event type"
                choices={[
                  { label: "All events", value: "" },
                  ...data.eventTypes.map((type) => ({
                    label: labelFor(type),
                    value: type,
                  })),
                ]}
                selected={[eventType]}
                onChange={(selected) => {
                  const next = new URLSearchParams(params);
                  const value = selected[0] ?? "";
                  if (value) next.set("eventType", value);
                  else next.delete("eventType");
                  setParams(next, { preventScrollReset: true });
                }}
              />
            </Card>
          ) : null}

          <Card padding="0">
            <Box padding="400" paddingBlockEnd="200">
              <BlockStack gap="100">
                <Text as="h2" variant="headingMd">
                  Store activity
                </Text>
                <Text as="p" variant="bodySm" tone="subdued">
                  Events recorded by Merchkit for this merchant.
                </Text>
              </BlockStack>
            </Box>
            <IndexTable
                resourceName={{ singular: "event", plural: "events" }}
                itemCount={data.activity.length}
                selectable={false}
                lastColumnSticky
                headings={[
                  { title: "When" },
                  { title: "Type" },
                  { title: "Message" },
                  { title: "Actor" },
                ]}
                emptyState={
                  <EmptyState heading="No activity recorded" image={EMPTY_STATE_IMAGE}>
                    <p>Events for this store will appear here as they happen.</p>
                  </EmptyState>
                }
              >
                {data.activity.map((event, index) => (
                  <IndexTable.Row id={event.id} key={event.id} position={index}>
                    <IndexTable.Cell>{formatStamp(event.createdAt)}</IndexTable.Cell>
                    <IndexTable.Cell>
                      <Badge>{labelFor(event.type)}</Badge>
                    </IndexTable.Cell>
                    <IndexTable.Cell>{event.message}</IndexTable.Cell>
                    <IndexTable.Cell>{event.actor ?? "System"}</IndexTable.Cell>
                  </IndexTable.Row>
                ))}
              </IndexTable>
          </Card>

          <Card padding="0">
            <Box padding="400" paddingBlockEnd="200">
              <BlockStack gap="100">
                <Text as="h2" variant="headingMd">
                  Administrative changes
                </Text>
                <Text as="p" variant="bodySm" tone="subdued">
                  Staff actions taken against this store, from the audit log.
                </Text>
              </BlockStack>
            </Box>
            <IndexTable
                resourceName={{ singular: "change", plural: "changes" }}
                itemCount={data.audit.length}
                selectable={false}
                lastColumnSticky
                headings={[
                  { title: "When" },
                  { title: "Actor" },
                  { title: "Action" },
                  { title: "Change" },
                ]}
                emptyState={
                  <EmptyState heading="No administrative changes" image={EMPTY_STATE_IMAGE}>
                    <p>Staff actions against this store will appear here.</p>
                  </EmptyState>
                }
              >
                {data.audit.map((row, index) => (
                  <IndexTable.Row id={row.id} key={row.id} position={index}>
                    <IndexTable.Cell>{formatStamp(row.createdAt)}</IndexTable.Cell>
                    <IndexTable.Cell>{row.actor}</IndexTable.Cell>
                    <IndexTable.Cell>{labelFor(row.action)}</IndexTable.Cell>
                    <IndexTable.Cell>
                      <Text as="span" truncate>
                        {row.newValue || row.oldValue || "—"}
                      </Text>
                    </IndexTable.Cell>
                  </IndexTable.Row>
                ))}
              </IndexTable>
          </Card>
        </BlockStack>
      </Layout.Section>
    </Layout>
  );
}
