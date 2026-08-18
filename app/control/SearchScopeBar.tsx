import {
  Box,
  InlineStack,
  Text,
  UnstyledButton,
} from "@shopify/polaris";
import {
  SEARCH_SCOPES,
  type SearchHitKind,
} from "./search-hits";

export function SearchScopeBar({
  selected,
  allowedKinds,
  onSelect,
}: {
  selected: SearchHitKind | null;
  allowedKinds: SearchHitKind[];
  onSelect: (kind: SearchHitKind | null) => void;
}) {
  const scopes = SEARCH_SCOPES.filter((scope) =>
    allowedKinds.includes(scope.kind),
  );
  if (scopes.length === 0) return null;

  return (
    <Box paddingInline="300" paddingBlockEnd="200">
      <InlineStack gap="200" wrap>
        {scopes.map((scope) => {
          const pressed = selected === scope.kind;
          return (
            <UnstyledButton
              key={scope.kind}
              pressed={pressed}
              accessibilityLabel={scope.label}
              onMouseDown={(event: { preventDefault: () => void }) =>
                event.preventDefault()
              }
              onClick={() => onSelect(pressed ? null : scope.kind)}
            >
              <Box
                background={
                  pressed ? "bg-fill-secondary-selected" : "bg-fill-secondary"
                }
                paddingBlock="100"
                paddingInline="300"
                borderRadius="full"
              >
                <Text as="span" variant="bodySm">
                  {scope.label}
                </Text>
              </Box>
            </UnstyledButton>
          );
        })}
      </InlineStack>
    </Box>
  );
}
