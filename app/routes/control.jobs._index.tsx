import { useCallback, useEffect, useMemo, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { redirect, useLoaderData, useRevalidator } from "react-router";
import type { Prisma } from "@prisma/client";
import {
  Badge,
  Card,
  ChoiceList,
  IndexFilters,
  IndexTable,
  Link as PolarisLink,
  Page,
  Text,
  TextField,
  useSetIndexFiltersMode,
} from "@shopify/polaris";
import type { IndexFiltersProps } from "@shopify/polaris";

import prisma from "../db.server";
import { requireStaff } from "../control/auth.server";
import { storeIdMap } from "../control/accounts";
import { storeHrefForShop } from "../control/store-urls";
import {
  ControlRouteError,
  NoResultsState,
  ResourceEmptyState,
  formatNumber,
  useFormatStamp,
  jobBadge,
  labelFor,
  useUrlFilters,
} from "../control/polaris";

/** Saved views. The `query` strings are a public contract: other pages link here. */
const VIEWS = [
  { id: "all", label: "All", query: "" },
  { id: "running", label: "Running", query: "view=running" },
  { id: "failed", label: "Failed", query: "view=failed" },
  { id: "catalog-sync", label: "Catalog sync", query: "view=catalog-sync" },
  { id: "related-products", label: "Relationship builds", query: "view=related-products" },
] as const;

type ViewId = (typeof VIEWS)[number]["id"];

const STATUSES = ["running", "success", "error", "cancelled", "paused"] as const;

const PAGE_SIZE = 50;

function resolveView(url: URL): ViewId {
  const view = url.searchParams.get("view");
  if (view === "failed" || url.searchParams.get("errors") === "1") return "failed";
  if (view === "running" || view === "catalog-sync" || view === "related-products") {
    return view;
  }
  return "all";
}

/** A view can pin a status; when it does, the Status filter is not offered. */
function viewStatus(view: ViewId): string | null {
  if (view === "failed") return "error";
  if (view === "running") return "running";
  return null;
}

/** A view can pin a job type; when it does, the Job type filter is not offered. */
function viewFeature(view: ViewId): string | null {
  if (view === "catalog-sync" || view === "related-products") return view;
  return null;
}

function durationOf(startedAt: string, finishedAt: string | null, now: string): string {
  const end = finishedAt ?? now;
  const seconds = Math.max(
    0,
    Math.round((new Date(end).getTime() - new Date(startedAt).getTime()) / 1000),
  );
  if (seconds < 60) return finishedAt ? `${seconds}s` : `${seconds}s elapsed`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const body = `${minutes}m ${seconds % 60}s`;
    return finishedAt ? body : `${body} elapsed`;
  }
  const body = `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return finishedAt ? body : `${body} elapsed`;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireStaff(request, "can_view_logs");
  const url = new URL(request.url);

  // Global search deep-links to /control/jobs?job=<id>; that now has a detail route.
  const deepLink = url.searchParams.get("job");
  if (deepLink) throw redirect(`/control/jobs/${encodeURIComponent(deepLink)}`);

  const view = resolveView(url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const status = url.searchParams.get("status") ?? "";
  const type = url.searchParams.get("type") ?? "";
  const shop = (url.searchParams.get("shop") ?? "").trim();
  const sort = url.searchParams.get("sort") === "started asc" ? "started asc" : "started desc";
  const requestedPage = Number(url.searchParams.get("page") ?? "1");
  const page = Number.isFinite(requestedPage) ? Math.max(1, Math.trunc(requestedPage)) : 1;

  const pinnedStatus = viewStatus(view);
  const pinnedFeature = viewFeature(view);

  const where: Prisma.JobRunWhereInput = {
    ...(pinnedStatus ? { status: pinnedStatus } : status ? { status } : {}),
    ...(pinnedFeature ? { featureId: pinnedFeature } : type ? { featureId: type } : {}),
    ...(shop ? { shop: { contains: shop } } : {}),
    ...(q ? { OR: [{ shop: { contains: q } }, { id: { contains: q } }] } : {}),
  };

  const [total, rows, typeRows] = await Promise.all([
    prisma.jobRun.count({ where }),
    prisma.jobRun.findMany({
      where,
      orderBy: { startedAt: sort === "started asc" ? "asc" : "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.jobRun.findMany({
      select: { featureId: true },
      distinct: ["featureId"],
      orderBy: { featureId: "asc" },
    }),
  ]);

  const storeIds = await storeIdMap(rows.map((job) => job.shop));

  return {
    jobs: rows.map((job) => ({
      id: job.id,
      shop: job.shop,
      featureId: job.featureId,
      status: job.status,
      message: job.message,
      startedAt: job.startedAt.toISOString(),
      finishedAt: job.finishedAt?.toISOString() ?? null,
    })),
    types: typeRows.map((row) => row.featureId),
    storeIds,
    total,
    page,
    pageSize: PAGE_SIZE,
    view,
    q,
    status,
    type,
    shop,
    sort,
    /** True when nothing at all is filtered — separates "empty" from "no results". */
    unfiltered: view === "all" && !q && !status && !type && !shop,
    now: new Date().toISOString(),
  };
};

export default function JobsPage() {
  const formatStamp = useFormatStamp();
  const data = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const { setFilters, clearAll, hrefWith, loading } = useUrlFilters();
  const { mode, setMode } = useSetIndexFiltersMode();
  const live = data.jobs.some(
    (job) => job.status === "running" || job.status === "paused",
  );

  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(() => revalidator.revalidate(), 2000);
    return () => window.clearInterval(timer);
  }, [live, revalidator]);

  // The query field stays responsive while the URL (and loader) catch up.
  const [query, setQuery] = useState(data.q);
  const [shopQuery, setShopQuery] = useState(data.shop);
  useEffect(() => setQuery(data.q), [data.q]);
  useEffect(() => setShopQuery(data.shop), [data.shop]);
  useEffect(() => {
    if (query === data.q) return;
    const timer = setTimeout(() => setFilters({ q: query }), 300);
    return () => clearTimeout(timer);
  }, [data.q, query, setFilters]);
  useEffect(() => {
    if (shopQuery === data.shop) return;
    const timer = setTimeout(() => setFilters({ shop: shopQuery }), 300);
    return () => clearTimeout(timer);
  }, [data.shop, shopQuery, setFilters]);

  const selectedTab = Math.max(
    0,
    VIEWS.findIndex((item) => item.id === data.view),
  );

  const handleTabSelect = useCallback(
    (index: number) => {
      const next = VIEWS[index] ?? VIEWS[0];
      // A view pins status and type, so drop both (and the legacy `errors` alias).
      setFilters({
        view: next.id === "all" ? "" : next.id,
        errors: "",
        status: "",
        type: "",
      });
    },
    [setFilters],
  );

  const pinnedStatus = viewStatus(data.view);
  const pinnedFeature = viewFeature(data.view);

  const filters = useMemo(() => {
    const list: IndexFiltersProps["filters"] = [];
    if (!pinnedStatus) {
      list.push({
        key: "status",
        label: "Status",
        filter: (
          <ChoiceList
            title="Status"
            titleHidden
            choices={STATUSES.map((value) => ({
              label: labelFor(value),
              value,
            }))}
            selected={data.status ? [data.status] : []}
            onChange={(selected) => setFilters({ status: selected[0] ?? "" })}
          />
        ),
        shortcut: true,
      });
    }
    if (!pinnedFeature) {
      list.push({
        key: "type",
        label: "Job type",
        filter: (
          <ChoiceList
            title="Job type"
            titleHidden
            choices={data.types.map((value) => ({
              label: labelFor(value),
              value,
            }))}
            selected={data.type ? [data.type] : []}
            onChange={(selected) => setFilters({ type: selected[0] ?? "" })}
          />
        ),
        shortcut: true,
      });
    }
    list.push({
      key: "shop",
      label: "Store",
      filter: (
        <TextField
          label="Store domain"
          labelHidden
          value={shopQuery}
          onChange={setShopQuery}
          placeholder="example.myshopify.com"
          autoComplete="off"
        />
      ),
    });
    return list;
  }, [data.status, data.type, data.types, pinnedFeature, pinnedStatus, setFilters, shopQuery]);

  const appliedFilters = useMemo(() => {
    const list: NonNullable<IndexFiltersProps["appliedFilters"]> = [];
    if (data.status && !pinnedStatus) {
      list.push({
        key: "status",
        label: `Status: ${labelFor(data.status)}`,
        onRemove: () => setFilters({ status: "" }),
      });
    }
    if (data.type && !pinnedFeature) {
      list.push({
        key: "type",
        label: `Job type: ${labelFor(data.type)}`,
        onRemove: () => setFilters({ type: "" }),
      });
    }
    if (data.shop) {
      list.push({
        key: "shop",
        label: `Store: ${data.shop}`,
        onRemove: () => setFilters({ shop: "" }),
      });
    }
    return list;
  }, [data.shop, data.status, data.type, pinnedFeature, pinnedStatus, setFilters]);

  const firstRow = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const lastRow = Math.min(data.page * data.pageSize, data.total);
  const hasNext = data.page * data.pageSize < data.total;
  const hasPrevious = data.page > 1;

  const emptyState = data.unfiltered ? (
    <ResourceEmptyState heading="No jobs have run yet">
      Background work appears here as soon as a catalog sync or relationship rebuild
      starts for a merchant store.
    </ResourceEmptyState>
  ) : (
    <NoResultsState resource="jobs" />
  );

  return (
    <Page
      title="Jobs"
      fullWidth
    >
      <Card padding="0">
        <IndexFilters
          tabs={VIEWS.map((item) => ({ id: item.id, content: item.label }))}
          selected={selectedTab}
          onSelect={handleTabSelect}
          canCreateNewView={false}
          queryValue={query}
          queryPlaceholder="Search by store domain or job ID"
          onQueryChange={setQuery}
          onQueryClear={() => setQuery("")}
          filters={filters}
          appliedFilters={appliedFilters}
          onClearAll={() => clearAll(["view"])}
          sortOptions={[
            {
              label: "Started",
              value: "started desc",
              directionLabel: "Newest first",
            },
            {
              label: "Started",
              value: "started asc",
              directionLabel: "Oldest first",
            },
          ]}
          sortSelected={[data.sort]}
          onSort={(value) => setFilters({ sort: value[0] })}
          mode={mode}
          setMode={setMode}
          loading={loading}
        />
        <IndexTable
          resourceName={{ singular: "job", plural: "jobs" }}
          itemCount={data.jobs.length}
          selectable={false}
          loading={loading}
          emptyState={emptyState}
          headings={[
            { title: "Job" },
            { title: "Store" },
            { title: "Type" },
            { title: "Status" },
            { title: "Started" },
            { title: "Duration" },
            { title: "Result" },
          ]}
          pagination={{
            hasNext,
            hasPrevious,
            nextURL: hasNext ? hrefWith({ page: data.page + 1 }) : undefined,
            previousURL: hasPrevious ? hrefWith({ page: data.page - 1 }) : undefined,
            label:
              data.total === 0
                ? "No jobs"
                : `${formatNumber(firstRow)}–${formatNumber(lastRow)} of ${formatNumber(data.total)}`,
          }}
        >
          {data.jobs.map((job, index) => (
            <IndexTable.Row id={job.id} key={job.id} position={index}>
              <IndexTable.Cell>
                <PolarisLink url={`/control/jobs/${job.id}`} data-primary-link>
                  <Text as="span" variant="bodyMd" fontWeight="semibold">
                    {job.id.slice(-8)}
                  </Text>
                </PolarisLink>
              </IndexTable.Cell>
              <IndexTable.Cell>
                <PolarisLink url={storeHrefForShop(data.storeIds, job.shop, "operations")}>
                  {job.shop}
                </PolarisLink>
              </IndexTable.Cell>
              <IndexTable.Cell>{labelFor(job.featureId)}</IndexTable.Cell>
              <IndexTable.Cell>
                <Badge {...jobBadge(job.status)} />
              </IndexTable.Cell>
              <IndexTable.Cell>{formatStamp(job.startedAt)}</IndexTable.Cell>
              <IndexTable.Cell>
                {durationOf(job.startedAt, job.finishedAt, data.now)}
              </IndexTable.Cell>
              <IndexTable.Cell>
                <Text as="span" variant="bodyMd" tone="subdued" truncate>
                  {job.message ?? "—"}
                </Text>
              </IndexTable.Cell>
            </IndexTable.Row>
          ))}
        </IndexTable>
      </Card>
    </Page>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
