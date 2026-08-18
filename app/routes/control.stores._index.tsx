import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import {
  ActionList,
  Badge,
  BlockStack,
  Button,
  Card,
  ChoiceList,
  IndexFilters,
  IndexTable,
  Link,
  Page,
  Popover,
  Text,
  useIndexResourceState,
  useSetIndexFiltersMode,
} from "@shopify/polaris";
import type {
  AppliedFilterInterface,
  FilterInterface,
  SortButtonChoice,
} from "@shopify/polaris";

import prisma from "../db.server";
import type { Prisma } from "@prisma/client";
import { requireStaff } from "../control/auth.server";
import { backfillShopAccounts, loadAccount } from "../control/accounts";
import { storeHref } from "../control/store-urls";
import { storeOpsSnapshot, shopsNeedingAttention } from "../control/metrics";
import { storeHealth } from "../control/health";
import { loadPlatformSettings } from "../control/config";
import {
  ControlRouteError,
  NoResultsState,
  ResourceEmptyState,
  formatNumber,
  useFormatStamp,
  healthBadge,
  labelFor,
  serviceBadge,
  subscriptionBadge,
  useToast,
  useUrlFilters,
  webhookHealthBadge,
} from "../control/polaris";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireStaff(request, "can_view_stores");
  await backfillShopAccounts();
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const filter = url.searchParams.get("filter") ?? "";
  const sort = url.searchParams.get("sort") ?? "lastActivity";
  const planId = url.searchParams.get("planId") ?? "";
  const serviceStatus = url.searchParams.get("serviceStatus") ?? "";
  const country = url.searchParams.get("country") ?? "";
  const requestedPage = Number(url.searchParams.get("page") ?? "1");
  const take = 25;
  const subscriptionStatus = url.searchParams.get("subscriptionStatus") ?? "";
  const where: Prisma.ShopAccountWhereInput = {
    ...(q
      ? {
          OR: [
            { shop: { contains: q } },
            { name: { contains: q } },
            { email: { contains: q } },
            { id: { contains: q } },
          ],
        }
      : {}),
    ...(subscriptionStatus ? { subscriptionStatus } : {}),
    ...(planId ? { planId } : {}),
    ...(serviceStatus ? { serviceStatus } : {}),
    ...(country ? { country } : {}),
    ...(filter === "Active"
      ? { uninstalledAt: null, serviceStatus: "active" }
      : {}),
    ...(filter === "Trial" ? { subscriptionStatus: "trial" } : {}),
    ...(filter === "Past Due" ? { subscriptionStatus: "past_due" } : {}),
    ...(filter === "Suspended" ? { subscriptionStatus: "suspended" } : {}),
    ...(filter === "Cancelled" ? { subscriptionStatus: "cancelled" } : {}),
    ...(filter === "Uninstalled" ? { uninstalledAt: { not: null } } : {}),
  };
  if (filter === "Needs attention") {
    const shops = await shopsNeedingAttention();
    where.shop = { in: shops.length > 0 ? shops : ["__none__"] };
  }
  const total = await prisma.shopAccount.count({ where });
  const pages = Math.max(1, Math.ceil(total / take));
  const page = Math.min(
    Math.max(Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1, 1),
    pages,
  );
  const [rows, settings, plans, countryRows] = await Promise.all([
    prisma.shopAccount.findMany({
      where,
      skip: (page - 1) * take,
      take,
      orderBy:
        sort === "name"
          ? { name: "asc" }
          : sort === "installed"
            ? { installedAt: "desc" }
            : { lastActivityAt: "desc" },
    }),
    loadPlatformSettings(),
    prisma.plan.findMany({
      select: { id: true, name: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.shopAccount.findMany({
      select: { country: true },
      where: { country: { not: null } },
      distinct: ["country"],
      orderBy: { country: "asc" },
    }),
  ]);

  const items = await Promise.all(
    rows.map(async (row) => {
        const [account, ops] = await Promise.all([
          loadAccount(row.shop),
          storeOpsSnapshot(row.shop),
        ]);
        const health = storeHealth({
          serviceStatus: account?.serviceStatus ?? "active",
          uninstalledAt: account?.uninstalledAt ?? null,
          webhookHealth: ops.webhookHealth,
          failedJobs: ops.failedJobs,
          failedWebhooks: ops.failedWebhooks,
          lastWebhookAt: ops.lastWebhookAt,
          lastRebuildAt: ops.lastRebuild?.finishedAt?.toISOString() ?? null,
          coverage: ops.coverage,
          webhookStaleHours: settings.webhookStaleHours,
          catalogStaleHours: settings.catalogStaleHours,
        });
        return {
          id: account?.id ?? row.id ?? "",
          shop: row.shop,
          name: row.name,
          email: row.email,
          ownerName: row.ownerName,
          country: row.country,
          planName: account?.planName ?? "—",
          subscriptionStatus: row.subscriptionStatus,
          serviceStatus: row.serviceStatus,
          installedAt: row.installedAt.toISOString(),
          lastActivityAt: row.lastActivityAt?.toISOString() ?? null,
          products: ops.products,
          relationships: ops.accepted,
          lastSync:
            ops.lastCatalog?.finishedAt?.toISOString() ?? ops.lastWebhookAt,
          webhookHealth: ops.webhookHealth,
          catalogHealth: health,
        };
      }),
  );

  return {
    items,
    total,
    page,
    pages,
    q,
    filter,
    sort,
    subscriptionStatus,
    planId,
    serviceStatus,
    country,
    plans,
    countries: countryRows
      .map((row) => row.country)
      .filter((value): value is string => Boolean(value)),
  };
};

/**
 * Saved views. `value` is written verbatim to `?filter=`, so the strings must
 * keep matching the loader's `where` branches.
 */
const VIEWS = [
  { label: "All stores", value: "" },
  { label: "Active", value: "Active" },
  { label: "Trial", value: "Trial" },
  { label: "Past Due", value: "Past Due" },
  { label: "Suspended", value: "Suspended" },
  { label: "Cancelled", value: "Cancelled" },
  { label: "Uninstalled", value: "Uninstalled" },
  { label: "Needs attention", value: "Needs attention" },
];

const SERVICE_STATUSES = [
  "active",
  "paused",
  "suspended",
  "maintenance",
  "blocked",
];

const SUBSCRIPTION_STATUSES = [
  "active",
  "trial",
  "past_due",
  "suspended",
  "cancelled",
  "expired",
];

/**
 * The loader only sorts one way per key, so each key gets a single choice and
 * the direction half of the value is dropped before it reaches the URL.
 */
const SORT_OPTIONS: SortButtonChoice[] = [
  {
    label: "Last activity",
    value: "lastActivity desc",
    directionLabel: "Most recent first",
  },
  { label: "Store name", value: "name asc", directionLabel: "A–Z" },
  {
    label: "Install date",
    value: "installed desc",
    directionLabel: "Newest first",
  },
];

const SEARCH_DEBOUNCE_MS = 300;

export default function StoresIndexPage() {
  const formatStamp = useFormatStamp();
  const data = useLoaderData<typeof loader>();
  const { setFilters, clearAll, loading } = useUrlFilters();
  const { mode, setMode } = useSetIndexFiltersMode();
  const { showToast } = useToast();

  const {
    selectedResources,
    allResourcesSelected,
    handleSelectionChange,
    clearSelection,
  } = useIndexResourceState(data.items);

  // Search is typed locally and pushed to `?q=` on a debounce so every
  // keystroke does not fire a loader request.
  const [query, setQuery] = useState(data.q);
  const committedQuery = useRef(data.q);

  useEffect(() => {
    if (data.q === committedQuery.current) return;
    committedQuery.current = data.q;
    setQuery(data.q);
  }, [data.q]);

  useEffect(() => {
    if (query === committedQuery.current) return;
    const timer = setTimeout(() => {
      committedQuery.current = query;
      setFilters({ q: query });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, setFilters]);

  const [openRowMenu, setOpenRowMenu] = useState<string | null>(null);

  const planNames = useMemo(
    () => new Map(data.plans.map((plan) => [plan.id, plan.name])),
    [data.plans],
  );

  const handleQueryClear = useCallback(() => {
    committedQuery.current = "";
    setQuery("");
    setFilters({ q: "" });
  }, [setFilters]);

  const handleClearAll = useCallback(() => {
    committedQuery.current = "";
    setQuery("");
    clearSelection();
    clearAll(["filter", "sort"]);
  }, [clearAll, clearSelection]);

  const handleViewSelect = useCallback(
    (index: number) => {
      clearSelection();
      setFilters({ filter: VIEWS[index]?.value ?? "" });
    },
    [clearSelection, setFilters],
  );

  const handleSort = useCallback(
    (value: string[]) => setFilters({ sort: value[0]?.split(" ")[0] ?? "" }),
    [setFilters],
  );

  const selectedView = useMemo(() => {
    const index = VIEWS.findIndex((view) => view.value === data.filter);
    return index === -1 ? 0 : index;
  }, [data.filter]);

  const sortSelected = useMemo(() => {
    const match = SORT_OPTIONS.find(
      (option) => option.value.split(" ")[0] === data.sort,
    );
    return [(match ?? SORT_OPTIONS[0]).value];
  }, [data.sort]);

  const filters: FilterInterface[] = [
    {
      key: "planId",
      label: "Plan",
      shortcut: true,
      disabled: data.plans.length === 0,
      filter: (
        <ChoiceList
          title="Plan"
          titleHidden
          choices={data.plans.map((plan) => ({
            label: plan.name,
            value: plan.id,
          }))}
          selected={data.planId ? [data.planId] : []}
          onChange={(selected) => setFilters({ planId: selected[0] ?? "" })}
        />
      ),
    },
    {
      key: "serviceStatus",
      label: "Service status",
      shortcut: true,
      filter: (
        <ChoiceList
          title="Service status"
          titleHidden
          choices={SERVICE_STATUSES.map((status) => ({
            label: labelFor(status),
            value: status,
          }))}
          selected={data.serviceStatus ? [data.serviceStatus] : []}
          onChange={(selected) =>
            setFilters({ serviceStatus: selected[0] ?? "" })
          }
        />
      ),
    },
    {
      key: "subscriptionStatus",
      label: "Subscription",
      shortcut: true,
      filter: (
        <ChoiceList
          title="Subscription"
          titleHidden
          choices={SUBSCRIPTION_STATUSES.map((status) => ({
            label: labelFor(status),
            value: status,
          }))}
          selected={data.subscriptionStatus ? [data.subscriptionStatus] : []}
          onChange={(selected) =>
            setFilters({ subscriptionStatus: selected[0] ?? "" })
          }
        />
      ),
    },
    {
      key: "country",
      label: "Country",
      disabled: data.countries.length === 0,
      filter: (
        <ChoiceList
          title="Country"
          titleHidden
          choices={data.countries.map((code) => ({
            label: code,
            value: code,
          }))}
          selected={data.country ? [data.country] : []}
          onChange={(selected) => setFilters({ country: selected[0] ?? "" })}
        />
      ),
    },
  ];

  const appliedFilters: AppliedFilterInterface[] = [];
  if (data.planId) {
    appliedFilters.push({
      key: "planId",
      label: `Plan: ${planNames.get(data.planId) ?? data.planId}`,
      onRemove: () => setFilters({ planId: "" }),
    });
  }
  if (data.serviceStatus) {
    appliedFilters.push({
      key: "serviceStatus",
      label: `Service: ${labelFor(data.serviceStatus)}`,
      onRemove: () => setFilters({ serviceStatus: "" }),
    });
  }
  if (data.subscriptionStatus) {
    appliedFilters.push({
      key: "subscriptionStatus",
      label: `Subscription: ${labelFor(data.subscriptionStatus)}`,
      onRemove: () => setFilters({ subscriptionStatus: "" }),
    });
  }
  if (data.country) {
    appliedFilters.push({
      key: "country",
      label: `Country: ${data.country}`,
      onRemove: () => setFilters({ country: "" }),
    });
  }

  const hasNarrowedResults =
    Boolean(data.q) ||
    Boolean(data.filter) ||
    Boolean(data.planId) ||
    Boolean(data.serviceStatus) ||
    Boolean(data.country) ||
    Boolean(data.subscriptionStatus);

  const emptyState = hasNarrowedResults ? (
    <NoResultsState resource="stores" />
  ) : (
    <ResourceEmptyState heading="No stores yet">
      Stores appear here the moment a merchant installs the app. Nothing has
      been installed on this environment yet.
    </ResourceEmptyState>
  );

  const copySelectedDomains = useCallback(() => {
    const domains = data.items
      .filter((item) => selectedResources.includes(item.id))
      .map((item) => item.shop);
    if (domains.length === 0) return;
    const clipboard =
      typeof navigator === "undefined" ? undefined : navigator.clipboard;
    if (!clipboard) {
      showToast("Copying is not available in this browser", { error: true });
      return;
    }
    clipboard.writeText(domains.join("\n")).then(
      () =>
        showToast(
          `Copied ${formatNumber(domains.length)} ${
            domains.length === 1 ? "domain" : "domains"
          }`,
        ),
      () => showToast("Could not copy the selected domains", { error: true }),
    );
  }, [data.items, selectedResources, showToast]);

  const rows = data.items.map((row, index) => {
    const title = row.name || row.shop;
    return (
      <IndexTable.Row
        id={row.id}
        key={row.id}
        position={index}
        selected={selectedResources.includes(row.id)}
      >
        <IndexTable.Cell>
          <BlockStack gap="050">
            <Link url={storeHref(row.id)} monochrome removeUnderline dataPrimaryLink>
              <Text as="span" variant="bodyMd" fontWeight="semibold">
                {title}
              </Text>
            </Link>
            <Text as="span" variant="bodySm" tone="subdued">
              {row.country ? `${row.shop} · ${row.country}` : row.shop}
            </Text>
          </BlockStack>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text as="span" variant="bodyMd">
            {row.planName}
          </Text>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Badge {...subscriptionBadge(row.subscriptionStatus)} />
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Badge {...serviceBadge(row.serviceStatus)} />
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text as="span" variant="bodyMd" numeric alignment="end">
            {formatNumber(row.products)}
          </Text>
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Badge {...healthBadge(row.catalogHealth)} />
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Badge {...webhookHealthBadge(row.webhookHealth)} />
        </IndexTable.Cell>
        <IndexTable.Cell>
          <Text as="span" variant="bodySm" tone="subdued">
            {formatStamp(row.lastActivityAt)}
          </Text>
        </IndexTable.Cell>
        <IndexTable.Cell>
          {/*
            IndexTable rows swallow clicks to drive row navigation and
            selection, so nested controls need their own event boundary. This
            wrapper carries no styling — it only stops the row handler.
          */}
          <div
            role="presentation"
            onClick={(event) => event.stopPropagation()}
          >
            <Popover
              active={openRowMenu === row.id}
              onClose={() => setOpenRowMenu(null)}
              preferredAlignment="right"
              activator={
                <Button
                  variant="tertiary"
                  size="micro"
                  disclosure
                  accessibilityLabel={`Actions for ${title}`}
                  onClick={() =>
                    setOpenRowMenu((current) =>
                      current === row.id ? null : row.id,
                    )
                  }
                >
                  Manage
                </Button>
              }
            >
              <ActionList
                actionRole="menuitem"
                onActionAnyItem={() => setOpenRowMenu(null)}
                items={[
                  { content: "Store overview", url: storeHref(row.id) },
                  { content: "Catalog", url: storeHref(row.id, "catalog") },
                  {
                    content: "Operations",
                    url: storeHref(row.id, "operations"),
                  },
                  { content: "Billing", url: storeHref(row.id, "billing") },
                  { content: "Activity", url: storeHref(row.id, "activity") },
                  { content: "Settings", url: storeHref(row.id, "settings") },
                ]}
              />
            </Popover>
          </div>
        </IndexTable.Cell>
      </IndexTable.Row>
    );
  });

  return (
    <Page
      fullWidth
      title="Stores"
    >
      <Card padding="0">
        <IndexFilters
          queryValue={query}
          queryPlaceholder="Search by store, domain, contact email, or ID"
          onQueryChange={setQuery}
          onQueryClear={handleQueryClear}
          onClearAll={handleClearAll}
          filters={filters}
          appliedFilters={appliedFilters}
          tabs={VIEWS.map((view, index) => ({
            id: `stores-view-${index}`,
            content: view.label,
            isLocked: true,
          }))}
          selected={selectedView}
          onSelect={handleViewSelect}
          sortOptions={SORT_OPTIONS}
          sortSelected={sortSelected}
          onSort={handleSort}
          canCreateNewView={false}
          loading={loading}
          mode={mode}
          setMode={setMode}
        />
        <IndexTable
          resourceName={{ singular: "store", plural: "stores" }}
          itemCount={data.items.length}
          selectedItemsCount={
            allResourcesSelected ? "All" : selectedResources.length
          }
          onSelectionChange={handleSelectionChange}
          loading={loading}
          emptyState={emptyState}
          lastColumnSticky
          promotedBulkActions={[
            { content: "Copy domains", onAction: copySelectedDomains },
          ]}
          headings={[
            { title: "Store" },
            { title: "Plan" },
            { title: "Subscription" },
            { title: "Service" },
            { title: "Products", alignment: "end" },
            { title: "Catalog health" },
            { title: "Webhook health" },
            { title: "Last activity" },
            { title: "Actions", hidden: true },
          ]}
          pagination={{
            hasNext: data.page < data.pages,
            hasPrevious: data.page > 1,
            onNext: () => {
              clearSelection();
              setFilters({ page: String(data.page + 1) });
            },
            onPrevious: () => {
              clearSelection();
              setFilters({ page: String(data.page - 1) });
            },
            label: `${formatNumber(data.total)} stores · page ${formatNumber(
              data.page,
            )} of ${formatNumber(data.pages)}`,
          }}
        >
          {rows}
        </IndexTable>
      </Card>
    </Page>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
