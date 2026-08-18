import { useEffect, useMemo, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import {
  Card,
  IndexFilters,
  IndexFiltersMode,
  IndexTable,
  Link as PolarisLink,
  Page,
  Text,
  TextField,
  useSetIndexFiltersMode,
} from "@shopify/polaris";
import { requireStaff } from "../control/auth.server";
import { listAuditLogs } from "../control/audit";
import { storeIdMap } from "../control/accounts";
import { storeHrefForShop } from "../control/store-urls";
import {
  formatNumber,
  useFormatStamp,
  labelFor,
  NoResultsState,
  ResourceEmptyState,
  useUrlFilters,
} from "../control/polaris";
import { ControlRouteError } from "../control/polaris/RouteError";

const PAGE_SIZE = 50;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireStaff(request, "can_view_logs");
  const url = new URL(request.url);
  const shop = url.searchParams.get("shop") ?? "";
  const action = url.searchParams.get("action") ?? "";
  const q = url.searchParams.get("q") ?? "";
  const requestedPage = Number(url.searchParams.get("page") ?? "1");
  const safePage = Math.max(
    Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1,
    1,
  );
  const first = await listAuditLogs({
    shop: shop || undefined,
    action: action || undefined,
    q: q || undefined,
    take: PAGE_SIZE,
    skip: (safePage - 1) * PAGE_SIZE,
  });
  const pages = Math.max(1, Math.ceil(first.total / PAGE_SIZE));
  const page = Math.min(safePage, pages);
  const result =
    page === safePage
      ? first
      : await listAuditLogs({
          shop: shop || undefined,
          action: action || undefined,
          q: q || undefined,
          take: PAGE_SIZE,
          skip: (page - 1) * PAGE_SIZE,
        });
  const storeIds = await storeIdMap(
    result.items.map((row) => row.shop).filter((value): value is string => Boolean(value)),
  );
  return { ...result, shop, action, q, page, pages, pageSize: PAGE_SIZE, storeIds };
};

export default function AuditPage() {
  const formatStamp = useFormatStamp();
  const { items, shop, action, q, total, page, pages, pageSize, storeIds } =
    useLoaderData<typeof loader>();
  const { setFilters, clearAll, hrefWith } = useUrlFilters();
  const { mode, setMode } = useSetIndexFiltersMode();
  const [query, setQuery] = useState(q);
  const [shopQuery, setShopQuery] = useState(shop);
  useEffect(() => setQuery(q), [q]);
  useEffect(() => setShopQuery(shop), [shop]);
  useEffect(() => {
    if (query === q) return;
    const timer = setTimeout(() => setFilters({ q: query }), 300);
    return () => clearTimeout(timer);
  }, [q, query, setFilters]);
  useEffect(() => {
    if (shopQuery === shop) return;
    const timer = setTimeout(() => setFilters({ shop: shopQuery }), 300);
    return () => clearTimeout(timer);
  }, [shop, shopQuery, setFilters]);

  const hasFilters = Boolean(shop || action || q);
  const appliedFilters = useMemo(() => {
    const list = [];
    if (shop) {
      list.push({
        key: "shop",
        label: `Store: ${shop}`,
        onRemove: () => setFilters({ shop: "" }),
      });
    }
    if (action) {
      list.push({
        key: "action",
        label: `Action: ${labelFor(action)}`,
        onRemove: () => setFilters({ action: "" }),
      });
    }
    return list;
  }, [action, setFilters, shop]);

  return (
    <Page
      title="Audit log"
      fullWidth
    >
      <Card padding="0">
        <IndexFilters
          queryValue={query}
          queryPlaceholder="Search by staff member"
          onQueryChange={setQuery}
          onQueryClear={() => setQuery("")}
          tabs={[]}
          selected={0}
          canCreateNewView={false}
          filters={[
            {
              key: "shop",
              label: "Store",
              shortcut: true,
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
            },
          ]}
          appliedFilters={appliedFilters}
          onClearAll={() => {
            setQuery("");
            setShopQuery("");
            clearAll();
          }}
          mode={mode}
          setMode={setMode}
          cancelAction={{
            onAction: () => {
              setQuery(q);
              setShopQuery(shop);
              setMode(IndexFiltersMode.Default);
            },
            disabled: false,
            loading: false,
          }}
        />

        {items.length === 0 ? (
          hasFilters ? (
            <NoResultsState resource="audit entries" />
          ) : (
            <ResourceEmptyState heading="No administrative changes yet">
              Staff actions across the platform are recorded here as they happen.
            </ResourceEmptyState>
          )
        ) : (
          <IndexTable
            resourceName={{ singular: "entry", plural: "entries" }}
            itemCount={items.length}
            selectable={false}
            headings={[
              { title: "When" },
              { title: "Actor" },
              { title: "Action" },
              { title: "Store" },
              { title: "Previous value" },
              { title: "New value" },
            ]}
            pagination={{
              hasPrevious: page > 1,
              hasNext: page < pages,
              previousURL: hrefWith({ page: page - 1 }),
              nextURL: hrefWith({ page: page + 1 }),
              label:
                total === 0
                  ? "No entries"
                  : `${formatNumber((page - 1) * pageSize + 1)}–${formatNumber(Math.min(page * pageSize, total))} of ${formatNumber(total)}`,
            }}
          >
            {items.map((row, index) => (
              <IndexTable.Row id={row.id} key={row.id} position={index}>
                <IndexTable.Cell>{formatStamp(row.createdAt)}</IndexTable.Cell>
                <IndexTable.Cell>{row.actor}</IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" fontWeight="semibold">
                    {labelFor(row.action)}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  {row.shop ? (
                    <PolarisLink url={storeHrefForShop(storeIds, row.shop)}>
                      {row.shop}
                    </PolarisLink>
                  ) : (
                    "—"
                  )}
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" tone="subdued" truncate>
                    {row.oldValue || "—"}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" truncate>
                    {row.newValue || "—"}
                  </Text>
                </IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        )}
      </Card>
    </Page>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
