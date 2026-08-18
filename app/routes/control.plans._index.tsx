import { useEffect, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import {
  Badge,
  Button,
  Card,
  IndexFilters,
  IndexFiltersMode,
  IndexTable,
  Page,
  Text,
  useSetIndexFiltersMode,
} from "@shopify/polaris";
import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { requireStaff } from "../control/auth.server";
import { parseLimits } from "../control/types";
import { formatLimit } from "../control/plan-fields";
import {
  ControlRouteError,
  formatMoneyAmount,
  formatNumber,
  NoResultsState,
  planAvailabilityBadge,
  ResourceEmptyState,
  useUrlFilters,
} from "../control/polaris";

const VIEWS = [
  { id: "all", label: "All", status: "" },
  { id: "available", label: "Available", status: "available" },
  { id: "inactive", label: "Inactive", status: "inactive" },
] as const;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireStaff(request, "can_view_billing");
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const status = url.searchParams.get("status") ?? "";
  const where: Prisma.PlanWhereInput = {
    ...(q
      ? { OR: [{ name: { contains: q } }, { handle: { contains: q } }] }
      : {}),
    ...(status === "available" ? { active: true } : {}),
    ...(status === "inactive" ? { active: false } : {}),
  };
  const [plans, storeCounts] = await Promise.all([
    prisma.plan.findMany({
      where,
      orderBy: { sortOrder: "asc" },
    }),
    prisma.shopAccount.groupBy({
      by: ["planId"],
      _count: { _all: true },
    }),
  ]);
  const storesByPlan = Object.fromEntries(
    storeCounts
      .filter((row) => row.planId)
      .map((row) => [row.planId as string, row._count._all]),
  );
  return {
    q,
    status,
    plans: plans.map((plan) => {
      const limits = parseLimits(plan.limitsJson);
      return {
        id: plan.id,
        handle: plan.handle,
        name: plan.name,
        monthlyPriceCents: plan.monthlyPriceCents,
        currency: plan.currency,
        trialDays: plan.trialDays,
        active: plan.active,
        storeCount: storesByPlan[plan.id] ?? 0,
        maxProducts: limits.maxProducts,
      };
    }),
  };
};

export default function PlansIndexPage() {
  const { plans, q, status } = useLoaderData<typeof loader>();
  const { setFilters, clearAll, loading } = useUrlFilters();
  const { mode, setMode } = useSetIndexFiltersMode();
  const [query, setQuery] = useState(q);
  useEffect(() => setQuery(q), [q]);
  useEffect(() => {
    if (query === q) return;
    const timer = setTimeout(() => setFilters({ q: query }), 300);
    return () => clearTimeout(timer);
  }, [q, query, setFilters]);

  const selectedView = Math.max(
    0,
    VIEWS.findIndex((view) => view.status === status),
  );
  const hasFilters = Boolean(q || status);

  return (
    <Page title="Plans" fullWidth>
      <Card padding="0">
        <IndexFilters
          queryValue={query}
          queryPlaceholder="Search plans"
          onQueryChange={setQuery}
          onQueryClear={() => setQuery("")}
          tabs={VIEWS.map((view) => ({
            id: `plans-${view.id}`,
            content: view.label,
            isLocked: true,
          }))}
          selected={selectedView}
          onSelect={(index) => setFilters({ status: VIEWS[index].status })}
          canCreateNewView={false}
          filters={[]}
          appliedFilters={[]}
          onClearAll={() => {
            setQuery("");
            clearAll();
          }}
          mode={mode}
          setMode={setMode}
          loading={loading}
          cancelAction={{
            onAction: () => {
              setQuery(q);
              setMode(IndexFiltersMode.Default);
            },
            disabled: false,
            loading: false,
          }}
        />
        {plans.length === 0 ? (
          hasFilters ? (
            <NoResultsState resource="plans" />
          ) : (
            <ResourceEmptyState heading="No plans yet">
              Plans appear here after the platform is seeded.
            </ResourceEmptyState>
          )
        ) : (
          <IndexTable
            resourceName={{ singular: "plan", plural: "plans" }}
            itemCount={plans.length}
            selectable={false}
            lastColumnSticky
            headings={[
              { title: "Plan" },
              { title: "Price" },
              { title: "Trial" },
              { title: "Products" },
              { title: "Stores", alignment: "end" },
              { title: "Status" },
            ]}
          >
            {plans.map((plan, index) => (
              <IndexTable.Row id={plan.id} key={plan.id} position={index}>
                <IndexTable.Cell>
                  <Button
                    variant="plain"
                    url={`/control/plans/${plan.id}`}
                    dataPrimaryLink
                  >
                    {plan.name}
                  </Button>
                  <Text as="p" variant="bodySm" tone="subdued">
                    {plan.handle}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" numeric>
                    {formatMoneyAmount(plan.monthlyPriceCents, plan.currency)}
                  </Text>
                  <Text as="span" variant="bodySm" tone="subdued">
                    {" "}
                    / month
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  {plan.trialDays > 0 ? `${plan.trialDays} days` : "None"}
                </IndexTable.Cell>
                <IndexTable.Cell>{formatLimit(plan.maxProducts)}</IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" numeric alignment="end">
                    {formatNumber(plan.storeCount)}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Badge {...planAvailabilityBadge(plan.active)} />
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
