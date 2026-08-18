import type { CSSProperties, ReactNode } from "react";
import {
  Banner,
  BlockStack,
  Box,
  Card,
  EmptySearchResult,
  EmptyState,
  Scrollable,
  Text,
} from "@shopify/polaris";

/**
 * Shopify Admin empty-state illustration from the Polaris EmptyState examples.
 * Decorative — EmptyState sets alt="" so screen readers skip it.
 */
export const EMPTY_STATE_IMAGE =
  "https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png";

const CODE_STYLE: CSSProperties = {
  margin: 0,
  fontFamily: "var(--p-font-family-mono)",
  fontSize: "var(--p-font-size-300)",
  lineHeight: "var(--p-font-line-height-400)",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
};

/** Collapsed technical dumps (job logs, webhook payloads, JSON). */
export function CodeBlock({
  children,
  maxHeight,
}: {
  children: string;
  maxHeight?: string;
}) {
  const body = (
    <Box background="bg-surface-secondary" borderRadius="200" padding="300">
      <pre style={CODE_STYLE}>{children}</pre>
    </Box>
  );
  if (!maxHeight) return body;
  return (
    <Scrollable shadow focusable style={{ maxHeight }}>
      {body}
    </Scrollable>
  );
}

/**
 * Nothing exists yet. Use for a resource that has genuinely never been
 * populated, not for a filter that matched nothing.
 */
export function ResourceEmptyState({
  heading,
  children,
  action,
  secondaryAction,
}: {
  heading: string;
  children: string;
  action?: { content: string; url?: string; onAction?: () => void };
  secondaryAction?: { content: string; url?: string; onAction?: () => void };
}) {
  return (
    <EmptyState
      heading={heading}
      action={action}
      secondaryAction={secondaryAction}
      image={EMPTY_STATE_IMAGE}
    >
      <p>{children}</p>
    </EmptyState>
  );
}

/**
 * Filters or search matched nothing. Polaris draws this differently from a
 * true empty state, and the distinction matters — one is "add something", the
 * other is "change your query".
 */
export function NoResultsState({
  resource,
  withFilters = true,
}: {
  resource: string;
  withFilters?: boolean;
}) {
  return (
    <EmptySearchResult
      title={`No ${resource} found`}
      description={
        withFilters
          ? "Try changing the filters or search term."
          : "Try a different search term."
      }
      withIllustration
    />
  );
}

/** Recoverable failure inside an otherwise working page. */
export function ErrorBanner({
  title,
  children,
  onDismiss,
  action,
}: {
  title: string;
  children?: ReactNode;
  onDismiss?: () => void;
  action?: { content: string; url?: string; onAction?: () => void };
}) {
  return (
    <Banner title={title} tone="critical" onDismiss={onDismiss} action={action}>
      {children ? <p>{children}</p> : null}
    </Banner>
  );
}

/** Some rows succeeded and some did not. */
export function PartialFailureBanner({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: { content: string; url?: string; onAction?: () => void };
}) {
  return (
    <Banner title={title} tone="warning" action={action}>
      {children ? <p>{children}</p> : null}
    </Banner>
  );
}

/**
 * The staff member is authenticated but lacks the capability. Shown instead of
 * the section rather than hiding it silently, so operators understand why a
 * control is missing.
 */
export function PermissionDenied({
  resource,
  capability,
}: {
  resource: string;
  capability?: string;
}) {
  return (
    <Card>
      <BlockStack gap="200">
        <Text as="h2" variant="headingMd">
          You do not have access to {resource}
        </Text>
        <Text as="p" variant="bodyMd" tone="subdued">
          {capability
            ? `This section requires the ${capability} permission. Ask an administrator to grant it.`
            : "Ask an administrator to grant your role access to this section."}
        </Text>
      </BlockStack>
    </Card>
  );
}
