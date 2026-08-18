import { useCallback, useMemo, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { redirect, useActionData, useLoaderData } from "react-router";
import { Badge, Box, InlineStack, Page, Tabs } from "@shopify/polaris";
import prisma from "../db.server";
import {
  clientIp,
  commitControlSession,
  requireStaff,
} from "../control/auth.server";
import { writeAudit, listAuditLogs } from "../control/audit";
import { recordActivity, listActivity } from "../control/activity";
import { loadAccountByParam } from "../control/accounts";
import { storeHref } from "../control/store-urls";
import { storeOpsSnapshot } from "../control/metrics";
import { storeHealth } from "../control/health";
import { loadPlatformSettings } from "../control/config";
import { resolvedFeatures } from "../control/service";
import { aiAllowanceSnapshot, listStoreKeys } from "../control/anthropic-keys.server";
import { handleStoreAction, toActionData } from "../control/store-actions";
import { usageForShop } from "../control/usage";
import { hasCapability, type Capability } from "../control/capabilities";
import { capabilityForIntent } from "../control/intent-capabilities";
import {
  ConfirmAction,
  connectionBadge,
  healthBadge,
  serviceBadge,
  subscriptionBadge,
  useActionToast,
} from "../control/polaris";
import { ControlRouteError } from "../control/polaris/RouteError";
import { OverviewTab } from "../control/store-detail/OverviewTab";
import { CatalogTab } from "../control/store-detail/CatalogTab";
import { OperationsTab } from "../control/store-detail/OperationsTab";
import { BillingTab } from "../control/store-detail/BillingTab";
import { KeysTab } from "../control/store-detail/KeysTab";
import { SettingsTab } from "../control/store-detail/SettingsTab";
import { ActivityTab } from "../control/store-detail/ActivityTab";
import { listManagedMetafields } from "../platform/metafield-lifecycle";
import { assertRateLimit } from "../control/rate-limit";

const TABS = [
  "overview",
  "catalog",
  "operations",
  "billing",
  "keys",
  "settings",
  "activity",
] as const;

type StoreTab = (typeof TABS)[number];

const LEGACY_TAB_ALIASES: Record<string, StoreTab> = {
  sync: "operations",
  webhooks: "operations",
  jobs: "operations",
  metafields: "operations",
  support: "settings",
  audit: "activity",
  relationships: "catalog",
  subscription: "billing",
  usage: "billing",
  keys: "keys",
};

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const staff = await requireStaff(request, "can_view_stores");
  const account = await loadAccountByParam(params.id ?? "");
  if (!account) throw new Response("Store not found", { status: 404 });
  const url = new URL(request.url);
  if (params.id !== account.id) {
    url.pathname = `/control/stores/${account.id}`;
    throw redirect(`${url.pathname}${url.search}`);
  }
  const shop = account.shop;
  const requestedTab = url.searchParams.get("tab") ?? "overview";
  const tab = TABS.includes(requestedTab as StoreTab)
    ? (requestedTab as StoreTab)
    : (LEGACY_TAB_ALIASES[requestedTab] ?? "overview");
  const settings = await loadPlatformSettings();
  const ops = await storeOpsSnapshot(shop);
  const health = storeHealth({
    serviceStatus: account.serviceStatus,
    uninstalledAt: account.uninstalledAt,
    webhookHealth: ops.webhookHealth,
    failedJobs: ops.failedJobs,
    failedWebhooks: ops.failedWebhooks,
    lastWebhookAt: ops.lastWebhookAt,
    lastRebuildAt: ops.lastRebuild?.finishedAt?.toISOString() ?? null,
    coverage: ops.coverage,
    webhookStaleHours: settings.webhookStaleHours,
    catalogStaleHours: settings.catalogStaleHours,
  });
  const [
    plans,
    features,
    usage,
    activity,
    eventTypeRows,
    notes,
    audit,
    jobs,
    webhooks,
    metafields,
    typeCounts,
    staffUsers,
    anthropicKeys,
    aiAllowance,
  ] = await Promise.all([
    prisma.plan.findMany({ orderBy: { sortOrder: "asc" } }),
    resolvedFeatures(shop),
    usageForShop(shop),
    listActivity(shop, url.searchParams.get("eventType") ?? undefined),
    prisma.activityEvent.findMany({
      where: { shop },
      distinct: ["type"],
      select: { type: true },
      orderBy: { type: "asc" },
    }),
    prisma.internalNote.findMany({
      where: { shop },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    listAuditLogs({ shop, take: 40 }),
    prisma.jobRun.findMany({
      where: { shop },
      orderBy: { startedAt: "desc" },
      take: 20,
    }),
    prisma.webhookEvent.findMany({
      where: { shop },
      orderBy: { receivedAt: "desc" },
      take: 20,
    }),
    listManagedMetafields(shop),
    prisma.relationship.groupBy({
      by: ["type", "status", "origin", "locked"],
      where: { shop },
      _count: { _all: true },
      _avg: { confidence: true },
    }),
    prisma.staffUser.findMany({
      select: { id: true, name: true, email: true },
    }),
    listStoreKeys(shop),
    aiAllowanceSnapshot(shop),
  ]);
  const overrides = await prisma.featureOverride.findMany({ where: { shop } });
  return {
    staff,
    account,
    ops,
    health,
    tab,
    plans,
    features,
    usage,
    activity,
    eventType: url.searchParams.get("eventType") ?? "",
    eventTypes: eventTypeRows.map((row) => row.type),
    notes,
    audit: audit.items,
    jobs,
    webhooks,
    metafields,
    typeCounts,
    overrides,
    staffUsers,
    anthropicKeys,
    aiAllowance,
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const staff = await requireStaff(request);
  const account = await loadAccountByParam(params.id ?? "");
  if (!account) throw new Response("Store not found", { status: 404 });
  const shop = account.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  assertRateLimit(`${staff.id}:${intent}`);
  const featureId = String(form.get("featureId") ?? "");
  const needed = capabilityForIntent(intent, featureId || undefined);
  if (!needed) {
    return { ok: false, message: `Unknown action ${intent}` };
  }
  await requireStaff(request, needed);
  if (intent === "impersonate") {
    await requireStaff(request, "can_impersonate_store");
    await writeAudit({
      staff,
      action: "impersonation_start",
      shop,
      ip: clientIp(request),
    });
    await recordActivity({
      shop,
      type: "impersonation_start",
      message: `${staff.email} started impersonation`,
      actor: staff.email,
    });
    const cookie = await commitControlSession(request, {
      staffId: staff.id,
      impersonatingShop: shop,
    });
    throw redirect(`/control/impersonate/${encodeURIComponent(shop)}`, {
      headers: { "Set-Cookie": cookie },
    });
  }
  try {
    const result = await handleStoreAction(
      staff,
      shop,
      form,
      clientIp(request),
    );
    return toActionData(result);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
};


const TAB_LABELS: Record<StoreTab, string> = {
  overview: "Overview",
  catalog: "Catalog",
  operations: "Operations",
  billing: "Billing",
  keys: "Keys",
  settings: "Settings",
  activity: "Activity",
};

export default function StoreDetail() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const { account, health, tab, staff } = data;

  const [confirmImpersonate, setConfirmImpersonate] = useState(false);
  useActionToast(actionData);

  const href = useCallback(
    (name: string) => storeHref(account.id, name),
    [account.id],
  );

  const can = useCallback(
    (capability: string) =>
      hasCapability(staff.capabilities, capability as Capability),
    [staff.capabilities],
  );

  const tabs = useMemo(
    () =>
      TABS.map((name) => ({
        id: name,
        content: TAB_LABELS[name],
        accessibilityLabel: TAB_LABELS[name],
        panelID: `store-${name}-panel`,
        url: href(name),
      })),
    [href],
  );

  const selectedTab = TABS.indexOf(tab);
  const tabProps = { data, href, can };

  return (
    <Page fullWidth
      backAction={{ content: "Stores", url: "/control/stores" }}
      title={account.name || account.shop}
      subtitle={account.shop}
      titleMetadata={
        <InlineStack gap="150" blockAlign="center">
          <Badge {...subscriptionBadge(account.subscriptionStatus)} />
          <Badge {...serviceBadge(account.serviceStatus)} />
          <Badge {...healthBadge(health)} />
          <Badge {...connectionBadge(account.uninstalledAt)} />
        </InlineStack>
      }
      primaryAction={
        can("can_impersonate_store")
          ? {
              content: "Start support session",
              onAction: () => setConfirmImpersonate(true),
            }
          : undefined
      }
    >
      <Tabs tabs={tabs} selected={selectedTab < 0 ? 0 : selectedTab} fitted={false}>
        <Box paddingBlockStart="400">
          {tab === "overview" ? <OverviewTab {...tabProps} /> : null}
          {tab === "catalog" ? <CatalogTab {...tabProps} /> : null}
          {tab === "operations" ? <OperationsTab {...tabProps} /> : null}
          {tab === "billing" ? <BillingTab {...tabProps} /> : null}
          {tab === "keys" ? <KeysTab {...tabProps} /> : null}
          {tab === "settings" ? <SettingsTab {...tabProps} /> : null}
          {tab === "activity" ? <ActivityTab {...tabProps} /> : null}
        </Box>
      </Tabs>
      {confirmImpersonate ? (
        <ConfirmAction
          hideTrigger
          open
          onOpenChange={(next) => {
            if (!next) setConfirmImpersonate(false);
          }}
          intent="impersonate"
          label="Start support session"
          title="Start a support session for this store?"
          description="You stay in Merchkit with this store in context. The session start is written to the audit log and attributed to your staff account."
        />
        ) : null}
    </Page>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
