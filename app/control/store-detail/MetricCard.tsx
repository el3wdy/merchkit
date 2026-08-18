import type { ReactNode } from "react";
import { BlockStack, Card, InlineStack, Text } from "@shopify/polaris";

/**
 * Shopify's "metrics card" pattern: a Card holding a label, a large value, and
 * optional supporting detail. Composed purely from Polaris primitives — there
 * is no Polaris stat component to use instead.
 */
export function MetricCard({
  label,
  value,
  detail,
  badge,
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <Card>
      <BlockStack gap="100">
        <Text as="p" variant="bodySm" tone="subdued">
          {label}
        </Text>
        <InlineStack gap="200" blockAlign="center" wrap={false}>
          <Text as="p" variant="headingLg">
            {value}
          </Text>
          {badge}
        </InlineStack>
        {detail ? (
          <Text as="p" variant="bodySm" tone="subdued">
            {detail}
          </Text>
        ) : null}
      </BlockStack>
    </Card>
  );
}
