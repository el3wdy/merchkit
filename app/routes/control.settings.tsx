import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  useActionData,
  useLoaderData,
  useNavigation,
  useSubmit,
} from "react-router";
import {
  Banner,
  Badge,
  Button,
  Card,
  Checkbox,
  BlockStack,
  ContextualSaveBar,
  FormLayout,
  IndexTable,
  InlineStack,
  Layout,
  Link as PolarisLink,
  Modal,
  Page,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import prisma from "../db.server";
import { clientIp, requireStaff } from "../control/auth.server";
import { loadPlatformSettings, savePlatformSettings, validatePlatformSettings } from "../control/config";
import { writeAudit } from "../control/audit";
import { storeIdMap } from "../control/accounts";
import { storeHrefForShop } from "../control/store-urls";
import { hasCapability } from "../control/capabilities";
import { FEATURE_KEYS, parseFeatures, type FeatureKey } from "../control/types";
import { TIMEZONE_SELECT_OPTIONS, resolveTimeZone } from "../control/timezones";
import { formatUtcStamp } from "../format";
import {
  formatNumber,
  labelFor,
  PermissionDenied,
  ResourceEmptyState,
  useActionToast,
} from "../control/polaris";
import { ControlRouteError } from "../control/polaris/RouteError";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const staff = await requireStaff(request, "can_manage_config");
  const canManageFlags = hasCapability(
    staff.capabilities,
    "can_manage_feature_flags",
  );
  const url = new URL(request.url);
  const [
    settings,
    plans,
    overrides,
    runningJobs,
    failedWebhooks,
    lastSuccessfulJob,
    recentConfigChanges,
  ] = await Promise.all([
    loadPlatformSettings(),
    prisma.plan.findMany({
      select: {
        handle: true,
        name: true,
        active: true,
        featuresJson: true,
      },
      orderBy: { sortOrder: "asc" },
    }),
    canManageFlags
      ? prisma.featureOverride.findMany({ take: 200 })
      : Promise.resolve([]),
    prisma.jobRun.count({ where: { status: "running" } }),
    prisma.webhookEvent.count({ where: { status: "failed" } }),
    prisma.jobRun.findFirst({
      where: { status: "success" },
      orderBy: { finishedAt: "desc" },
      select: { finishedAt: true },
    }),
    prisma.auditLog.findMany({
      where: { action: "update_platform_config" },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { id: true, actor: true, oldValue: true, newValue: true, createdAt: true },
    }),
  ]);
  const storeIds = await storeIdMap(overrides.map((row) => row.shop));

  // Feature defaults live on each plan, so the platform-wide default for a
  // feature is "which plans turn it on". Resolved here so the table can show
  // on/off at a glance instead of a bare list of feature keys.
  const activePlans = plans.filter((plan) => plan.active);
  const featureDefaults = FEATURE_KEYS.map((key) => {
    const enabledOn = activePlans
      .filter((plan) => parseFeatures(plan.featuresJson)[key])
      .map((plan) => plan.name);
    return {
      key,
      enabledOn,
      overrideCount: overrides.filter((row) => row.featureKey === key).length,
    };
  });

  return {
    settings,
    plans: plans.map(({ handle, name, active }) => ({ handle, name, active })),
    overrides,
    featureDefaults,
    activePlanCount: activePlans.length,
    operationalStatus: {
      runningJobs,
      failedWebhooks,
      lastSuccessfulJobAt: lastSuccessfulJob?.finishedAt ?? null,
    },
    recentConfigChanges,
    section: url.searchParams.get("section") ?? "",
    canManageFlags,
    storeIds,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const staff = await requireStaff(request, "can_manage_config");
  const form = await request.formData();
  const previous = await loadPlatformSettings();
  const settings = validatePlatformSettings({
    trialDays: Number(form.get("trialDays") ?? 14),
    acceptingNewInstallations: form.get("acceptingNewInstallations") === "true",
    allowReinstallsWhenClosed: form.get("allowReinstallsWhenClosed") === "true",
    defaultPlanHandle: String(form.get("defaultPlanHandle") ?? "starter"),
    jobConcurrency: Number(form.get("jobConcurrency") ?? 2),
    rebuildDailyCap: Number(form.get("rebuildDailyCap") ?? 24),
    webhookStaleHours: Number(form.get("webhookStaleHours") ?? 24),
    catalogStaleHours: Number(form.get("catalogStaleHours") ?? 72),
    confidenceThreshold: Number(form.get("confidenceThreshold") ?? 0.4),
    aiProvider: String(form.get("aiProvider") ?? "none"),
    aiModel: String(form.get("aiModel") ?? "none"),
    retentionDays: Number(form.get("retentionDays") ?? 90),
    timezone: resolveTimeZone(String(form.get("timezone") ?? "")),
  });
  const defaultPlan = await prisma.plan.findFirst({
    where: { handle: settings.defaultPlanHandle, active: true },
    select: { id: true },
  });
  if (!defaultPlan) return { ok: false, message: "Choose an active default plan" };
  await savePlatformSettings(settings);
  await writeAudit({
    staff,
    action: "update_platform_config",
    oldValue: previous,
    newValue: settings,
    ip: clientIp(request),
  });
  return { ok: true, message: "Settings saved" };
};

type SettingsForm = {
  acceptingNewInstallations: boolean;
  allowReinstallsWhenClosed: boolean;
  defaultPlanHandle: string;
  trialDays: string;
  jobConcurrency: string;
  rebuildDailyCap: string;
  webhookStaleHours: string;
  catalogStaleHours: string;
  confidenceThreshold: string;
  aiProvider: string;
  aiModel: string;
  retentionDays: string;
  timezone: string;
};

const FIELD_KEYS = [
  "acceptingNewInstallations",
  "allowReinstallsWhenClosed",
  "defaultPlanHandle",
  "trialDays",
  "jobConcurrency",
  "rebuildDailyCap",
  "webhookStaleHours",
  "catalogStaleHours",
  "confidenceThreshold",
  "aiProvider",
  "aiModel",
  "retentionDays",
  "timezone",
] as const satisfies ReadonlyArray<keyof SettingsForm>;

function toFormState(
  settings: Awaited<ReturnType<typeof loadPlatformSettings>>,
): SettingsForm {
  return {
    acceptingNewInstallations: settings.acceptingNewInstallations,
    allowReinstallsWhenClosed: settings.allowReinstallsWhenClosed,
    defaultPlanHandle: settings.defaultPlanHandle,
    trialDays: String(settings.trialDays),
    jobConcurrency: String(settings.jobConcurrency),
    rebuildDailyCap: String(settings.rebuildDailyCap),
    webhookStaleHours: String(settings.webhookStaleHours),
    catalogStaleHours: String(settings.catalogStaleHours),
    confidenceThreshold: String(settings.confidenceThreshold),
    aiProvider: settings.aiProvider === "anthropic" ? "anthropic" : "none",
    aiModel: settings.aiModel,
    retentionDays: String(settings.retentionDays),
    timezone: resolveTimeZone(settings.timezone),
  };
}

const CONFIG_CHANGE_LABELS: Partial<Record<keyof SettingsForm, string>> = {
  acceptingNewInstallations: "Registration access",
  allowReinstallsWhenClosed: "Reinstall access",
  defaultPlanHandle: "Default plan",
  trialDays: "Trial length",
  jobConcurrency: "Job concurrency",
  rebuildDailyCap: "Daily rebuild cap",
  webhookStaleHours: "Webhook threshold",
  catalogStaleHours: "Catalog threshold",
  confidenceThreshold: "Confidence threshold",
  aiProvider: "AI provider",
  aiModel: "AI model",
  retentionDays: "Retention period",
  timezone: "Console timezone",
};

function configChangeSummary(oldValue: string | null, newValue: string | null) {
  try {
    const before = oldValue ? (JSON.parse(oldValue) as Partial<SettingsForm>) : {};
    const after = newValue ? (JSON.parse(newValue) as Partial<SettingsForm>) : {};
    const changed = (Object.keys(CONFIG_CHANGE_LABELS) as Array<keyof SettingsForm>)
      .filter((key) => before[key] !== after[key])
      .map((key) => CONFIG_CHANGE_LABELS[key])
      .filter((label): label is string => Boolean(label));
    if (changed.length === 0) return "Platform settings saved";
    return `${changed.slice(0, 3).join(" · ")}${changed.length > 3 ? ` +${changed.length - 3}` : ""}`;
  } catch {
    return "Platform settings saved";
  }
}

function numberError(
  value: string,
  options: { min?: number; max?: number; integer?: boolean },
): string | undefined {
  if (value.trim() === "") return "Enter a value";
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return "Enter a number";
  if (options.integer && !Number.isInteger(parsed)) {
    return "Enter a whole number";
  }
  if (options.min != null && parsed < options.min) {
    return `Enter ${options.min} or more`;
  }
  if (options.max != null && parsed > options.max) {
    return `Enter ${options.max} or less`;
  }
  return undefined;
}

export default function SettingsPage() {
  const {
    settings,
    plans,
    overrides,
    featureDefaults,
    activePlanCount,
    operationalStatus,
    recentConfigChanges,
    section,
    canManageFlags,
    storeIds,
  } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const submit = useSubmit();
  const navigation = useNavigation();

  useActionToast(actionData);

  const baseline = useMemo(() => toFormState(settings), [settings]);
  const [form, setForm] = useState<SettingsForm>(baseline);
  const [confirmCloseRegistration, setConfirmCloseRegistration] = useState(false);

  useEffect(() => {
    if (!section) return;
    document.getElementById(section)?.scrollIntoView({ block: "start" });
  }, [section]);

  const set = useCallback(
    (key: keyof SettingsForm) => (value: string) =>
      setForm((current) => ({ ...current, [key]: value })),
    [],
  );

  const errors = useMemo(() => {
    return {
      acceptingNewInstallations: undefined,
      allowReinstallsWhenClosed: undefined,
      defaultPlanHandle: form.defaultPlanHandle ? undefined : "Choose a plan",
      trialDays: numberError(form.trialDays, { min: 0, integer: true }),
      jobConcurrency: numberError(form.jobConcurrency, { min: 1, integer: true }),
      rebuildDailyCap: numberError(form.rebuildDailyCap, {
        min: 0,
        integer: true,
      }),
      webhookStaleHours: numberError(form.webhookStaleHours, {
        min: 1,
        integer: true,
      }),
      catalogStaleHours: numberError(form.catalogStaleHours, {
        min: 1,
        integer: true,
      }),
      confidenceThreshold: numberError(form.confidenceThreshold, {
        min: 0,
        max: 1,
      }),
      aiProvider:
        form.aiProvider === "none" || form.aiProvider === "anthropic"
          ? undefined
          : "Choose a provider",
      aiModel: form.aiModel.trim() ? undefined : "Enter a model reference",
      retentionDays: numberError(form.retentionDays, { min: 1, integer: true }),
      timezone: form.timezone ? undefined : "Choose a timezone",
    } satisfies Record<keyof SettingsForm, string | undefined>;
  }, [form]);

  const hasErrors = FIELD_KEYS.some((key) => Boolean(errors[key]));
  const dirty = FIELD_KEYS.some((key) => form[key] !== baseline[key]);
  const saving = navigation.state === "submitting";

  const save = useCallback(() => {
    if (hasErrors) return;
    const data = new FormData();
    for (const key of FIELD_KEYS) {
      const value = form[key];
      data.set(key, typeof value === "string" ? value.trim() : String(value));
    }
    submit(data, { method: "post" });
  }, [form, hasErrors, submit]);

  const discard = useCallback(() => setForm(baseline), [baseline]);

  const changeInstallationAccess = useCallback((checked: boolean) => {
    if (!checked && form.acceptingNewInstallations) {
      setConfirmCloseRegistration(true);
      return;
    }
    setForm((current) => ({ ...current, acceptingNewInstallations: checked }));
  }, [form.acceptingNewInstallations]);

  const planOptions = useMemo(() => {
    const known = plans.some((plan) => plan.handle === settings.defaultPlanHandle);
    return [
      ...(known
        ? []
        : [
            {
              label: `${settings.defaultPlanHandle} (missing)`,
              value: settings.defaultPlanHandle,
            },
          ]),
      ...plans.map((plan) => ({
        label: plan.active ? plan.name : `${plan.name} (inactive)`,
        value: plan.handle,
        disabled: !plan.active,
      })),
    ];
  }, [plans, settings.defaultPlanHandle]);

  return (
    <Page fullWidth
      title="Platform configuration"
      subtitle="Manage onboarding, commercial defaults, operational capacity, and platform safeguards."
    >
      {dirty ? (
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
            onAction: discard,
            discardConfirmationModal: true,
          }}
        />
      ) : null}

      <Layout>
        <Layout.Section>
          <BlockStack gap="300">
            <Card>
              <BlockStack gap="400">
                <InlineStack align="space-between" blockAlign="center" wrap>
                  <BlockStack gap="100">
                    <Text as="h2" variant="headingMd">Installation access</Text>
                    <Text as="p" variant="bodyMd" tone="subdued">
                      {form.acceptingNewInstallations
                        ? "New Shopify stores can install Merchkit."
                        : form.allowReinstallsWhenClosed
                          ? "New Shopify stores are blocked. Existing stores can reconnect."
                          : "New stores and existing-store reinstalls are blocked."}
                    </Text>
                  </BlockStack>
                  <Badge tone={form.acceptingNewInstallations ? "success" : "critical"}>
                    {form.acceptingNewInstallations ? "Open" : "Closed"}
                  </Badge>
                </InlineStack>
                <InlineStack gap="200" wrap>
                  <Button url="#access-controls">Manage access controls</Button>
                  <Button url="/control/stores" variant="plain">View stores</Button>
                </InlineStack>
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">Operational status</Text>
                <InlineStack gap="600" wrap>
                  <StatusMetric
                    label="Running jobs"
                    value={formatNumber(operationalStatus.runningJobs)}
                    detail={operationalStatus.runningJobs === 0 ? "Queue is idle" : "Work currently leased"}
                    tone={operationalStatus.runningJobs === 0 ? undefined : "attention"}
                  />
                  <StatusMetric
                    label="Failed webhooks"
                    value={formatNumber(operationalStatus.failedWebhooks)}
                    detail={operationalStatus.failedWebhooks === 0 ? "No delivery failures" : "Needs review"}
                    tone={operationalStatus.failedWebhooks === 0 ? "success" : "critical"}
                  />
                  <StatusMetric
                    label="Active plans"
                    value={formatNumber(activePlanCount)}
                    detail="Available for new installs"
                    tone={activePlanCount > 0 ? "success" : "critical"}
                  />
                  <StatusMetric
                    label="Last successful job"
                    value={operationalStatus.lastSuccessfulJobAt ? "Recorded" : "None"}
                    detail={operationalStatus.lastSuccessfulJobAt
                      ? formatUtcStamp(operationalStatus.lastSuccessfulJobAt, "—", form.timezone)
                      : "No completed job on record"}
                    tone={operationalStatus.lastSuccessfulJobAt ? "success" : "attention"}
                  />
                </InlineStack>
              </BlockStack>
            </Card>

            {!form.acceptingNewInstallations ? (
              <Banner tone="warning" title="New store registration is closed">
                <p>
                  Unknown shops are rejected at the server boundary. Existing-store reinstalls are {form.allowReinstallsWhenClosed ? "allowed" : "also blocked"}.
                </p>
              </Banner>
            ) : null}
          </BlockStack>
        </Layout.Section>

        <SettingsSection
          id="onboarding"
          title="Access and onboarding"
          description="Control the platform policy applied when Shopify stores begin installation."
        >
          <Card>
            <Text as="p" variant="bodyMd" tone="subdued">
              The current installation policy is shown above. Change it in Access controls after reviewing the operational impact.
            </Text>
          </Card>
        </SettingsSection>

        <SettingsSection
          id="display"
          title="Console display"
          description="How dates and times appear in this console. Stored events stay in UTC."
        >
          <Card>
            <FormLayout>
              <Select
                label="Timezone"
                options={TIMEZONE_SELECT_OPTIONS}
                value={form.timezone}
                onChange={set("timezone")}
                error={errors.timezone}
                helpText={`Example: ${formatUtcStamp("2026-08-16T11:04:00.000Z", "—", form.timezone)}`}
              />
            </FormLayout>
          </Card>
        </SettingsSection>

        <SettingsSection
          id="billing"
          title="Billing and plans"
          description="What a merchant is put on the moment they install Merchkit. These only affect new installs — changing them never moves an existing merchant between plans."
        >
          <Card>
            <FormLayout>
              <Select
                label="Default plan"
                options={planOptions}
                value={form.defaultPlanHandle}
                onChange={set("defaultPlanHandle")}
                error={errors.defaultPlanHandle}
                helpText={
                  <>
                    Assigned to every new install. Inactive plans cannot be
                    selected.{" "}
                    <PolarisLink url="/control/plans">Manage plans</PolarisLink>
                  </>
                }
              />
              <TextField
                label="Default trial length"
                type="number"
                min={0}
                step={1}
                suffix="days"
                value={form.trialDays}
                onChange={set("trialDays")}
                error={errors.trialDays}
                autoComplete="off"
                helpText="Used only when the chosen plan does not define its own trial. Set to 0 to start merchants as paid immediately."
              />
            </FormLayout>
          </Card>
        </SettingsSection>

        <SettingsSection
          id="processing"
          title="Jobs and processing"
          description="How much background work the platform will take on at once. Raising these speeds up catalog work but increases load on the database and the Shopify API rate limits shared across all merchants."
        >
          <Card>
            <FormLayout>
              <TextField
                label="Concurrent jobs"
                type="number"
                min={1}
                step={1}
                suffix="jobs"
                value={form.jobConcurrency}
                onChange={set("jobConcurrency")}
                error={errors.jobConcurrency}
                autoComplete="off"
                helpText="Maximum number of background jobs running at the same time across the whole platform. Queued work waits its turn."
              />
              <TextField
                label="Daily rebuild cap"
                type="number"
                min={0}
                step={1}
                suffix="rebuilds / day"
                value={form.rebuildDailyCap}
                onChange={set("rebuildDailyCap")}
                error={errors.rebuildDailyCap}
                autoComplete="off"
                helpText="Full relationship rebuilds are the most expensive job we run. This caps how many can start in a rolling 24 hours, platform-wide."
              />
            </FormLayout>
          </Card>
        </SettingsSection>

        <SettingsSection
          id="health"
          title="Health thresholds"
          description="When a store should start showing as needing attention. These drive the health badge on every store, the overview counters, and the alerts feed — lower values surface problems sooner but produce more noise."
        >
          <Card>
            <FormLayout>
              <TextField
                label="Webhook attention threshold"
                type="number"
                min={1}
                step={1}
                suffix="hours"
                value={form.webhookStaleHours}
                onChange={set("webhookStaleHours")}
                error={errors.webhookStaleHours}
                autoComplete="off"
                helpText="A store is flagged once this many hours pass with no webhook received. Set it above the quietest merchant's normal gap, or every small store looks broken overnight."
              />
              <TextField
                label="Catalog attention threshold"
                type="number"
                min={1}
                step={1}
                suffix="hours"
                value={form.catalogStaleHours}
                onChange={set("catalogStaleHours")}
                error={errors.catalogStaleHours}
                autoComplete="off"
                helpText="A store is flagged once this many hours pass with no catalog processing. Usually set higher than the webhook threshold, since rebuilds run less often."
              />
            </FormLayout>
          </Card>
        </SettingsSection>

        <SettingsSection
          id="intelligence"
          title="Intelligence"
          description="The provider behind catalog intelligence and the bar a suggestion has to clear before Merchkit will act on it without a human."
        >
          <Card>
            <FormLayout>
              <FormLayout.Group>
                <Select
                  label="AI provider"
                  options={[
                    { label: "None (disabled)", value: "none" },
                    { label: "Anthropic Claude", value: "anthropic" },
                  ]}
                  value={form.aiProvider === "anthropic" ? "anthropic" : "none"}
                  onChange={(value) =>
                    setForm((current) => ({
                      ...current,
                      aiProvider: value,
                      aiModel:
                        value === "anthropic" &&
                        (!current.aiModel.trim() || current.aiModel === "none")
                          ? "claude-haiku-4-5"
                          : current.aiModel,
                    }))
                  }
                  error={errors.aiProvider}
                  helpText="Platform-wide kill switch. Per-shop AI enrichment still has to be on in the store’s feature flags."
                />
                <TextField
                  label="AI model"
                  value={form.aiModel}
                  onChange={set("aiModel")}
                  error={errors.aiModel}
                  autoComplete="off"
                  helpText="Model reference passed to the provider. Ignored when the provider is “none”."
                />
              </FormLayout.Group>
              <TextField
                label="Minimum confidence"
                type="number"
                min={0}
                max={1}
                step={0.01}
                inputMode="decimal"
                value={form.confidenceThreshold}
                onChange={set("confidenceThreshold")}
                error={errors.confidenceThreshold}
                autoComplete="off"
                helpText="Between 0 and 1. Relationships scoring below this are held for manual review instead of being published. Raising it means fewer, safer automatic relationships."
              />
            </FormLayout>
          </Card>
        </SettingsSection>

        <SettingsSection
          id="retention"
          title="Data retention"
          description="How long operational records stay queryable before the retention job removes them. Longer retention helps investigate slow-burning issues; shorter retention keeps the database small."
        >
          <Card>
            <FormLayout>
              <TextField
                label="Retention period"
                type="number"
                min={1}
                step={1}
                suffix="days"
                value={form.retentionDays}
                onChange={set("retentionDays")}
                error={errors.retentionDays}
                autoComplete="off"
                helpText="Applies to job runs, webhook events, and error records. Audit log entries are kept regardless of this setting."
              />
            </FormLayout>
          </Card>
        </SettingsSection>

        <SettingsSection
          id="features"
          title="Feature defaults"
          description="Which features each plan turns on by default, and where individual stores have been forced off that default. Defaults are edited on the plan itself; overrides are set from the store's own settings."
        >
          {canManageFlags ? (
            <BlockStack gap="400">
              <Card padding="0">
                <IndexTable
                  resourceName={{ singular: "feature", plural: "features" }}
                  itemCount={featureDefaults.length}
                  selectable={false}
                  headings={[
                    { title: "Feature" },
                    { title: "Default" },
                    { title: "Enabled on plans" },
                    { title: "Store overrides" },
                  ]}
                >
                  {featureDefaults.map((feature, index) => (
                    <IndexTable.Row
                      id={feature.key}
                      key={feature.key}
                      position={index}
                    >
                      <IndexTable.Cell>
                        <Text as="span" fontWeight="semibold">
                          {labelFor(feature.key)}
                        </Text>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Badge {...featureDefaultBadge(feature.enabledOn.length, activePlanCount)} />
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        {feature.enabledOn.length ? (
                          <InlineStack gap="100" wrap>
                            {feature.enabledOn.map((planName) => (
                              <Badge key={planName}>{planName}</Badge>
                            ))}
                          </InlineStack>
                        ) : (
                          <Text as="span" variant="bodySm" tone="subdued">
                            —
                          </Text>
                        )}
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        {feature.overrideCount ? (
                          <Text as="span" variant="bodySm">
                            {`${formatNumber(feature.overrideCount)} ${
                              feature.overrideCount === 1 ? "store" : "stores"
                            }`}
                          </Text>
                        ) : (
                          <Text as="span" variant="bodySm" tone="subdued">
                            —
                          </Text>
                        )}
                      </IndexTable.Cell>
                    </IndexTable.Row>
                  ))}
                </IndexTable>
              </Card>

              <Card padding="0">
                {overrides.length === 0 ? (
                  <ResourceEmptyState heading="No store overrides">
                    Every store is following plan feature defaults. An
                    override appears here as soon as one is forced on or off from
                    store settings.
                  </ResourceEmptyState>
                ) : (
                  <IndexTable
                    resourceName={{ singular: "override", plural: "overrides" }}
                    itemCount={overrides.length}
                    selectable={false}
                    headings={[
                      { title: "Store" },
                      { title: "Feature" },
                      { title: "Override" },
                    ]}
                  >
                    {overrides.map((row, index) => (
                      <IndexTable.Row id={row.id} key={row.id} position={index}>
                        <IndexTable.Cell>
                          <PolarisLink
                            url={storeHrefForShop(storeIds, row.shop, "settings")}
                          >
                            {row.shop}
                          </PolarisLink>
                        </IndexTable.Cell>
                        <IndexTable.Cell>{labelFor(row.featureKey)}</IndexTable.Cell>
                        <IndexTable.Cell>
                          <Badge {...featureModeBadge(row.mode)} />
                        </IndexTable.Cell>
                      </IndexTable.Row>
                    ))}
                  </IndexTable>
                )}
              </Card>
            </BlockStack>
          ) : (
            <PermissionDenied
              resource="feature defaults"
              capability="Manage feature flags"
            />
          )}
        </SettingsSection>

        <SettingsSection
          id="access-controls"
          title="Access controls"
          description="Low-frequency, high-impact controls. Changes are saved with the rest of this page and recorded in the configuration audit trail."
        >
          <BlockStack gap="300">
            <Banner tone="warning" title="Changes affect every Shopify install entry point">
              <p>
                Closing registration blocks unknown shops before account creation. Keep reinstalls enabled unless you intentionally need to block recovery for existing merchants.
              </p>
            </Banner>
            <Card>
              <BlockStack gap="300">
                <Checkbox
                  label="Accept new store installations"
                  checked={form.acceptingNewInstallations}
                  onChange={changeInstallationAccess}
                  helpText="Use during a private beta, incident response, maintenance window, or when onboarding capacity is full. Closing access requires confirmation."
                />
                <Checkbox
                  label="Allow existing stores to reinstall while registration is closed"
                  checked={form.allowReinstallsWhenClosed}
                  disabled={form.acceptingNewInstallations}
                  onChange={(checked) =>
                    setForm((current) => ({ ...current, allowReinstallsWhenClosed: checked }))
                  }
                  helpText="Recommended. Previously approved merchants remain recoverable after uninstall without opening access to unknown stores."
                />
              </BlockStack>
            </Card>
          </BlockStack>
        </SettingsSection>

        <SettingsSection
          id="configuration-audit"
          title="Configuration audit"
          description="The most recent platform-setting changes. This records the actor, timestamp, and the settings that changed without exposing sensitive configuration values."
        >
          <Card>
            {recentConfigChanges.length === 0 ? (
              <Text as="p" variant="bodyMd" tone="subdued">
                No configuration changes have been recorded yet.
              </Text>
            ) : (
              <BlockStack gap="300">
                {recentConfigChanges.map((entry, index) => (
                  <BlockStack gap="100" key={entry.id}>
                    <InlineStack align="space-between" blockAlign="center" wrap>
                      <Text as="span" variant="bodyMd" fontWeight="semibold">
                        {configChangeSummary(entry.oldValue, entry.newValue)}
                      </Text>
                      <Text as="span" variant="bodySm" tone="subdued">
                        {formatUtcStamp(entry.createdAt, "—", form.timezone)}
                      </Text>
                    </InlineStack>
                    <Text as="p" variant="bodySm" tone="subdued">
                      Changed by {entry.actor}
                    </Text>
                    {index < recentConfigChanges.length - 1 ? <hr style={{ border: 0, borderTop: "1px solid var(--p-color-border-secondary)" }} /> : null}
                  </BlockStack>
                ))}
              </BlockStack>
            )}
          </Card>
        </SettingsSection>
      </Layout>

      <ConfirmRegistrationClosure
        open={confirmCloseRegistration}
        onClose={() => setConfirmCloseRegistration(false)}
        onConfirm={() => {
          setForm((current) => ({ ...current, acceptingNewInstallations: false }));
          setConfirmCloseRegistration(false);
        }}
      />
    </Page>
  );
}

function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Layout.AnnotatedSection id={id} title={title} description={description}>
      {children}
    </Layout.AnnotatedSection>
  );
}

function StatusMetric({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  tone?: "success" | "attention" | "critical";
}) {
  return (
    <BlockStack gap="100">
      <Text as="span" variant="bodySm" tone="subdued">{label}</Text>
      <InlineStack gap="150" blockAlign="center">
        <Text as="span" variant="headingLg">{value}</Text>
        {tone ? <Badge tone={tone}>{tone === "success" ? "Healthy" : tone === "critical" ? "Attention" : "Active"}</Badge> : null}
      </InlineStack>
      <Text as="span" variant="bodySm" tone="subdued">{detail}</Text>
    </BlockStack>
  );
}

function ConfirmRegistrationClosure({
  open,
  onClose,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Close new-store registration?"
      primaryAction={{
        content: "Close registration",
        onAction: onConfirm,
        destructive: true,
      }}
      secondaryActions={[{ content: "Keep registration open", onAction: onClose }]}
    >
      <Modal.Section>
        <BlockStack gap="300">
          <Text as="p" variant="bodyMd">
            New Shopify stores will be rejected before an account is created. Existing-store reinstalls stay available only if the separate recovery option remains enabled.
          </Text>
          <Text as="p" variant="bodySm" tone="subdued">
            This only changes the draft. Save the page to enforce the new access policy.
          </Text>
        </BlockStack>
      </Modal.Section>
    </Modal>
  );
}

function featureDefaultBadge(
  enabledCount: number,
  planCount: number,
): { children: string; tone?: "success" | "attention" } {
  if (planCount === 0) return { children: "No active plans" };
  if (enabledCount === 0) return { children: "Off everywhere" };
  if (enabledCount === planCount) {
    return { children: "On everywhere", tone: "success" };
  }
  return { children: `On for ${enabledCount} of ${planCount}`, tone: "attention" };
}

function featureModeBadge(mode: string): {
  children: string;
  tone?: "success" | "critical";
} {
  if (mode === "enable") return { children: labelFor(mode), tone: "success" };
  if (mode === "disable") return { children: labelFor(mode), tone: "critical" };
  return { children: labelFor(mode) };
}

// `FeatureKey` is re-exported from the loader payload; keeping the import used
// documents that `featureDefaults` is keyed by the canonical feature list.
export type { FeatureKey };

export function ErrorBoundary() {
  return <ControlRouteError />;
}
