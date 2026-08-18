import { useEffect, useMemo, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";
import {
  Badge,
  Button,
  ButtonGroup,
  Card,
  IndexFilters,
  IndexFiltersMode,
  IndexTable,
  Link as PolarisLink,
  Page,
  Text,
  useSetIndexFiltersMode,
} from "@shopify/polaris";
import prisma from "../db.server";
import { requireStaff } from "../control/auth.server";
import { storeIdMap } from "../control/accounts";
import { storeHrefForShop } from "../control/store-urls";
import { refreshAlerts } from "../control/alerts";
import {
  alertStatusBadge,
  useFormatStamp,
  labelFor,
  NoResultsState,
  ResourceEmptyState,
  severityBadge,
  useActionToast,
  useUrlFilters,
} from "../control/polaris";
import { ControlRouteError } from "../control/polaris/RouteError";

const VIEWS = [
  { label: "All", status: "" },
  { label: "Open", status: "open" },
  { label: "Acknowledged", status: "acknowledged" },
  { label: "Resolved", status: "resolved" },
] as const;

const PAGE_SIZE = 50;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireStaff(request, "can_view_logs");
  await refreshAlerts().catch(() => undefined);
  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? "";
  const severity = url.searchParams.get("severity") ?? "";
  const q = url.searchParams.get("q") ?? "";
  const requestedPage = Number(url.searchParams.get("page") ?? "1");
  const where = {
    ...(status ? { status } : {}),
    ...(severity ? { severity } : {}),
    ...(q
      ? { OR: [{ shop: { contains: q } }, { message: { contains: q } }, { type: { contains: q } }] }
      : {}),
  };
  const total = await prisma.alert.count({ where });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(
    Math.max(Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1, 1),
    pages,
  );
  const alerts = await prisma.alert.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });
  const storeIds = await storeIdMap(alerts.map((alert) => alert.shop));
  return { alerts, storeIds, status, severity, q, total, page, pages, pageSize: PAGE_SIZE };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const staff = await requireStaff(request, "can_view_logs");
  const form = await request.formData();
  const id = String(form.get("id") ?? "");
  const intent = String(form.get("intent") ?? "");
  try {
    if (intent === "ack") {
      await prisma.alert.update({
        where: { id },
        data: {
          status: "acknowledged",
          acknowledgedAt: new Date(),
          acknowledgedBy: staff.email,
        },
      });
      return { ok: true, message: "Alert acknowledged" };
    }
    if (intent === "resolve") {
      await prisma.alert.update({
        where: { id },
        data: { status: "resolved", resolvedAt: new Date() },
      });
      return { ok: true, message: "Alert resolved" };
    }
    return { ok: false, message: "Unknown action" };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
};

export default function AlertsPage() {
  const formatStamp = useFormatStamp();
  const { alerts, storeIds, status, severity, q, total, page, pages, pageSize } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const { setFilters, clearAll, hrefWith } = useUrlFilters();
  const { mode, setMode } = useSetIndexFiltersMode();
  const [query, setQuery] = useState(q);
  useEffect(() => setQuery(q), [q]);
  useEffect(() => {
    if (query === q) return;
    const timer = setTimeout(() => setFilters({ q: query }), 300);
    return () => clearTimeout(timer);
  }, [q, query, setFilters]);

  useActionToast(actionData);

  const selectedView = Math.max(
    0,
    VIEWS.findIndex((view) => view.status === status),
  );

  const appliedFilters = useMemo(() => {
    const applied = [];
    if (severity) {
      applied.push({
        key: "severity",
        label: `Severity: ${labelFor(severity)}`,
        onRemove: () => setFilters({ severity: "" }),
      });
    }
    return applied;
  }, [setFilters, severity]);

  const hasFilters = Boolean(q || severity || status);

  return (
    <Page
      title="Alerts"
      fullWidth
    >
      <Card padding="0">
        <IndexFilters
          queryValue={query}
          queryPlaceholder="Search alerts by store, type, or message"
          onQueryChange={setQuery}
          onQueryClear={() => setQuery("")}
          tabs={VIEWS.map((view, index) => ({
            id: `alerts-${index}`,
            content: view.label,
            isLocked: true,
          }))}
          selected={selectedView}
          onSelect={(index) => setFilters({ status: VIEWS[index].status })}
          canCreateNewView={false}
          filters={[
            {
              key: "severity",
              label: "Severity",
              filter: (
                <ButtonGroup>
                  {["info", "warning", "critical"].map((value) => (
                    <Button
                      key={value}
                      pressed={severity === value}
                      onClick={() =>
                        setFilters({ severity: severity === value ? "" : value })
                      }
                    >
                      {labelFor(value)}
                    </Button>
                  ))}
                </ButtonGroup>
              ),
              shortcut: true,
            },
          ]}
          appliedFilters={appliedFilters}
          onClearAll={() => {
            setQuery("");
            clearAll();
          }}
          mode={mode}
          setMode={setMode}
          cancelAction={{
            onAction: () => {
              setQuery(q);
              setMode(IndexFiltersMode.Default);
            },
            disabled: false,
            loading: false,
          }}
        />

        {alerts.length === 0 ? (
          hasFilters ? (
            <NoResultsState resource="alerts" />
          ) : total === 0 ? (
            <ResourceEmptyState heading="No alerts">
              The platform is operating normally. Alerts appear here when a monitored
              condition needs review.
            </ResourceEmptyState>
          ) : (
            <NoResultsState resource="alerts" />
          )
        ) : (
          <IndexTable
            resourceName={{ singular: "alert", plural: "alerts" }}
            itemCount={alerts.length}
            selectable={false}
            lastColumnSticky
            headings={[
              { title: "Reported" },
              { title: "Store" },
              { title: "Category" },
              { title: "Severity" },
              { title: "Status" },
              { title: "What happened" },
              { title: "Actions" },
            ]}
            pagination={{
              hasPrevious: page > 1,
              hasNext: page < pages,
              previousURL: hrefWith({ page: page - 1 }),
              nextURL: hrefWith({ page: page + 1 }),
              label:
                total === 0
                  ? "No alerts"
                  : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}`,
            }}
          >
            {alerts.map((alert, index) => (
              <IndexTable.Row id={alert.id} key={alert.id} position={index}>
                <IndexTable.Cell>{formatStamp(alert.createdAt)}</IndexTable.Cell>
                <IndexTable.Cell>
                  {alert.shop ? (
                    <PolarisLink url={storeHrefForShop(storeIds, alert.shop)}>
                      {alert.shop}
                    </PolarisLink>
                  ) : (
                    "—"
                  )}
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" variant="bodySm">
                    {labelFor(alert.type)}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Badge {...severityBadge(alert.severity)} />
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Badge {...alertStatusBadge(alert.status)} />
                </IndexTable.Cell>
                <IndexTable.Cell>{alert.message}</IndexTable.Cell>
                <IndexTable.Cell>
                  <ButtonGroup>
                    {alert.status === "open" ? (
                      <Form method="post">
                        <input type="hidden" name="id" value={alert.id} />
                        <input type="hidden" name="intent" value="ack" />
                        <Button submit size="micro" variant="primary">
                          Acknowledge
                        </Button>
                      </Form>
                    ) : null}
                    {alert.status !== "resolved" ? (
                      <Form method="post">
                        <input type="hidden" name="id" value={alert.id} />
                        <input type="hidden" name="intent" value="resolve" />
                        <Button submit size="micro">
                          Resolve
                        </Button>
                      </Form>
                    ) : null}
                  </ButtonGroup>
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
