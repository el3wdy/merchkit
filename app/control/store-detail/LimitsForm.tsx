import { useState } from "react";
import { Form } from "react-router";
import {
  Badge,
  BlockStack,
  Button,
  Checkbox,
  Collapsible,
  InlineGrid,
  InlineStack,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import { CodeBlock } from "../polaris";
import type { PlanLimits } from "../types";

const NUMBER_LIMITS = [
  ["maxProducts", "Products", "Maximum products included"],
  ["maxRelationships", "Relationships", "Maximum accepted relationships"],
  ["aiProcessingLimit", "AI processing", "Monthly AI processing allowance"],
  ["aiFreeAllowance", "AI free allowance", "Included free AI requests each month"],
  ["aiDailyLimit", "AI daily limit", "Maximum AI requests per UTC day"],
  ["rebuildLimit", "Full rebuilds", "Full catalog rebuilds per period"],
  ["historyRetentionDays", "History retention", "Days of operational history"],
] as const;

const TOGGLES = [
  ["manualRules", "Manual relationship rules"],
  ["advancedRules", "Advanced relationship rules"],
  ["webhookSync", "Webhook synchronization"],
  ["catalogIntelligence", "Catalog intelligence"],
  ["priorityProcessing", "Priority processing"],
] as const;

type NumberKey = (typeof NUMBER_LIMITS)[number][0];
type ToggleKey = (typeof TOGGLES)[number][0];

/**
 * Per-store overrides on top of the plan's limits. Submits the same
 * `custom_limits` intent and `customLimitsJson` payload the server already
 * expects — only the presentation changed.
 */
export function LimitsForm({ limits }: { limits: PlanLimits }) {
  const [numbers, setNumbers] = useState<Record<NumberKey, string>>(() => {
    const initial = {} as Record<NumberKey, string>;
    for (const [key] of NUMBER_LIMITS) {
      const value = limits[key];
      initial[key] = value == null || value < 0 ? "" : String(value);
    }
    return initial;
  });
  const [unlimited, setUnlimited] = useState<Record<NumberKey, boolean>>(() => {
    const initial = {} as Record<NumberKey, boolean>;
    for (const [key] of NUMBER_LIMITS) {
      const value = limits[key];
      initial[key] = key === "aiFreeAllowance" ? false : value == null || value < 0;
    }
    return initial;
  });
  const [toggles, setToggles] = useState<Record<ToggleKey, boolean>>(() => {
    const initial = {} as Record<ToggleKey, boolean>;
    for (const [key] of TOGGLES) initial[key] = limits[key] === true;
    return initial;
  });
  const [supportLevel, setSupportLevel] = useState(limits.supportLevel);
  const [showEffective, setShowEffective] = useState(false);
  const [editing, setEditing] = useState(false);

  const payload = JSON.stringify({
    ...Object.fromEntries(
      NUMBER_LIMITS.map(([key]) => {
        if (key === "aiFreeAllowance") {
          const parsed = Number(numbers[key]);
          return [key, Number.isFinite(parsed) && parsed >= 0 ? parsed : 0];
        }
        if (unlimited[key]) return [key, null];
        const parsed = Number(numbers[key]);
        return [key, Number.isFinite(parsed) && parsed >= 0 ? parsed : null];
      }),
    ),
    ...toggles,
    supportLevel,
  });

  return (
    <BlockStack gap="400">
      <InlineGrid columns={{ xs: 1, sm: 2, lg: 5 }} gap="300">
        {NUMBER_LIMITS.map(([key, label]) => (
          <BlockStack gap="100" key={key}>
            <Text as="span" variant="bodySm" tone="subdued">{label}</Text>
            <Text as="span" variant="headingMd">
              {unlimited[key] ? "Unlimited" : formatLimit(numbers[key])}
            </Text>
          </BlockStack>
        ))}
      </InlineGrid>

      <InlineStack gap="200" blockAlign="center" wrap>
        <Button
          onClick={() => setEditing((open) => !open)}
          ariaExpanded={editing}
          ariaControls="limit-override-editor"
          disclosure={editing ? "up" : "down"}
        >
          {editing ? "Hide limit overrides" : "Edit limit overrides"}
        </Button>
        <Badge>Store-specific exceptions</Badge>
      </InlineStack>

      <Collapsible
        open={editing}
        id="limit-override-editor"
        transition={{ duration: "150ms", timingFunction: "ease-in-out" }}
      >
        <Form method="post">
          <input type="hidden" name="intent" value="custom_limits" />
          <input type="hidden" name="customLimitsJson" value={payload} />
          <BlockStack gap="400">
            <Text as="p" variant="bodySm" tone="subdued">
              These values apply only to this store. Leave a limit as Unlimited only when the account exception is intentional.
            </Text>
            <InlineGrid columns={{ xs: 1, sm: 2, lg: 5 }} gap="300">
              {NUMBER_LIMITS.map(([key, label, hint]) => (
                <BlockStack gap="150" key={key}>
                  <TextField
                    label={label}
                    helpText={hint}
                    type="number"
                    min={0}
                    value={unlimited[key] ? "" : numbers[key]}
                    onChange={(value) =>
                      setNumbers((current) => ({ ...current, [key]: value }))
                    }
                    disabled={unlimited[key]}
                    placeholder={unlimited[key] ? "Unlimited" : undefined}
                    autoComplete="off"
                  />
                  {key === "aiFreeAllowance" ? null : (
                    <Checkbox
                      label="Unlimited"
                      checked={unlimited[key]}
                      onChange={(checked) =>
                        setUnlimited((current) => ({ ...current, [key]: checked }))
                      }
                    />
                  )}
                </BlockStack>
              ))}
            </InlineGrid>

            <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
              <BlockStack gap="200">
                <Text as="h3" variant="headingSm">Included capabilities</Text>
                {TOGGLES.map(([key, label]) => (
                  <Checkbox
                    key={key}
                    label={label}
                    checked={toggles[key]}
                    onChange={(checked) =>
                      setToggles((current) => ({ ...current, [key]: checked }))
                    }
                  />
                ))}
              </BlockStack>

              <Select
                label="Support level"
                value={supportLevel}
                onChange={setSupportLevel}
                options={[
                  { label: "Community", value: "community" },
                  { label: "Email", value: "email" },
                  { label: "Priority", value: "priority" },
                  { label: "Dedicated", value: "dedicated" },
                ]}
              />
            </InlineGrid>

            <InlineStack gap="200" blockAlign="center" wrap>
              <Button submit variant="primary">Save limit overrides</Button>
              <Button
                variant="plain"
                onClick={() => setShowEffective((open) => !open)}
                ariaExpanded={showEffective}
                ariaControls="effective-limits"
                disclosure={showEffective ? "up" : "down"}
              >
                {showEffective ? "Hide effective limits" : "Show effective limits"}
              </Button>
            </InlineStack>

            <Collapsible
              open={showEffective}
              id="effective-limits"
              transition={{ duration: "150ms", timingFunction: "ease-in-out" }}
            >
              <Text as="p" variant="bodySm" tone="subdued">
                The limits currently applied to this store, after plan defaults and overrides are merged.
              </Text>
              <CodeBlock>{JSON.stringify(limits, null, 2)}</CodeBlock>
            </Collapsible>
          </BlockStack>
        </Form>
      </Collapsible>
    </BlockStack>
  );
}

function formatLimit(value: string): string {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toLocaleString() : "—";
}
