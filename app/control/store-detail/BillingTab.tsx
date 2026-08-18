import { useCallback, useEffect, useRef, useState } from "react";
import { Form, useNavigation, useSubmit } from "react-router";
import {
  Badge,
  BlockStack,
  Button,
  Card,
  ChoiceList,
  DescriptionList,
  Divider,
  InlineGrid,
  InlineStack,
  Layout,
  Link as PolarisLink,
  Modal,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import {
  ConfirmAction,
  formatMoneyAmount,
  formatNumber,
  useFormatStamp,
  serviceBadge,
  subscriptionBadge,
} from "../polaris";
import { SUBSCRIPTION_STATUSES } from "../types";
import { LimitsForm } from "./LimitsForm";
import { MetricCard } from "./MetricCard";
import type { StoreTabProps } from "./types";

export function BillingTab({ data, can }: StoreTabProps) {
  const formatStamp = useFormatStamp();
  const { account } = data;
  const [status, setStatus] = useState<string>(account.subscriptionStatus);
  const [trialDays, setTrialDays] = useState("7");
  const [price, setPrice] = useState(String(account.monthlyPriceCents));
  const canEdit = can("can_edit_subscriptions");
  const canViewCost = can("can_view_cost");
  const currency = account.currency ?? "USD";

  return (
    <Layout>
      <Layout.Section>
        <BlockStack gap="400">
          <InlineGrid columns={{ xs: 1, sm: 3 }} gap="300">
            <MetricCard
              label="Current plan"
              value={account.planName ?? "No plan"}
              detail={
                <>
                  {`${formatMoneyAmount(account.monthlyPriceCents, currency)} per month`}
                  {account.planId && can("can_view_billing") ? (
                    <>
                      {" · "}
                      <PolarisLink url={`/control/plans/${account.planId}`}>
                        View plan
                      </PolarisLink>
                    </>
                  ) : null}
                </>
              }
            />
            <MetricCard
              label="Subscription"
              value={<Badge {...subscriptionBadge(account.subscriptionStatus)} />}
              detail={
                account.trialEndsAt
                  ? `Trial ends ${formatStamp(account.trialEndsAt)}`
                  : "Commercial access status"
              }
            />
            <MetricCard
              label="Service"
              value={<Badge {...serviceBadge(account.serviceStatus)} />}
              detail="Whether Merchkit is operating for this store"
            />
          </InlineGrid>

          {canEdit ? (
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between" blockAlign="start" wrap>
                  <BlockStack gap="150">
                    <Text as="h2" variant="headingMd">Subscription management</Text>
                    <Text as="p" variant="bodySm" tone="subdued">
                      Plan and commercial access are independent of the service state managed on the Settings tab.
                    </Text>
                  </BlockStack>
                  <Badge {...subscriptionBadge(account.subscriptionStatus)} />
                </InlineStack>

                <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
                  <AssignPlanForm
                    plans={data.plans}
                    currentPlanId={account.planId ?? ""}
                    hasLimitOverrides={account.hasLimitOverrides}
                  />
                </InlineGrid>

                <Divider />

                <BlockStack gap="100">
                  <Text as="h3" variant="headingSm">Commercial adjustments</Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    Use these only for a time-bound trial extension or an approved account-specific price.
                  </Text>
                </BlockStack>

                <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
                  <Form method="post">
                    <input type="hidden" name="intent" value="set_subscription" />
                    <BlockStack gap="200">
                      <Select
                        label="Subscription status"
                        name="subscriptionStatus"
                        value={status}
                        onChange={setStatus}
                        options={SUBSCRIPTION_STATUSES.map((value) => ({
                          label: subscriptionBadge(value).children,
                          value,
                        }))}
                      />
                      <InlineStack>
                        <Button submit disabled={status === account.subscriptionStatus}>
                          Update status
                        </Button>
                      </InlineStack>
                    </BlockStack>
                  </Form>

                  <Form method="post">
                    <input type="hidden" name="intent" value="extend_trial" />
                    <BlockStack gap="200">
                      <TextField
                        label="Extend trial"
                        name="days"
                        type="number"
                        min={1}
                        value={trialDays}
                        onChange={setTrialDays}
                        suffix="days"
                        helpText={
                          account.trialEndsAt
                            ? `Currently ends ${formatStamp(account.trialEndsAt)}`
                            : "This store is not on a trial."
                        }
                        autoComplete="off"
                      />
                      <InlineStack>
                        <Button submit disabled={!trialDays.trim()}>
                          Extend trial
                        </Button>
                      </InlineStack>
                    </BlockStack>
                  </Form>

                  <Form method="post">
                    <input type="hidden" name="intent" value="custom_price" />
                    <BlockStack gap="200">
                      <TextField
                        label="Custom monthly price"
                        name="customPriceCents"
                        type="number"
                        min={0}
                        value={price}
                        onChange={setPrice}
                        suffix="minor units"
                        helpText={`Currently ${formatMoneyAmount(account.monthlyPriceCents, currency)} per month. Use 0 for approved free access.`}
                        autoComplete="off"
                      />
                      <InlineStack>
                        <Button
                          submit
                          disabled={price === String(account.monthlyPriceCents)}
                        >
                          Set custom price
                        </Button>
                      </InlineStack>
                    </BlockStack>
                  </Form>
                </InlineGrid>
              </BlockStack>
            </Card>
          ) : null}

          {canEdit ? (
            <Card>
                <BlockStack gap="400">
                  <BlockStack gap="150">
                    <Text as="h2" variant="headingMd">
                    Store limit overrides
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    Effective limits are shown below. Open the editor only when this store needs an exception to its plan.
                  </Text>
                </BlockStack>
                <LimitsForm limits={account.limits} />
              </BlockStack>
            </Card>
          ) : null}
        </BlockStack>
      </Layout.Section>

      <Layout.Section variant="oneThird">
        <BlockStack gap="400">
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                Usage this period
              </Text>
              {data.usage.length === 0 ? (
                <Text as="p" variant="bodySm" tone="subdued">
                  No metered usage recorded for the current period.
                </Text>
              ) : (
                <DescriptionList
                  items={data.usage.map((row) => ({
                    term: row.key,
                    description: canViewCost
                      ? `${formatNumber(row.count)} · ${formatMoneyAmount(row.costCents, currency)}`
                      : formatNumber(row.count),
                  }))}
                />
              )}
            </BlockStack>
          </Card>

          {canEdit ? (
            <Card>
              <BlockStack gap="300">
                <BlockStack gap="150">
                  <Text as="h2" variant="headingMd">
                    Access exception
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    Granting free access keeps the subscription active and sets the
                    custom price to zero.
                  </Text>
                </BlockStack>
                <InlineStack>
                  <ConfirmAction
                    intent="free_access"
                    label="Give free access"
                    title="Grant free access?"
                    description="This store's subscription is set to active and its monthly price is set to zero. The change is recorded in the audit log."
                  />
                </InlineStack>
              </BlockStack>
            </Card>
          ) : null}
        </BlockStack>
      </Layout.Section>
    </Layout>
  );
}

function AssignPlanForm({
  plans,
  currentPlanId,
  hasLimitOverrides,
}: {
  plans: { id: string; name: string }[];
  currentPlanId: string;
  hasLimitOverrides: boolean;
}) {
  const submit = useSubmit();
  const navigation = useNavigation();
  const [planId, setPlanId] = useState(currentPlanId);
  const [open, setOpen] = useState(false);
  const [clearOverrides, setClearOverrides] = useState<"yes" | "no">("no");
  const submitting = useRef(false);
  const selected = plans.find((plan) => plan.id === planId);
  const busy =
    navigation.state !== "idle" &&
    navigation.formMethod != null &&
    navigation.formMethod.toUpperCase() !== "GET" &&
    String(navigation.formData?.get("intent") ?? "") === "assign_plan";

  useEffect(() => {
    if (navigation.state === "idle") submitting.current = false;
  }, [navigation.state]);

  const assign = useCallback(
    (clear: boolean) => {
      if (submitting.current || busy) return;
      submitting.current = true;
      const data = new FormData();
      data.set("intent", "assign_plan");
      data.set("planId", planId);
      if (clear) data.set("clearLimitOverrides", "yes");
      submit(data, { method: "post" });
      setOpen(false);
    },
    [busy, planId, submit],
  );

  return (
    <>
      <BlockStack gap="200">
        <Select
          label="Plan"
          name="planId"
          value={planId}
          onChange={setPlanId}
          options={plans.map((plan) => ({
            label: plan.name,
            value: plan.id,
          }))}
        />
        <InlineStack>
          <Button
            variant="primary"
            disabled={planId === currentPlanId || busy}
            loading={busy}
            onClick={() => {
              if (!hasLimitOverrides) {
                assign(false);
                return;
              }
              setClearOverrides("no");
              setOpen(true);
            }}
          >
            Assign plan
          </Button>
        </InlineStack>
      </BlockStack>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Assign ${selected?.name ?? "plan"}?`}
        primaryAction={{
          content: "Assign plan",
          onAction: () => assign(clearOverrides === "yes"),
          disabled: busy,
          loading: busy,
        }}
        secondaryActions={[{ content: "Cancel", onAction: () => setOpen(false) }]}
      >
        <Modal.Section>
          <BlockStack gap="400">
            <Text as="p" variant="bodyMd">
              This store will move to {selected?.name ?? "the selected plan"}.
              It currently has custom limit exceptions.
            </Text>
            <ChoiceList
              title="Remove store limit overrides?"
              choices={[
                {
                  label: "Yes",
                  value: "yes",
                  helpText: "Use this plan's limits",
                },
                {
                  label: "No",
                  value: "no",
                  helpText: "Keep this store's exceptions",
                },
              ]}
              selected={[clearOverrides]}
              onChange={(selectedChoices) =>
                setClearOverrides(selectedChoices[0] === "yes" ? "yes" : "no")
              }
            />
          </BlockStack>
        </Modal.Section>
      </Modal>
    </>
  );
}
