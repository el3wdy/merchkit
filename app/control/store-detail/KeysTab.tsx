import { useState } from "react";
import { Form, useActionData } from "react-router";
import {
  Badge,
  Banner,
  BlockStack,
  Button,
  Card,
  DescriptionList,
  IndexTable,
  InlineGrid,
  InlineStack,
  Layout,
  Text,
  TextField,
} from "@shopify/polaris";
import type { StoreKeyView } from "../anthropic-keys.server";
import { ConfirmAction, formatNumber, labelFor, useFormatStamp } from "../polaris";
import type { StoreTabProps } from "./types";

export function KeysTab({ data, can }: StoreTabProps) {
  const formatStamp = useFormatStamp();
  const actionData = useActionData<{ ok?: boolean; plaintextKey?: string; message?: string }>();
  const [name, setName] = useState("Catalog");
  const [monthlyLimit, setMonthlyLimit] = useState("");
  const [dailyLimit, setDailyLimit] = useState("");
  const canEdit = can("can_edit_stores");
  const allowance = data.aiAllowance;
  const keys = data.anthropicKeys;

  return (
    <Layout>
      <Layout.Section>
        <BlockStack gap="400">
          {actionData?.ok && actionData.plaintextKey ? (
            <Banner title="Copy this API key now" tone="warning">
              <p>Merchkit will not show the secret again. Use it as <code>x-api-key</code> on <code>/api/anthropic/v1/messages</code>.</p>
              <Text as="p" variant="bodyMd">
                <code>{actionData.plaintextKey}</code>
              </Text>
            </Banner>
          ) : null}

          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                Store AI allowance
              </Text>
              <DescriptionList
                items={[
                  {
                    term: "Used this month",
                    description: `${formatNumber(allowance.monthlyUsed)}${allowance.monthlyLimit == null ? "" : ` / ${formatNumber(allowance.monthlyLimit)}`}`,
                  },
                  {
                    term: "Remaining this month",
                    description:
                      allowance.monthlyRemaining == null
                        ? "Unlimited"
                        : formatNumber(allowance.monthlyRemaining),
                  },
                  {
                    term: "Monthly reset",
                    description: formatStamp(allowance.monthlyResetsAt),
                  },
                  {
                    term: "Used today",
                    description: `${formatNumber(allowance.dailyUsed)}${allowance.dailyLimit == null ? "" : ` / ${formatNumber(allowance.dailyLimit)}`}`,
                  },
                  {
                    term: "Remaining today",
                    description:
                      allowance.dailyRemaining == null
                        ? "No daily cap"
                        : formatNumber(allowance.dailyRemaining),
                  },
                  {
                    term: "Daily reset",
                    description: formatStamp(allowance.dailyResetsAt),
                  },
                  {
                    term: "Free allowance",
                    description: formatNumber(allowance.freeAllowance),
                  },
                ]}
              />
              <Text as="p" variant="bodySm" tone="subdued">
                Creating more keys cannot exceed this store’s plan cap. The platform Anthropic credential is never shown here.
              </Text>
            </BlockStack>
          </Card>

          {canEdit ? (
            <Card>
              <Form method="post">
                <input type="hidden" name="intent" value="create_anthropic_key" />
                <BlockStack gap="300">
                  <Text as="h2" variant="headingMd">
                    Create API key
                  </Text>
                  <InlineGrid columns={{ xs: 1, md: 3 }} gap="300">
                    <TextField
                      label="Name"
                      name="name"
                      value={name}
                      onChange={setName}
                      autoComplete="off"
                    />
                    <TextField
                      label="Monthly key limit"
                      name="monthlyLimit"
                      type="number"
                      min={0}
                      value={monthlyLimit}
                      onChange={setMonthlyLimit}
                      helpText="Empty uses the store plan cap."
                      autoComplete="off"
                    />
                    <TextField
                      label="Daily key limit"
                      name="dailyLimit"
                      type="number"
                      min={0}
                      value={dailyLimit}
                      onChange={setDailyLimit}
                      helpText="Empty means no extra daily cap on this key."
                      autoComplete="off"
                    />
                  </InlineGrid>
                  <InlineStack>
                    <Button submit variant="primary" disabled={!name.trim()}>
                      Create key
                    </Button>
                  </InlineStack>
                </BlockStack>
              </Form>
            </Card>
          ) : null}

          <Card padding="0">
            <IndexTable
              resourceName={{ singular: "key", plural: "keys" }}
              itemCount={keys.length}
              selectable={false}
              headings={[
                { title: "Name" },
                { title: "Prefix" },
                { title: "Status" },
                { title: "Monthly" },
                { title: "Daily" },
                { title: "Last used" },
                { title: "Actions" },
              ]}
            >
              {keys.map((key, index) => (
                <IndexTable.Row id={key.id} key={key.id} position={index}>
                  <IndexTable.Cell>{key.name}</IndexTable.Cell>
                  <IndexTable.Cell>
                    <code>{key.keyPrefix}</code>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Badge tone={key.status === "active" ? "success" : key.status === "revoked" ? "critical" : "warning"}>
                      {labelFor(key.status)}
                    </Badge>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    {formatNumber(key.monthlyUsed)}
                    {key.monthlyLimit == null ? "" : ` / ${formatNumber(key.monthlyLimit)}`}
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    {formatNumber(key.dailyUsed)}
                    {key.dailyLimit == null ? "" : ` / ${formatNumber(key.dailyLimit)}`}
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    {key.lastUsedAt ? formatStamp(key.lastUsedAt) : "Never"}
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    {canEdit && key.status !== "revoked" ? (
                      <BlockStack gap="200">
                        <KeyLimitForm item={key} />
                        <InlineStack gap="200" wrap>
                          {key.status === "active" ? (
                            <ConfirmAction
                              intent="disable_anthropic_key"
                              label="Disable"
                              title="Disable this API key?"
                              description="Requests using this key will be rejected until it is enabled again. Usage history is kept."
                              extra={{ keyId: key.id }}
                              size="micro"
                            />
                          ) : (
                            <ConfirmAction
                              intent="enable_anthropic_key"
                              label="Enable"
                              title="Enable this API key?"
                              description="This key will be able to send Anthropic requests again, still within the store plan cap."
                              extra={{ keyId: key.id }}
                              size="micro"
                            />
                          )}
                          <ConfirmAction
                            intent="rotate_anthropic_key"
                            label="Rotate"
                            title="Rotate this API key?"
                            description="The current secret stops working immediately. A new secret is shown once. Usage history on the old key is kept."
                            extra={{ keyId: key.id }}
                            size="micro"
                          />
                          <ConfirmAction
                            intent="revoke_anthropic_key"
                            label="Revoke"
                            title="Revoke this API key?"
                            description="The key stops working permanently. Usage history is preserved."
                            extra={{ keyId: key.id }}
                            destructive
                            size="micro"
                          />
                        </InlineStack>
                      </BlockStack>
                    ) : (
                      <Text as="span" tone="subdued" variant="bodySm">
                        {key.revokedAt ? `Revoked ${formatStamp(key.revokedAt)}` : "—"}
                      </Text>
                    )}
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

function KeyLimitForm({ item }: { item: StoreKeyView }) {
  const [monthlyLimit, setMonthlyLimit] = useState(
    item.monthlyLimit == null ? "" : String(item.monthlyLimit),
  );
  const [dailyLimit, setDailyLimit] = useState(
    item.dailyLimit == null ? "" : String(item.dailyLimit),
  );
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="update_anthropic_key_limits" />
      <input type="hidden" name="keyId" value={item.id} />
      <InlineStack gap="200" blockAlign="end" wrap>
        <TextField
          label="Monthly cap"
          name="monthlyLimit"
          type="number"
          min={0}
          value={monthlyLimit}
          onChange={setMonthlyLimit}
          autoComplete="off"
        />
        <TextField
          label="Daily cap"
          name="dailyLimit"
          type="number"
          min={0}
          value={dailyLimit}
          onChange={setDailyLimit}
          autoComplete="off"
        />
        <Button submit size="micro">
          Save limits
        </Button>
      </InlineStack>
    </Form>
  );
}
