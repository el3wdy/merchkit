import { useState } from "react";
import { Form } from "react-router";
import {
  Badge,
  BlockStack,
  Button,
  Card,
  Checkbox,
  FormLayout,
  IndexTable,
  InlineStack,
  Layout,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import { ConfirmAction, PermissionDenied, useFormatStamp, labelFor, serviceBadge } from "../polaris";
import { FEATURE_KEYS, SERVICE_STATUSES } from "../types";
import type { StoreTabProps } from "./types";

export function SettingsTab({ data, can }: StoreTabProps) {
  const formatStamp = useFormatStamp();
  const { account } = data;
  const [serviceStatus, setServiceStatus] = useState<string>(account.serviceStatus);
  const [publishEnabled, setPublishEnabled] = useState(account.publishEnabled);
  const [webhookEnabled, setWebhookEnabled] = useState(account.webhookProcessingEnabled);
  const [isInternal, setIsInternal] = useState(account.isInternal);
  const [isTest, setIsTest] = useState(account.isTest);
  const [assignedStaffId, setAssignedStaffId] = useState(account.assignedStaffId ?? "");
  const [priority, setPriority] = useState(account.priority ?? "");
  const [tags, setTags] = useState(account.tags);
  const [followUpAt, setFollowUpAt] = useState(
    account.followUpAt ? account.followUpAt.slice(0, 10) : "",
  );
  const [note, setNote] = useState("");

  const canManageService = can("can_manage_service");
  const canEditStore = can("can_edit_stores");
  const canManageFlags = can("can_manage_feature_flags");

  return (
    <Layout>
      <Layout.AnnotatedSection
        title="Service state"
        description="Controls whether Merchkit operates for this store, independently of the merchant's commercial subscription."
      >
        <Card>
          {canManageService ? (
            <Form method="post">
              <input type="hidden" name="intent" value="set_service" />
              <FormLayout>
                <Select
                  label="Service status"
                  name="serviceStatus"
                  value={serviceStatus}
                  onChange={setServiceStatus}
                  options={SERVICE_STATUSES.map((value) => ({
                    label: serviceBadge(value).children,
                    value,
                  }))}
                  helpText="Suspending or blocking a store stops all processing for that merchant."
                />
                <InlineStack gap="200" blockAlign="center">
                  <Button
                    submit
                    variant="primary"
                    disabled={serviceStatus === account.serviceStatus}
                  >
                    Update service status
                  </Button>
                  <Badge {...serviceBadge(account.serviceStatus)} />
                </InlineStack>
              </FormLayout>
            </Form>
          ) : (
            <BlockStack gap="200">
              <InlineStack gap="200">
                <Badge {...serviceBadge(account.serviceStatus)} />
              </InlineStack>
              <Text as="p" variant="bodySm" tone="subdued">
                You do not have permission to change the service state for this store.
              </Text>
            </BlockStack>
          )}
        </Card>
      </Layout.AnnotatedSection>

      <Layout.AnnotatedSection
        title="Processing"
        description="Turn individual pipelines off when troubleshooting a merchant issue."
      >
        <Card>
          {canManageService ? (
            <Form method="post">
              <input type="hidden" name="intent" value="set_processing" />
              <FormLayout>
                <Checkbox
                  label="Metafield publishing"
                  name="publishEnabled"
                  checked={publishEnabled}
                  onChange={setPublishEnabled}
                  helpText="Writes relationship values back to the merchant's Shopify store."
                />
                <Checkbox
                  label="Webhook processing"
                  name="webhookProcessingEnabled"
                  checked={webhookEnabled}
                  onChange={setWebhookEnabled}
                  helpText="Processes incoming Shopify catalog events for this store."
                />
                <InlineStack>
                  <Button submit variant="primary">
                    Save processing settings
                  </Button>
                </InlineStack>
              </FormLayout>
            </Form>
          ) : (
            <Text as="p" variant="bodySm" tone="subdued">
              You do not have permission to change processing settings.
            </Text>
          )}
        </Card>
      </Layout.AnnotatedSection>

      <Layout.AnnotatedSection
        title="Account flags"
        description="Internal and test stores are excluded from revenue and usage reporting."
      >
        <Card>
          {canEditStore ? (
            <Form method="post">
              <input type="hidden" name="intent" value="set_flags" />
              <FormLayout>
                <Checkbox
                  label="Internal store"
                  name="isInternal"
                  checked={isInternal}
                  onChange={setIsInternal}
                />
                <Checkbox
                  label="Test store"
                  name="isTest"
                  checked={isTest}
                  onChange={setIsTest}
                />
                <InlineStack>
                  <Button submit variant="primary">
                    Save flags
                  </Button>
                </InlineStack>
              </FormLayout>
            </Form>
          ) : (
            <Text as="p" variant="bodySm" tone="subdued">
              You do not have permission to change account flags.
            </Text>
          )}
        </Card>
      </Layout.AnnotatedSection>

      <Layout.AnnotatedSection
        title="Feature overrides"
        description="Force a feature on or off for this store, overriding what its plan allows. Leave on plan default unless there is a specific reason."
      >
        {canManageFlags ? (
          <Card padding="0">
            <IndexTable
              resourceName={{ singular: "feature", plural: "features" }}
              itemCount={FEATURE_KEYS.length}
              selectable={false}
              headings={[
                { title: "Feature" },
                { title: "Effective" },
                { title: "Override" },
              ]}
            >
              {FEATURE_KEYS.map((key, index) => {
                const override =
                  data.overrides.find((row) => row.featureKey === key)?.mode ?? "default";
                return (
                  <IndexTable.Row id={key} key={key} position={index}>
                    <IndexTable.Cell>
                      <Text as="span" fontWeight="semibold">
                        {labelFor(key)}
                      </Text>
                    </IndexTable.Cell>
                    <IndexTable.Cell>
                      <Badge tone={data.features[key] ? "success" : undefined}>
                        {data.features[key] ? "On" : "Off"}
                      </Badge>
                    </IndexTable.Cell>
                    <IndexTable.Cell>
                      <FeatureOverrideForm featureKey={key} mode={override} />
                    </IndexTable.Cell>
                  </IndexTable.Row>
                );
              })}
            </IndexTable>
          </Card>
        ) : (
          <PermissionDenied
            resource="feature overrides"
            capability="Manage feature flags"
          />
        )}
      </Layout.AnnotatedSection>

      <Layout.AnnotatedSection
        title="Support ownership"
        description="Who owns this merchant relationship, and when to follow up next."
      >
        <Card>
          {canEditStore ? (
            <Form method="post">
              <input type="hidden" name="intent" value="support_fields" />
              <FormLayout>
                <FormLayout.Group>
                  <Select
                    label="Assigned staff"
                    name="assignedStaffId"
                    value={assignedStaffId}
                    onChange={setAssignedStaffId}
                    options={[
                      { label: "Unassigned", value: "" },
                      ...data.staffUsers.map((person) => ({
                        label: person.name,
                        value: person.id,
                      })),
                    ]}
                  />
                  <TextField
                    label="Priority"
                    name="priority"
                    value={priority}
                    onChange={setPriority}
                    autoComplete="off"
                  />
                </FormLayout.Group>
                <FormLayout.Group>
                  <TextField
                    label="Tags"
                    name="tags"
                    value={tags}
                    onChange={setTags}
                    helpText="Comma separated."
                    autoComplete="off"
                  />
                  <TextField
                    label="Follow up on"
                    name="followUpAt"
                    type="date"
                    value={followUpAt}
                    onChange={setFollowUpAt}
                    helpText={
                      account.followUpAt
                        ? `Currently ${formatStamp(account.followUpAt)}`
                        : "No follow-up scheduled."
                    }
                    autoComplete="off"
                  />
                </FormLayout.Group>
                <InlineStack>
                  <Button submit variant="primary">
                    Save support details
                  </Button>
                </InlineStack>
              </FormLayout>
            </Form>
          ) : (
            <Text as="p" variant="bodySm" tone="subdued">
              You do not have permission to edit support details.
            </Text>
          )}
        </Card>
      </Layout.AnnotatedSection>

      <Layout.AnnotatedSection
        title="Internal notes"
        description="Visible only to Merchkit staff. Never shown to the merchant."
      >
        <BlockStack gap="400">
          <Card>
            <Form method="post">
              <input type="hidden" name="intent" value="add_note" />
              <FormLayout>
                <TextField
                  label="Add a note"
                  name="body"
                  value={note}
                  onChange={setNote}
                  multiline={4}
                  placeholder="What happened, and what did you do about it?"
                  autoComplete="off"
                />
                <InlineStack>
                  <Button submit variant="primary" disabled={!note.trim()}>
                    Add note
                  </Button>
                </InlineStack>
              </FormLayout>
            </Form>
          </Card>

          {data.notes.length > 0 ? (
            <Card padding="0">
              <IndexTable
                resourceName={{ singular: "note", plural: "notes" }}
                itemCount={data.notes.length}
                selectable={false}
                headings={[{ title: "When" }, { title: "Staff" }, { title: "Note" }]}
              >
                {data.notes.map((item, index) => (
                  <IndexTable.Row id={item.id} key={item.id} position={index}>
                    <IndexTable.Cell>{formatStamp(item.createdAt)}</IndexTable.Cell>
                    <IndexTable.Cell>{item.staffName}</IndexTable.Cell>
                    <IndexTable.Cell>{item.body}</IndexTable.Cell>
                  </IndexTable.Row>
                ))}
              </IndexTable>
            </Card>
          ) : null}
        </BlockStack>
      </Layout.AnnotatedSection>

      {can("can_impersonate_store") ? (
        <Layout.AnnotatedSection
          title="Impersonation"
          description="Start an audited support session for this store. You stay in Merchkit; the session is attributed to your staff account."
        >
          <Card>
            <InlineStack>
              <ConfirmAction
                intent="impersonate"
                label="Start support session"
                title="Start a support session for this store?"
                description="You stay in Merchkit with this store in context. The session start is written to the audit log and attributed to your staff account."
              />
            </InlineStack>
          </Card>
        </Layout.AnnotatedSection>
      ) : null}
    </Layout>
  );
}

function FeatureOverrideForm({
  featureKey,
  mode,
}: {
  featureKey: string;
  mode: string;
}) {
  const [value, setValue] = useState(mode);
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="feature_override" />
      <input type="hidden" name="featureKey" value={featureKey} />
      <InlineStack gap="200" blockAlign="center" wrap={false}>
        <Select
          label="Override"
          labelHidden
          name="mode"
          value={value}
          onChange={setValue}
          options={[
            { label: "Plan default", value: "default" },
            { label: "Force on", value: "enable" },
            { label: "Force off", value: "disable" },
          ]}
        />
        <Button submit size="micro" disabled={value === mode}>
          Save
        </Button>
      </InlineStack>
    </Form>
  );
}
