import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData, useNavigate } from "react-router";
import {
  Badge,
  BlockStack,
  Box,
  Card,
  Icon,
  InlineStack,
  Page,
  ResourceItem,
  ResourceList,
  Text,
} from "@shopify/polaris";
import type { IconSource } from "@shopify/polaris";
import {
  AlertTriangleIcon,
  CashDollarIcon,
  ClockIcon,
  NotificationIcon,
  PersonIcon,
  ProductIcon,
  StoreIcon,
} from "@shopify/polaris-icons";
import { requireStaff } from "../control/auth.server";
import { globalSearch } from "../control/search";
import { SearchScopeBar } from "../control/SearchScopeBar";
import {
  allowedSearchKinds,
  groupSearchHits,
  parseSearchKind,
  searchKindLabel,
  type SearchHitKind,
} from "../control/search-hits";
import { NoResultsState, ResourceEmptyState } from "../control/polaris";
import { ControlRouteError } from "../control/polaris/RouteError";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const staff = await requireStaff(request, "can_view_stores");
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const kind = parseSearchKind(url.searchParams.get("kind"));
  const hits = q
    ? await globalSearch(q, { kind, capabilities: staff.capabilities })
    : [];
  return {
    q,
    kind,
    hits,
    allowedKinds: allowedSearchKinds(staff.capabilities),
  };
};

export default function SearchPage() {
  const { q, kind, hits, allowedKinds } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const groups = groupSearchHits(hits);
  const scopeLabel = kind ? searchKindLabel(kind) : "Stores";

  const setKind = (next: SearchHitKind | null) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (next) params.set("kind", next);
    navigate(`/control/search?${params}`);
  };

  return (
    <Page
      title={q || "Search"}
      subtitle={
        q
          ? `${hits.length} ${hits.length === 1 ? "result" : "results"} in ${scopeLabel.toLowerCase()}`
          : undefined
      }
      fullWidth
    >
      <BlockStack gap="400">
        <Card padding="0">
          <Box paddingBlockStart="300">
            <SearchScopeBar
              selected={kind}
              allowedKinds={allowedKinds}
              onSelect={setKind}
            />
          </Box>
        </Card>

        {!q ? (
          <ResourceEmptyState heading="Find anything in Merchkit">
            Choose a type, then search from the top bar. Without a type, only
            stores are searched.
          </ResourceEmptyState>
        ) : hits.length === 0 ? (
          <NoResultsState resource={scopeLabel.toLowerCase()} withFilters={false} />
        ) : (
          groups.map((group) => (
            <Card key={group.kind} padding="0">
              <Box padding="400" paddingBlockEnd="200">
                <InlineStack gap="200" blockAlign="center">
                  <Text as="h2" variant="headingMd">
                    {searchKindLabel(group.kind)}
                  </Text>
                  <Badge>{String(group.hits.length)}</Badge>
                </InlineStack>
              </Box>
              <ResourceList
                resourceName={resourceNameFor(group.kind)}
                items={group.hits}
                renderItem={(hit) => (
                  <ResourceItem
                    id={`${hit.kind}-${hit.id}`}
                    url={hit.href}
                    media={<Icon source={iconForKind(hit.kind)} />}
                    accessibilityLabel={`View ${hit.title}`}
                  >
                    <Text as="span" variant="bodyMd" fontWeight="semibold">
                      {hit.title}
                    </Text>
                    {hit.subtitle ? (
                      <Text as="p" variant="bodySm" tone="subdued">
                        {hit.subtitle}
                      </Text>
                    ) : null}
                  </ResourceItem>
                )}
              />
            </Card>
          ))
        )}
      </BlockStack>
    </Page>
  );
}

function resourceNameFor(kind: SearchHitKind): {
  singular: string;
  plural: string;
} {
  switch (kind) {
    case "store":
      return { singular: "store", plural: "stores" };
    case "product":
      return { singular: "product", plural: "products" };
    case "staff":
      return { singular: "user", plural: "users" };
    case "job":
      return { singular: "job", plural: "jobs" };
    case "webhook":
      return { singular: "webhook", plural: "webhooks" };
    case "alert":
      return { singular: "alert", plural: "alerts" };
    case "plan":
      return { singular: "plan", plural: "plans" };
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function iconForKind(kind: SearchHitKind): IconSource {
  switch (kind) {
    case "store":
      return StoreIcon;
    case "product":
      return ProductIcon;
    case "staff":
      return PersonIcon;
    case "job":
      return ClockIcon;
    case "webhook":
      return NotificationIcon;
    case "alert":
      return AlertTriangleIcon;
    case "plan":
      return CashDollarIcon;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
