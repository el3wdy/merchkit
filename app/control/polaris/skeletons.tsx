import {
  BlockStack,
  Box,
  Card,
  Layout,
  SkeletonBodyText,
  SkeletonDisplayText,
  SkeletonPage,
  SkeletonTabs,
} from "@shopify/polaris";

/** Loading state for an index route: filter bar plus table rows. */
export function IndexPageSkeleton({
  title,
  rows = 8,
  primaryAction = false,
}: {
  title?: string;
  rows?: number;
  primaryAction?: boolean;
}) {
  return (
    <SkeletonPage title={title} primaryAction={primaryAction}>
      <Layout>
        <Layout.Section>
          <Card padding="0">
            <Box padding="400">
              <SkeletonBodyText lines={2} />
            </Box>
            <Box padding="400" paddingBlockStart="0">
              <SkeletonBodyText lines={rows} />
            </Box>
          </Card>
        </Layout.Section>
      </Layout>
    </SkeletonPage>
  );
}

/** Loading state for a detail route with tabs and a sidebar. */
export function DetailPageSkeleton({ title }: { title?: string }) {
  return (
    <SkeletonPage title={title} primaryAction backAction>
      <Layout>
        <Layout.Section>
          <BlockStack gap="400">
            <Card>
              <SkeletonTabs count={5} />
            </Card>
            <Card>
              <BlockStack gap="400">
                <SkeletonDisplayText size="small" />
                <SkeletonBodyText lines={6} />
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
        <Layout.Section variant="oneThird">
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="300">
                <SkeletonDisplayText size="small" />
                <SkeletonBodyText lines={3} />
              </BlockStack>
            </Card>
            <Card>
              <BlockStack gap="300">
                <SkeletonDisplayText size="small" />
                <SkeletonBodyText lines={3} />
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
      </Layout>
    </SkeletonPage>
  );
}

/** Loading state for a settings-style page of annotated sections. */
export function SettingsPageSkeleton({
  title,
  sections = 3,
}: {
  title?: string;
  sections?: number;
}) {
  return (
    <SkeletonPage title={title} primaryAction>
      <Layout>
        {Array.from({ length: sections }, (_, index) => (
          <Layout.Section key={index}>
            <Card>
              <BlockStack gap="400">
                <SkeletonDisplayText size="small" />
                <SkeletonBodyText lines={4} />
              </BlockStack>
            </Card>
          </Layout.Section>
        ))}
      </Layout>
    </SkeletonPage>
  );
}
