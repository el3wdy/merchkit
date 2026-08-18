import { useCallback, useEffect, useRef, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import type { Prisma } from "@prisma/client";
import {
  Badge,
  BlockStack,
  Card,
  ChoiceList,
  IndexFilters,
  IndexTable,
  Link as PolarisLink,
  Page,
  Text,
  useSetIndexFiltersMode,
} from "@shopify/polaris";
import type { IndexFiltersProps } from "@shopify/polaris";
import prisma from "../db.server";
import { requireStaff } from "../control/auth.server";
import { storeIdMap } from "../control/accounts";
import { storeHrefForShop } from "../control/store-urls";
import {
  errorSummary,
  topicLabel,
  topicRoute,
} from "../control/webhook-topics";
import {
  NoResultsState,
  ResourceEmptyState,
  formatNumber,
  useFormatStamp,
  labelFor,
  useUrlFilters,
  webhookBadge,
} from "../control/polaris";
import { ControlRouteError } from "../control/polaris/RouteError";

const PAGE_SIZE = 50;

/** Saved views. The `status` value is the URL contract other pages link to. */
const TABS = [
  { id: "all", label: "All events", status: "" },
  { id: "failed", label: "Failed", status: "failed" },
  { id: "retrying", label: "Retrying", status: "retrying" },
  { id: "processing", label: "Processing", status: "processing" },
  { id: "pending", label: "Pending", status: "pending" },
  { id: "completed", label: "Completed", status: "completed" },
] as const;

/** Every status the ingest pipeline writes, including the ones without a tab. */
const STATUSES = [
  "pending",
  "processing",
  "retrying",
  "completed",
  "failed",
] as const;

const SORT_DESC = "received_desc";
const SORT_ASC = "received_asc";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireStaff(request, "can_view_logs");
  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? "";
  const q = (url.searchParams.get("q") ?? "").trim();
  const topic = url.searchParams.get("topic") ?? "";
  const shop = url.searchParams.get("shop") ?? "";
  const sort = url.searchParams.get("sort") === SORT_ASC ? SORT_ASC : SORT_DESC;
  const requestedPage = Number(url.searchParams.get("page") ?? "1");

  const where: Prisma.WebhookEventWhereInput = {
    ...(status ? { status } : {}),
    ...(topic ? { topic } : {}),
    ...(shop ? { shop } : {}),
    ...(q
      ? { OR: [{ shop: { contains: q } }, { topic: { contains: q } }] }
      : {}),
  };

  const total = await prisma.webhookEvent.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(
    Math.max(Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1, 1),
    pageCount,
  );

  const [events, topicGroups, shopGroups] = await Promise.all([
    prisma.webhookEvent.findMany({
      where,
      orderBy: { receivedAt: sort === SORT_ASC ? "asc" : "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.webhookEvent.groupBy({ by: ["topic"], _count: { _all: true } }),
    prisma.webhookEvent.groupBy({ by: ["shop"], _count: { _all: true } }),
  ]);

  const storeIds = await storeIdMap(events.map((event) => event.shop));

  return {
    rows: events.map((event) => ({
      id: event.id,
      shop: event.shop,
      topic: event.topic,
      status: event.status,
      receivedAt: event.receivedAt.toISOString(),
      processedAt: event.processedAt?.toISOString() ?? null,
      retryCount: event.retryCount,
      error: event.error,
    })),
    storeIds,
    status,
    q,
    topic,
    shop,
    sort,
    page,
    pageCount,
    pageSize: PAGE_SIZE,
    total,
    topicOptions: topicGroups
      .map((group) => ({
        value: group.topic,
        label: `${topicLabel(group.topic)} (${group._count._all})`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    storeOptions: shopGroups
      .map((group) => ({
        value: group.shop,
        label: `${group.shop} (${group._count._all})`,
        count: group._count._all,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 50)
      .map(({ value, label }) => ({ value, label })),
  };
};

export default function WebhooksIndexPage() {
  const formatStamp = useFormatStamp();
  const {
    rows,
    storeIds,
    status,
    q,
    topic,
    shop,
    sort,
    page,
    pageCount,
    pageSize,
    total,
    topicOptions,
    storeOptions,
  } = useLoaderData<typeof loader>();
  const { setFilters, clearAll, hrefWith, loading } = useUrlFilters();
  const { mode, setMode } = useSetIndexFiltersMode();

  // Keep the search box responsive while still driving the loader from the URL.
  const [query, setQuery] = useState(q);
  const syncedQuery = useRef(q);
  useEffect(() => {
    if (syncedQuery.current === q) return;
    syncedQuery.current = q;
    setQuery(q);
  }, [q]);
  useEffect(() => {
    if (query === q) return;
    const timer = setTimeout(() => {
      syncedQuery.current = query;
      setFilters({ q: query });
    }, 350);
    return () => clearTimeout(timer);
  }, [q, query, setFilters]);

  const selectedTab = Math.max(
    TABS.findIndex((tab) => tab.status === status),
    0,
  );
  const pinnedStatus = Boolean(TABS[selectedTab]?.status);

  const handleTabSelect = useCallback(
    (index: number) => setFilters({ status: TABS[index]?.status ?? "" }),
    [setFilters],
  );

  const handleSort = useCallback(
    (value: string[]) =>
      setFilters({
        sort: value[0]?.endsWith("asc") ? SORT_ASC : SORT_DESC,
      }),
    [setFilters],
  );

  const filters: IndexFiltersProps["filters"] = [
    ...(pinnedStatus
      ? []
      : [
          {
            key: "status",
            label: "Status",
            shortcut: true,
            filter: (
              <ChoiceList
                title="Status"
                titleHidden
                choices={STATUSES.map((value) => ({
                  label: labelFor(value),
                  value,
                }))}
                selected={status ? [status] : []}
                onChange={(value) => setFilters({ status: value[0] ?? "" })}
              />
            ),
          },
        ]),
    {
      key: "topic",
      label: "Topic",
      shortcut: true,
      filter: (
        <ChoiceList
          title="Topic"
          titleHidden
          choices={topicOptions}
          selected={topic ? [topic] : []}
          onChange={(value) => setFilters({ topic: value[0] ?? "" })}
        />
      ),
    },
    {
      key: "shop",
      label: "Store",
      shortcut: true,
      filter: (
        <ChoiceList
          title="Store"
          titleHidden
          choices={storeOptions}
          selected={shop ? [shop] : []}
          onChange={(value) => setFilters({ shop: value[0] ?? "" })}
        />
      ),
    },
  ];

  const appliedFilters: IndexFiltersProps["appliedFilters"] = [];
  if (status && !pinnedStatus) {
    appliedFilters.push({
      key: "status",
      label: `Status: ${labelFor(status)}`,
      onRemove: () => setFilters({ status: "" }),
    });
  }
  if (topic) {
    appliedFilters.push({
      key: "topic",
      label: `Topic: ${topicLabel(topic)}`,
      onRemove: () => setFilters({ topic: "" }),
    });
  }
  if (shop) {
    appliedFilters.push({
      key: "shop",
      label: `Store: ${shop}`,
      onRemove: () => setFilters({ shop: "" }),
    });
  }

  const hasFilters = Boolean(status || q || topic || shop);
  const firstRow = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastRow = (page - 1) * pageSize + rows.length;

  return (
    <Page
      fullWidth
      title="Webhooks"
    >
      {total === 0 && !hasFilters ? (
        <Card>
          <ResourceEmptyState heading="No webhook events yet">
            Events appear here as soon as Shopify delivers a product or
            collection change to this app.
          </ResourceEmptyState>
        </Card>
      ) : (
        <Card padding="0">
          <IndexFilters
            tabs={TABS.map((tab) => ({
              id: tab.id,
              content: tab.label,
              isLocked: true,
            }))}
            selected={selectedTab}
            onSelect={handleTabSelect}
            canCreateNewView={false}
            queryValue={query}
            queryPlaceholder="Search by store or topic"
            onQueryChange={setQuery}
            onQueryClear={() => setQuery("")}
            filters={filters}
            appliedFilters={appliedFilters}
            onClearAll={() => {
              setQuery("");
              syncedQuery.current = "";
              clearAll();
            }}
            sortOptions={[
              {
                label: "Received",
                value: "received desc",
                directionLabel: "Newest first",
              },
              {
                label: "Received",
                value: "received asc",
                directionLabel: "Oldest first",
              },
            ]}
            sortSelected={[
              sort === SORT_ASC ? "received asc" : "received desc",
            ]}
            onSort={handleSort}
            mode={mode}
            setMode={setMode}
            loading={loading}
          />
          <IndexTable
            resourceName={{ singular: "webhook event", plural: "webhook events" }}
            itemCount={rows.length}
            selectable={false}
            loading={loading}
            emptyState={<NoResultsState resource="webhook events" />}
            headings={[
              { title: "Topic" },
              { title: "Store" },
              { title: "Status" },
              { title: "Received" },
              { title: "Processed" },
              { title: "Retries", alignment: "end" },
              { title: "Error" },
            ]}
            pagination={{
              hasPrevious: page > 1,
              hasNext: page < pageCount,
              previousURL: hrefWith({ page: page - 1 }),
              nextURL: hrefWith({ page: page + 1 }),
              label:
                total === 0
                  ? "No events"
                  : `${formatNumber(firstRow)}–${formatNumber(lastRow)} of ${formatNumber(total)}`,
            }}
          >
            {rows.map((row, index) => {
              const route = topicRoute(row.topic);
              return (
                <IndexTable.Row id={row.id} key={row.id} position={index}>
                  <IndexTable.Cell>
                    <BlockStack gap="050">
                      <PolarisLink url={`/control/webhooks/${row.id}`} data-primary-link>
                        <Text as="span" variant="bodyMd" fontWeight="semibold">
                          {topicLabel(row.topic)}
                        </Text>
                      </PolarisLink>
                      <Text as="span" variant="bodySm" tone="subdued">
                        {route ?? "No receiving route"}
                      </Text>
                    </BlockStack>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <PolarisLink
                      url={storeHrefForShop(storeIds, row.shop, "operations")}
                    >
                      {row.shop}
                    </PolarisLink>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Badge {...webhookBadge(row.status)} />
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    {formatStamp(row.receivedAt)}
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    {formatStamp(row.processedAt)}
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    {row.retryCount ? formatNumber(row.retryCount) : "—"}
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    {row.error ? (
                      <Text as="span" variant="bodySm" tone="critical">
                        {errorSummary(row.error)}
                      </Text>
                    ) : (
                      "—"
                    )}
                  </IndexTable.Cell>
                </IndexTable.Row>
              );
            })}
          </IndexTable>
        </Card>
      )}
    </Page>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
