import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { useActionData, useLoaderData } from "react-router";
import {
  Badge,
  BlockStack,
  Box,
  Button,
  Card,
  Collapsible,
  DescriptionList,
  IndexTable,
  InlineStack,
  Layout,
  Link as PolarisLink,
  Page,
  Text,
} from "@shopify/polaris";
import prisma from "../db.server";
import { clientIp, requireStaff } from "../control/auth.server";
import { hasCapability } from "../control/capabilities";
import { loadAccount } from "../control/accounts";
import { productStorefrontUrl } from "../control/storefront-url";
import { shopAdmin } from "../control/shop-admin";
import { loadShopSnapshot } from "../platform/shop-snapshot";
import { storeHref } from "../control/store-urls";
import { handleStoreAction, toActionData } from "../control/store-actions";
import { assertRateLimit } from "../control/rate-limit";
import {
  changedFieldList,
  errorSummary,
  topicLabel,
  topicRoute,
} from "../control/webhook-topics";
import {
  CodeBlock,
  ConfirmAction,
  ErrorBanner,
  formatNumber,
  labelFor,
  relationshipStatusBadge,
  useFormatStamp,
  useActionToast,
  webhookBadge,
} from "../control/polaris";
import { ControlRouteError } from "../control/polaris/RouteError";

const HISTORY_SIZE = 20;

function prettyJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function productHandleFromPayload(raw: string): string | null {
  try {
    const payload = JSON.parse(raw) as { handle?: unknown };
    return typeof payload.handle === "string" && payload.handle.trim()
      ? payload.handle.trim()
      : null;
  } catch {
    return null;
  }
}

async function resolveStorefrontUrl(
  shop: string,
  cachedStoreUrl: string | null | undefined,
): Promise<string | null> {
  if (cachedStoreUrl) return cachedStoreUrl;

  try {
    const { admin } = await shopAdmin(shop);
    const snapshot = await loadShopSnapshot(admin, shop);
    if (snapshot.storeUrl) {
      await prisma.shopAccount.updateMany({
        where: { shop },
        data: { storeUrl: snapshot.storeUrl },
      });
    }
    return snapshot.storeUrl;
  } catch {
    // The event remains inspectable when Shopify access has been revoked or
    // the shop was removed; only the optional storefront link is unavailable.
    return null;
  }
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const staff = await requireStaff(request, "can_view_logs");
  const event = await prisma.webhookEvent.findUnique({
    where: { id: params.id ?? "" },
  });
  if (!event) throw new Response("Webhook event not found", { status: 404 });

  // The genuine equivalent of "delivery history" for inbound events: every
  // other delivery of this topic for this store.
  const isProductResource = event.resourceGid?.startsWith(
    "gid://shopify/Product/",
  );
  const [account, history, product, relationships] = await Promise.all([
    loadAccount(event.shop),
    prisma.webhookEvent.findMany({
      where: { shop: event.shop, topic: event.topic },
      orderBy: { receivedAt: "desc" },
      take: HISTORY_SIZE,
    }),
    isProductResource && event.resourceGid
      ? prisma.productRecord.findUnique({
          where: {
            shop_gid: { shop: event.shop, gid: event.resourceGid },
          },
          select: { title: true, handle: true },
        })
      : Promise.resolve(null),
    isProductResource && event.resourceGid
      ? prisma.relationship.findMany({
          where: {
            shop: event.shop,
            status: { not: "rejected" },
            OR: [
              { sourceGid: event.resourceGid },
              { targetGid: event.resourceGid },
            ],
          },
          orderBy: [{ position: "asc" }, { updatedAt: "desc" }],
          take: 20,
          select: {
            id: true,
            sourceGid: true,
            targetGid: true,
            type: true,
            status: true,
            origin: true,
            confidence: true,
          },
        })
      : Promise.resolve([]),
  ]);
  const relatedGids = [
    ...new Set(
      relationships.map((row) =>
        row.sourceGid === event.resourceGid ? row.targetGid : row.sourceGid,
      ),
    ),
  ];
  const relatedRecords = relatedGids.length
    ? await prisma.productRecord.findMany({
        where: { shop: event.shop, gid: { in: relatedGids } },
        select: {
          gid: true,
          title: true,
          handle: true,
          published: true,
          archived: true,
        },
      })
    : [];
  const productHandle =
    product?.handle ?? productHandleFromPayload(event.payload);
  const storefrontUrl =
    isProductResource && productHandle
      ? await resolveStorefrontUrl(event.shop, account?.storeUrl)
      : null;
  const publicProductUrl = isProductResource
    ? productStorefrontUrl(storefrontUrl, productHandle)
    : null;
  const relatedByGid = new Map(
    relatedRecords.map((record) => [record.gid, record]),
  );

  return {
    event: {
      id: event.id,
      shop: event.shop,
      topic: event.topic,
      webhookId: event.webhookId,
      resourceGid: event.resourceGid,
      status: event.status,
      receivedAt: event.receivedAt.toISOString(),
      processedAt: event.processedAt?.toISOString() ?? null,
      shopifyUpdatedAt: event.shopifyUpdatedAt?.toISOString() ?? null,
      error: event.error,
      retryCount: event.retryCount,
      changedFields: changedFieldList(event.changedFields),
      product: productHandle
        ? {
            title: product?.title || null,
            handle: productHandle,
            publicUrl: publicProductUrl,
          }
        : null,
    },
    relatedProducts: relationships.map((relationship) => {
      const gid =
        relationship.sourceGid === event.resourceGid
          ? relationship.targetGid
          : relationship.sourceGid;
      const record = relatedByGid.get(gid);
      return {
        id: relationship.id,
        gid,
        title: record?.title ?? null,
        handle: record?.handle ?? null,
        type: relationship.type,
        status: relationship.status,
        origin: relationship.origin,
        confidence: relationship.confidence,
        publicUrl:
          record?.published && !record.archived
            ? productStorefrontUrl(storefrontUrl, record.handle)
            : null,
      };
    }),
    payload: prettyJson(event.payload),
    history: history.map((row) => ({
      id: row.id,
      status: row.status,
      receivedAt: row.receivedAt.toISOString(),
      processedAt: row.processedAt?.toISOString() ?? null,
      retryCount: row.retryCount,
      error: row.error,
    })),
    store: account
      ? { id: account.id, name: account.name, shop: account.shop }
      : null,
    canRetry: hasCapability(staff.capabilities, "can_run_sync"),
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const staff = await requireStaff(request, "can_run_sync");
  const event = await prisma.webhookEvent.findUnique({
    where: { id: params.id ?? "" },
    select: { shop: true },
  });
  if (!event) throw new Response("Webhook event not found", { status: 404 });
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent !== "retry_webhooks") {
    return { ok: false, message: "Unknown action" };
  }
  assertRateLimit(`${staff.id}:${intent}`);
  try {
    const result = await handleStoreAction(
      staff,
      event.shop,
      form,
      clientIp(request),
    );
    return toActionData(result);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
};

export default function WebhookEventDetail() {
  const formatStamp = useFormatStamp();
  const { event, relatedProducts, payload, history, store, canRetry } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  useActionToast(actionData);
  const [payloadOpen, setPayloadOpen] = useState(false);
  const [confirmRetry, setConfirmRetry] = useState(false);

  const failed = event.status === "failed";
  const route = topicRoute(event.topic);
  const storeLink = store ? storeHref(store.id, "operations") : null;

  const summary = [
    {
      term: "Store",
      description: storeLink ? (
        <PolarisLink url={storeLink}>{store?.name ?? event.shop}</PolarisLink>
      ) : (
        event.shop
      ),
    },
    { term: "Shop domain", description: event.shop },
    {
      term: "Topic",
      description: `${topicLabel(event.topic)} (${event.topic})`,
    },
    {
      term: "Receiving route",
      description: route ?? "No route in this app subscribes to this topic",
    },
    { term: "Webhook ID", description: event.webhookId },
    {
      term: "Resource",
      description: event.product?.publicUrl ? (
        <BlockStack gap="100">
          <PolarisLink url={event.product.publicUrl} external>
            {event.product.title || event.product.handle}
          </PolarisLink>
          <Text as="span" variant="bodySm" tone="subdued">
            {event.product.publicUrl}
          </Text>
        </BlockStack>
      ) : (
        event.resourceGid || "—"
      ),
    },
    {
      term: "Status",
      description: <Badge {...webhookBadge(event.status)} />,
    },
    { term: "Received", description: formatStamp(event.receivedAt) },
    { term: "Processed", description: formatStamp(event.processedAt) },
    {
      term: "Shopify updated at",
      description: formatStamp(event.shopifyUpdatedAt),
    },
    { term: "Retries", description: formatNumber(event.retryCount) },
    {
      term: "Changed fields",
      description: event.changedFields.length ? (
        <InlineStack gap="100" wrap>
          {event.changedFields.map((field) => (
            <Badge key={field}>{field}</Badge>
          ))}
        </InlineStack>
      ) : (
        "—"
      ),
    },
  ];

  return (
    <Page
      fullWidth
      backAction={{ content: "Webhooks", url: "/control/webhooks" }}
      title={topicLabel(event.topic)}
      subtitle={store?.name ?? event.shop}
      titleMetadata={<Badge {...webhookBadge(event.status)} />}
      primaryAction={
        failed && canRetry
          ? {
              content: "Retry failed webhooks",
              onAction: () => setConfirmRetry(true),
            }
          : undefined
      }
    >
      <Layout>
        <Layout.Section>
          <BlockStack gap="400">
            {failed && event.error ? (
              <ErrorBanner title="Processing failed">{event.error}</ErrorBanner>
            ) : null}

            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Event details
                </Text>
                <DescriptionList items={summary} />
              </BlockStack>
            </Card>

            {event.product ? (
              <Card padding="0">
                <Box padding="400" paddingBlockEnd="200">
                  <InlineStack align="space-between" blockAlign="center">
                    <BlockStack gap="100">
                      <Text as="h2" variant="headingMd">
                        Related products
                      </Text>
                      <Text as="p" variant="bodySm" tone="subdued">
                        Relationships currently stored for this product.
                      </Text>
                    </BlockStack>
                    <Badge tone="info">
                      {formatNumber(relatedProducts.length)}
                    </Badge>
                  </InlineStack>
                </Box>
                {relatedProducts.length ? (
                  <IndexTable
                    resourceName={{
                      singular: "related product",
                      plural: "related products",
                    }}
                    itemCount={relatedProducts.length}
                    selectable={false}
                    headings={[
                      { title: "Product" },
                      { title: "Relationship" },
                      { title: "Status" },
                      { title: "Origin" },
                      { title: "Confidence", alignment: "end" },
                    ]}
                  >
                    {relatedProducts.map((relatedProduct, index) => (
                      <IndexTable.Row
                        id={relatedProduct.id}
                        key={relatedProduct.id}
                        position={index}
                      >
                        <IndexTable.Cell>
                          <BlockStack gap="050">
                            {relatedProduct.publicUrl ? (
                              <PolarisLink
                                url={relatedProduct.publicUrl}
                                external
                              >
                                {relatedProduct.title ||
                                  relatedProduct.handle ||
                                  relatedProduct.gid}
                              </PolarisLink>
                            ) : (
                              <Text as="span" variant="bodyMd">
                                {relatedProduct.title ||
                                  relatedProduct.handle ||
                                  relatedProduct.gid}
                              </Text>
                            )}
                            {relatedProduct.handle ? (
                              <Text as="span" variant="bodySm" tone="subdued">
                                /products/{relatedProduct.handle}
                              </Text>
                            ) : null}
                          </BlockStack>
                        </IndexTable.Cell>
                        <IndexTable.Cell>
                          {labelFor(relatedProduct.type)}
                        </IndexTable.Cell>
                        <IndexTable.Cell>
                          <Badge
                            {...relationshipStatusBadge(relatedProduct.status)}
                          />
                        </IndexTable.Cell>
                        <IndexTable.Cell>
                          {labelFor(relatedProduct.origin)}
                        </IndexTable.Cell>
                        <IndexTable.Cell>
                          {relatedProduct.confidence.toFixed(2)}
                        </IndexTable.Cell>
                      </IndexTable.Row>
                    ))}
                  </IndexTable>
                ) : (
                  <Box padding="400" paddingBlockStart="200">
                    <Text as="p" tone="subdued">
                      No active related products are stored for this product.
                    </Text>
                  </Box>
                )}
              </Card>
            ) : null}

            <Card padding="0">
              <Box padding="400" paddingBlockEnd="200">
                <BlockStack gap="100">
                  <Text as="h2" variant="headingMd">
                    Delivery history
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    The last {formatNumber(HISTORY_SIZE)} deliveries of this
                    topic for {event.shop}.
                  </Text>
                </BlockStack>
              </Box>
              <IndexTable
                resourceName={{ singular: "delivery", plural: "deliveries" }}
                itemCount={history.length}
                selectable={false}
                headings={[
                  { title: "Received" },
                  { title: "Status" },
                  { title: "Processed" },
                  { title: "Retries", alignment: "end" },
                  { title: "Error" },
                ]}
              >
                {history.map((row, index) => {
                  const current = row.id === event.id;
                  return (
                    <IndexTable.Row
                      id={row.id}
                      key={row.id}
                      position={index}
                      tone={current ? "subdued" : undefined}
                    >
                      <IndexTable.Cell>
                        <InlineStack gap="200" blockAlign="center">
                          {current ? (
                            <Text
                              as="span"
                              variant="bodyMd"
                              fontWeight="semibold"
                            >
                              {formatStamp(row.receivedAt)}
                            </Text>
                          ) : (
                            <PolarisLink url={`/control/webhooks/${row.id}`}>
                              {formatStamp(row.receivedAt)}
                            </PolarisLink>
                          )}
                          {current ? (
                            <Badge tone="info">This event</Badge>
                          ) : null}
                        </InlineStack>
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        <Badge {...webhookBadge(row.status)} />
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        {formatStamp(row.processedAt)}
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        {row.retryCount ? formatNumber(row.retryCount) : "—"}
                      </IndexTable.Cell>
                      <IndexTable.Cell>
                        {row.error ? (
                          <Text as="span" variant="bodySm" tone="critical">
                            {errorSummary(row.error)}
                          </Text>
                        ) : (
                          "—"
                        )}
                      </IndexTable.Cell>
                    </IndexTable.Row>
                  );
                })}
              </IndexTable>
            </Card>

            <Card>
              <BlockStack gap="300">
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h2" variant="headingMd">
                    Payload
                  </Text>
                  <Button
                    onClick={() => setPayloadOpen((open) => !open)}
                    ariaExpanded={payloadOpen}
                    ariaControls="webhook-payload"
                    disclosure={payloadOpen ? "up" : "down"}
                  >
                    {payloadOpen ? "Hide payload" : "Show payload"}
                  </Button>
                </InlineStack>
                <Collapsible
                  id="webhook-payload"
                  open={payloadOpen}
                  expandOnPrint
                >
                  <CodeBlock maxHeight="24rem">{payload}</CodeBlock>
                </Collapsible>
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>

        <Layout.Section variant="oneThird">
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Related views
                </Text>
                <BlockStack gap="200">
                  {storeLink ? (
                    <PolarisLink url={storeLink}>Store operations</PolarisLink>
                  ) : null}
                  <PolarisLink
                    url={`/control/webhooks?shop=${encodeURIComponent(event.shop)}`}
                  >
                    All events for this store
                  </PolarisLink>
                  <PolarisLink
                    url={`/control/webhooks?topic=${encodeURIComponent(event.topic)}`}
                  >
                    All events for this topic
                  </PolarisLink>
                  <PolarisLink url="/control/webhooks?status=failed">
                    Failed events
                  </PolarisLink>
                </BlockStack>
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
      </Layout>
      {confirmRetry && canRetry ? (
        <ConfirmAction
          hideTrigger
          open
          onOpenChange={(next) => {
            if (!next) setConfirmRetry(false);
          }}
          intent="retry_webhooks"
          label="Retry failed webhooks"
          variant="primary"
          description={`Requeues every failed webhook event for ${event.shop} (up to 50 at a time), including this one. Each retry increments the event's retry count.`}
        />
      ) : null}
    </Page>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
