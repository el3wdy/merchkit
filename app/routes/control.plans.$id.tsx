import { useCallback, useEffect, useMemo, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  useActionData,
  useLoaderData,
  useNavigation,
  useSubmit,
} from "react-router";
import type { Plan } from "@prisma/client";
import {
  Badge,
  BlockStack,
  Card,
  Checkbox,
  ContextualSaveBar,
  DescriptionList,
  FormLayout,
  Layout,
  Link as PolarisLink,
  Page,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import prisma from "../db.server";
import { requireStaff } from "../control/auth.server";
import { hasCapability } from "../control/capabilities";
import { savePlanAction } from "../control/plans.server";
import {
  FEATURE_DETAILS,
  LIMIT_FIELDS,
  SERVICE_TOGGLES,
  SUPPORT_OPTIONS,
  formatLimit,
} from "../control/plan-fields";
import {
  FEATURE_KEYS,
  parseFeatures,
  parseLimits,
  type FeatureKey,
} from "../control/types";
import {
  ControlRouteError,
  formatMoneyAmount,
  formatNumber,
  planAvailabilityBadge,
  useActionToast,
} from "../control/polaris";

export const action = async (args: ActionFunctionArgs) => savePlanAction(args);

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const staff = await requireStaff(request, "can_view_billing");
  const plan = await prisma.plan.findUnique({
    where: { id: params.id ?? "" },
  });
  if (!plan) throw new Response("Plan not found", { status: 404 });
  const storeCount = await prisma.shopAccount.count({
    where: { planId: plan.id },
  });
  return {
    plan,
    storeCount,
    canManage: hasCapability(staff.capabilities, "can_manage_config"),
    canViewStores: hasCapability(staff.capabilities, "can_view_stores"),
  };
};

type PlanForm = {
  name: string;
  monthlyPrice: string;
  trialDays: string;
  active: boolean;
  supportLevel: string;
  unlimited: Record<string, boolean>;
  limits: Record<string, string>;
  services: Record<string, boolean>;
  features: Record<FeatureKey, boolean>;
};

type LimitKey = (typeof LIMIT_FIELDS)[number]["key"];

function toForm(plan: Plan): PlanForm {
  const limits = parseLimits(plan.limitsJson);
  const features = parseFeatures(plan.featuresJson);
  return {
    name: plan.name,
    monthlyPrice: (plan.monthlyPriceCents / 100).toFixed(2),
    trialDays: String(plan.trialDays),
    active: plan.active,
    supportLevel: limits.supportLevel || "community",
    unlimited: Object.fromEntries(
      LIMIT_FIELDS.map((field) => [field.key, limits[field.key] === null]),
    ),
    limits: Object.fromEntries(
      LIMIT_FIELDS.map((field) => {
        const value = limits[field.key];
        return [field.key, value === null ? "" : String(value)];
      }),
    ),
    services: Object.fromEntries(
      SERVICE_TOGGLES.map(([key]) => [key, limits[key] === true]),
    ),
    features: FEATURE_KEYS.reduce(
      (next, key) => {
        next[key] = Boolean(features[key]);
        return next;
      },
      {} as Record<FeatureKey, boolean>,
    ),
  };
}

function numberError(value: string, integer = false): string | undefined {
  if (value.trim() === "") return "Enter a value";
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return "Enter 0 or more";
  if (integer && !Number.isInteger(parsed)) return "Enter a whole number";
  return undefined;
}

export default function PlanDetailPage() {
  const { plan, storeCount, canManage, canViewStores } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const submit = useSubmit();
  const navigation = useNavigation();
  useActionToast(actionData);

  const baseline = useMemo(() => toForm(plan), [plan]);
  const [form, setForm] = useState<PlanForm>(baseline);
  useEffect(() => setForm(baseline), [baseline]);

  const saving = navigation.state === "submitting";
  const limits = parseLimits(plan.limitsJson);
  const features = parseFeatures(plan.featuresJson);

  const errors = useMemo(() => {
    const next: {
      name?: string;
      monthlyPrice?: string;
      trialDays?: string;
    } & Partial<Record<LimitKey, string>> = {
      name: form.name.trim() ? undefined : "Enter a plan name",
      monthlyPrice: numberError(form.monthlyPrice),
      trialDays: numberError(form.trialDays, true),
    };
    for (const field of LIMIT_FIELDS) {
      next[field.key] = form.unlimited[field.key]
        ? undefined
        : numberError(form.limits[field.key] ?? "", true);
    }
    return next;
  }, [form]);

  const hasErrors = Boolean(
    errors.name || errors.monthlyPrice || errors.trialDays,
  ) || LIMIT_FIELDS.some((field) => Boolean(errors[field.key]));

  const dirty =
    form.name !== baseline.name ||
    form.monthlyPrice !== baseline.monthlyPrice ||
    form.trialDays !== baseline.trialDays ||
    form.active !== baseline.active ||
    form.supportLevel !== baseline.supportLevel ||
    LIMIT_FIELDS.some((field) => {
      if (form.unlimited[field.key] !== baseline.unlimited[field.key]) {
        return true;
      }
      return form.limits[field.key] !== baseline.limits[field.key];
    }) ||
    SERVICE_TOGGLES.some(([key]) => form.services[key] !== baseline.services[key]) ||
    FEATURE_KEYS.some((key) => form.features[key] !== baseline.features[key]);

  const save = useCallback(() => {
    if (hasErrors || !canManage) return;
    const data = new FormData();
    data.set("id", plan.id);
    data.set("name", form.name.trim());
    data.set("monthlyPrice", form.monthlyPrice);
    data.set("trialDays", form.trialDays);
    if (form.active) data.set("active", "on");
    data.set("supportLevel", form.supportLevel);
    for (const field of LIMIT_FIELDS) {
      data.set(field.key, form.limits[field.key] ?? "");
      if (form.unlimited[field.key]) data.set(`${field.key}Unlimited`, "on");
    }
    for (const [key] of SERVICE_TOGGLES) {
      if (form.services[key]) data.set(key, "on");
    }
    for (const key of FEATURE_KEYS) {
      if (form.features[key]) data.set(`feature_${key}`, "on");
    }
    submit(data, { method: "post" });
  }, [canManage, form, hasErrors, plan.id, submit]);

  return (
    <Page fullWidth
      backAction={{ content: "Plans", url: "/control/plans" }}
      title={plan.name}
      subtitle={plan.handle}
      titleMetadata={<Badge {...planAvailabilityBadge(plan.active)} />}
      secondaryActions={
        canViewStores
          ? [
              {
                content: "View stores",
                url: `/control/stores?planId=${plan.id}`,
              },
            ]
          : undefined
      }
    >
      {canManage && dirty ? (
        <ContextualSaveBar
          message="Unsaved changes"
          saveAction={{
            content: "Save",
            onAction: save,
            loading: saving,
            disabled: hasErrors,
          }}
          discardAction={{
            content: "Discard",
            onAction: () => setForm(baseline),
            discardConfirmationModal: true,
          }}
        />
      ) : null}

      <Layout>
        <Layout.AnnotatedSection
          title="Pricing"
          description="What merchants see and pay. The handle is a stable internal reference and cannot be changed."
        >
          <Card>
            {canManage ? (
              <FormLayout>
                <TextField
                  label="Name"
                  value={form.name}
                  onChange={(value) =>
                    setForm((current) => ({ ...current, name: value }))
                  }
                  autoComplete="off"
                  requiredIndicator
                  error={errors.name}
                />
                <FormLayout.Group>
                  <TextField
                    label={`Monthly price (${plan.currency})`}
                    type="number"
                    min={0}
                    step={0.01}
                    inputMode="decimal"
                    value={form.monthlyPrice}
                    onChange={(value) =>
                      setForm((current) => ({ ...current, monthlyPrice: value }))
                    }
                    autoComplete="off"
                    error={errors.monthlyPrice}
                  />
                  <TextField
                    label="Trial duration"
                    type="number"
                    min={0}
                    step={1}
                    suffix="days"
                    value={form.trialDays}
                    onChange={(value) =>
                      setForm((current) => ({ ...current, trialDays: value }))
                    }
                    autoComplete="off"
                    error={errors.trialDays}
                  />
                </FormLayout.Group>
                <Checkbox
                  label="Available for new subscriptions"
                  helpText="Turning this off leaves existing subscriptions unchanged."
                  checked={form.active}
                  onChange={(checked) =>
                    setForm((current) => ({ ...current, active: checked }))
                  }
                />
                <Text as="p" variant="bodySm" tone="subdued">
                  {canViewStores ? (
                    <>
                      <PolarisLink url={`/control/stores?planId=${plan.id}`}>
                        {`${formatNumber(storeCount)} ${
                          storeCount === 1 ? "store" : "stores"
                        }`}
                      </PolarisLink>
                      {" on this plan."}
                    </>
                  ) : (
                    `${formatNumber(storeCount)} ${
                      storeCount === 1 ? "store is" : "stores are"
                    } on this plan.`
                  )}
                </Text>
              </FormLayout>
            ) : (
              <DescriptionList
                items={[
                  { term: "Handle", description: plan.handle },
                  {
                    term: "Price",
                    description: `${formatMoneyAmount(plan.monthlyPriceCents, plan.currency)} / month`,
                  },
                  {
                    term: "Trial",
                    description:
                      plan.trialDays > 0 ? `${plan.trialDays} days` : "None",
                  },
                  {
                    term: "Stores",
                    description: formatNumber(storeCount),
                  },
                ]}
              />
            )}
          </Card>
        </Layout.AnnotatedSection>

        <Layout.AnnotatedSection
          title="Limits"
          description="Included monthly capacity. Unlimited means the plan has no cap."
        >
          <Card>
            {canManage ? (
              <FormLayout>
                {LIMIT_FIELDS.map((field) => (
                  <FormLayout.Group key={field.key} condensed>
                    <TextField
                      label={field.label}
                      type="number"
                      min={0}
                      step={1}
                      value={form.limits[field.key] ?? ""}
                      onChange={(value) =>
                        setForm((current) => ({
                          ...current,
                          limits: { ...current.limits, [field.key]: value },
                        }))
                      }
                      disabled={form.unlimited[field.key]}
                      helpText={field.help}
                      autoComplete="off"
                      error={errors[field.key]}
                    />
                    <Checkbox
                      label={`Unlimited ${field.label.toLowerCase()}`}
                      checked={Boolean(form.unlimited[field.key])}
                      disabled={"allowUnlimited" in field && field.allowUnlimited === false}
                      onChange={(checked) =>
                        setForm((current) => ({
                          ...current,
                          unlimited: {
                            ...current.unlimited,
                            [field.key]:
                              "allowUnlimited" in field && field.allowUnlimited === false
                                ? false
                                : checked,
                          },
                        }))
                      }
                    />
                  </FormLayout.Group>
                ))}
              </FormLayout>
            ) : (
              <DescriptionList
                items={LIMIT_FIELDS.map((field) => ({
                  term: field.label,
                  description: formatLimit(limits[field.key]),
                }))}
              />
            )}
          </Card>
        </Layout.AnnotatedSection>

        <Layout.AnnotatedSection
          title="Services"
          description="Service level included for merchants on this plan."
        >
          <Card>
            {canManage ? (
              <BlockStack gap="300">
                {SERVICE_TOGGLES.map(([key, label, description]) => (
                  <Checkbox
                    key={key}
                    label={label}
                    helpText={description}
                    checked={Boolean(form.services[key])}
                    onChange={(checked) =>
                      setForm((current) => ({
                        ...current,
                        services: { ...current.services, [key]: checked },
                      }))
                    }
                  />
                ))}
                <Select
                  label="Support level"
                  options={SUPPORT_OPTIONS}
                  value={form.supportLevel}
                  onChange={(value) =>
                    setForm((current) => ({ ...current, supportLevel: value }))
                  }
                />
              </BlockStack>
            ) : (
              <DescriptionList
                items={[
                  ...SERVICE_TOGGLES.map(([key, label]) => ({
                    term: label,
                    description: limits[key] ? "Included" : "Not included",
                  })),
                  { term: "Support", description: limits.supportLevel },
                ]}
              />
            )}
          </Card>
        </Layout.AnnotatedSection>

        <Layout.AnnotatedSection
          title="Features"
          description="Functionality merchants receive by default. Store-level overrides remain available on the store."
        >
          <Card>
            {canManage ? (
              <BlockStack gap="300">
                {FEATURE_KEYS.map((key) => (
                  <Checkbox
                    key={key}
                    label={FEATURE_DETAILS[key].label}
                    helpText={FEATURE_DETAILS[key].description}
                    checked={form.features[key]}
                    onChange={(checked) =>
                      setForm((current) => ({
                        ...current,
                        features: { ...current.features, [key]: checked },
                      }))
                    }
                  />
                ))}
              </BlockStack>
            ) : (
              <DescriptionList
                items={FEATURE_KEYS.map((key) => ({
                  term: FEATURE_DETAILS[key].label,
                  description: features[key] ? "On" : "Off",
                }))}
              />
            )}
          </Card>
        </Layout.AnnotatedSection>
      </Layout>
    </Page>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
