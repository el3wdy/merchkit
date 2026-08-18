import { useMemo, useState } from "react";
import {
  BlockStack,
  Box,
  Button,
  Checkbox,
  Collapsible,
  InlineStack,
  Text,
  TextField,
} from "@shopify/polaris";
import { ALL_CAPABILITIES, type Capability } from "../capabilities";
import {
  ALL_PERMISSION_GROUPS,
  CAPABILITY_COPY,
  matchesPermissionQuery,
} from "../staff-permissions";

export function PermissionEditor({
  selected,
  onChange,
  disabled,
}: {
  selected: Capability[];
  onChange: (next: Capability[]) => void;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const allOpen = ALL_PERMISSION_GROUPS.every((group) => open[group.title]);

  const visible = useMemo(() => {
    return ALL_PERMISSION_GROUPS.map((group) => ({
      ...group,
      capabilities: group.capabilities.filter((capability) =>
        matchesPermissionQuery(capability, query),
      ),
    })).filter((group) => group.capabilities.length > 0);
  }, [query]);

  const visibleIds = visible.flatMap((group) => group.capabilities);
  const allVisibleSelected =
    visibleIds.length > 0 &&
    visibleIds.every((capability) => selected.includes(capability));

  const toggleGroupOpen = (title: string) => {
    setOpen((current) => ({ ...current, [title]: !current[title] }));
  };

  const setExpanded = (next: boolean) => {
    setOpen(
      Object.fromEntries(
        ALL_PERMISSION_GROUPS.map((group) => [group.title, next]),
      ),
    );
  };

  const setCapability = (capability: Capability, checked: boolean) => {
    onChange(
      ALL_CAPABILITIES.filter((item) =>
        item === capability ? checked : selected.includes(item),
      ),
    );
  };

  const setGroup = (group: Capability[], checked: boolean) => {
    onChange(
      ALL_CAPABILITIES.filter((item) =>
        group.includes(item) ? checked : selected.includes(item),
      ),
    );
  };

  const selectVisible = (checked: boolean) => {
    onChange(
      ALL_CAPABILITIES.filter((item) =>
        visibleIds.includes(item) ? checked : selected.includes(item),
      ),
    );
  };

  return (
    <BlockStack gap="400">
      <TextField
        label="Search permissions"
        labelHidden
        value={query}
        onChange={setQuery}
        placeholder="Search"
        autoComplete="off"
        clearButton
        onClearButtonClick={() => setQuery("")}
        disabled={disabled}
      />
      <InlineStack gap="300" wrap>
        <Button
          disabled={disabled || visibleIds.length === 0}
          onClick={() => selectVisible(!allVisibleSelected)}
        >
          {allVisibleSelected ? "Clear all permissions" : "Select all permissions"}
        </Button>
        <Button onClick={() => setExpanded(!allOpen)}>
          {allOpen ? "Collapse all" : "Expand all"}
        </Button>
      </InlineStack>

      <BlockStack gap="200">
        {visible.length === 0 ? (
          <Text as="p" variant="bodySm" tone="subdued">
            No permissions match “{query}”.
          </Text>
        ) : (
          visible.map((group) => {
            const granted = group.capabilities.filter((capability) =>
              selected.includes(capability),
            ).length;
            const expanded = Boolean(query) || Boolean(open[group.title]);
            const allInGroup = group.capabilities.every((capability) =>
              selected.includes(capability),
            );
            const panelId = `permission-group-${group.title.toLowerCase()}`;
            return (
              <Box
                key={group.title}
                borderColor="border"
                borderWidth="025"
                borderRadius="200"
                overflowX="hidden"
                overflowY="hidden"
              >
                <Box padding="200">
                  <Button
                    variant="tertiary"
                    fullWidth
                    textAlign="left"
                    disclosure={expanded ? "up" : "down"}
                    ariaExpanded={expanded}
                    ariaControls={panelId}
                    onClick={() => toggleGroupOpen(group.title)}
                  >
                    {`${group.title} · ${granted}/${group.capabilities.length}`}
                  </Button>
                </Box>
                <Collapsible id={panelId} open={expanded}>
                  <Box padding="400" paddingBlockStart="0" borderBlockStartWidth="025" borderColor="border">
                    <BlockStack gap="300">
                      <Checkbox
                        label={`Select all in ${group.title}`}
                        checked={allInGroup}
                        disabled={disabled}
                        onChange={(checked) => setGroup(group.capabilities, checked)}
                      />
                      {group.capabilities.map((capability) => (
                        <Checkbox
                          key={capability}
                          label={CAPABILITY_COPY[capability].label}
                          helpText={CAPABILITY_COPY[capability].helpText}
                          checked={selected.includes(capability)}
                          disabled={disabled}
                          onChange={(checked) => setCapability(capability, checked)}
                        />
                      ))}
                    </BlockStack>
                  </Box>
                </Collapsible>
              </Box>
            );
          })
        )}
      </BlockStack>
    </BlockStack>
  );
}
