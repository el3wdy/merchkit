import {
  ActionList,
  BlockStack,
  Box,
  Icon,
  Modal,
  Spinner,
  Text,
  TextField,
} from "@shopify/polaris";
import type { IconSource } from "@shopify/polaris";
import {
  AlertTriangleIcon,
  CashDollarIcon,
  ClockIcon,
  NotificationIcon,
  PersonIcon,
  ProductIcon,
  SearchIcon,
  StoreIcon,
} from "@shopify/polaris-icons";
import { SearchScopeBar } from "./SearchScopeBar";
import {
  groupSearchHits,
  searchKindLabel,
  type SearchHit,
  type SearchHitKind,
} from "./search-hits";

export function SearchSpotlight({
  query,
  searchValue,
  kind,
  allowedKinds,
  hits,
  searching,
  onQueryChange,
  onSelectKind,
  onDismiss,
  onSearchAll,
}: {
  query: string;
  searchValue: string;
  kind: SearchHitKind | null;
  allowedKinds: SearchHitKind[];
  hits: SearchHit[];
  searching: boolean;
  onQueryChange: (value: string) => void;
  onSelectKind: (kind: SearchHitKind | null) => void;
  onDismiss: () => void;
  onSearchAll: () => void;
}) {
  const scopeLabel = kind ? searchKindLabel(kind) : "Stores";
  const sections = groupSearchHits(hits).map((group) => ({
    title: group.title,
    items: group.hits.map((hit) => ({
      content: hit.title,
      helpText: hit.subtitle,
      url: hit.href,
      icon: iconForKind(hit.kind),
      truncate: true,
    })),
  }));

  return (
    <Modal open onClose={onDismiss} title="Search" size="large">
      <Modal.Section>
        <BlockStack gap="400">
          <TextField
            label="Search"
            type="search"
            autoComplete="off"
            placeholder="Search stores, products, users, jobs, and more"
            value={searchValue}
            onChange={onQueryChange}
            clearButton={Boolean(searchValue)}
            onClearButtonClick={() => onQueryChange("")}
            prefix={<Icon source={SearchIcon} tone="subdued" />}
          />
          <SearchScopeBar
            selected={kind}
            allowedKinds={allowedKinds}
            onSelect={onSelectKind}
          />
          {!query ? (
            <Box paddingBlock="800">
              <BlockStack gap="200" inlineAlign="center">
                <Icon source={SearchIcon} tone="subdued" />
                <Text as="p" variant="bodyMd" tone="subdued" alignment="center">
                  Search across Merchkit
                </Text>
              </BlockStack>
            </Box>
          ) : query.length < 2 ? (
            <Box padding="400" paddingBlockStart="0">
              <Text as="p" tone="subdued">
                Keep typing to search {scopeLabel.toLowerCase()}
              </Text>
            </Box>
          ) : searching && hits.length === 0 ? (
            <Box padding="800">
              <BlockStack inlineAlign="center">
                <Spinner size="small" accessibilityLabel="Searching" />
              </BlockStack>
            </Box>
          ) : hits.length === 0 ? (
            <Box padding="800">
              <BlockStack inlineAlign="center" gap="100">
                <Text as="p" variant="bodyMd" alignment="center">
                  {`No ${scopeLabel.toLowerCase()} found`}
                </Text>
                <Text as="p" tone="subdued" alignment="center">
                  Try a different search term.
                </Text>
              </BlockStack>
            </Box>
          ) : (
            <ActionList
              actionRole="option"
              sections={[
                ...sections,
                {
                  items: [
                    {
                      content: `Search ${scopeLabel.toLowerCase()} for “${query}”`,
                      icon: SearchIcon,
                      onAction: onSearchAll,
                    },
                  ],
                },
              ]}
            />
          )}
        </BlockStack>
      </Modal.Section>
    </Modal>
  );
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
