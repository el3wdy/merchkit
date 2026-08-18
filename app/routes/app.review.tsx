import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import {
  Form,
  useActionData,
  useLoaderData,
  useNavigate,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  catalogMetrics,
  listLocalProducts,
  listProductFacets,
  loadProductReview,
} from "../features/related-products/local-review.server";
import {
  addManualRelationship,
  changeRelationshipType,
  excludeRelationship,
  lockRelationship,
  removeRelationship,
  setProductLock,
} from "../features/related-products/manual";
import { publishFromStore } from "../features/related-products/publish";
import { rebuildSelected } from "../features/related-products/sync";
import {
  RELATIONSHIP_TYPES,
  type RelationshipType,
} from "../features/related-products/intelligence/types";
import { latestJobRun } from "../platform/jobs";
import {
  EmptyState,
  formatCount,
  formatWhen,
  humanType,
  OverflowMenu,
  parseProductGid,
  ProductCell,
  productAdminHref,
  shopifyStatusLabel,
  shopifyStatusTone,
  showOverlay,
  hideOverlay,
  submitForm,
  useActionToast,
  useFormBusy,
  useSamePageLoading,
} from "./merchkit-ui";

const RELATE_AS = [
  { value: "accessory", label: "Accessory" },
  { value: "similar", label: "Similar" },
  { value: "compatible", label: "Compatible" },
  { value: "alternative", label: "Alternative" },
  { value: "upgrade", label: "Upgrade" },
] as const;

const PAGE_SIZE = 25;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const query = url.searchParams.get("q") ?? "";
  const status = url.searchParams.get("status") ?? "";
  const related = url.searchParams.get("related") ?? "";
  const automation = url.searchParams.get("automation") ?? "";
  const productType = url.searchParams.get("type") ?? "";
  const vendor = url.searchParams.get("vendor") ?? "";
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const id = url.searchParams.get("id");
  const [products, facets, detail, metrics, rebuildJob] = await Promise.all([
    listLocalProducts(session.shop, {
      query,
      status,
      related,
      automation,
      productType,
      vendor,
      offset: Number.isFinite(offset) ? offset : 0,
    }),
    listProductFacets(session.shop),
    id ? loadProductReview(session.shop, id) : null,
    catalogMetrics(session.shop),
    latestJobRun(session.shop, "related-products"),
  ]);
  return {
    products,
    facets,
    query,
    status,
    related,
    automation,
    productType,
    vendor,
    offset: Number.isFinite(offset) ? offset : 0,
    detail,
    metrics,
    publishing: rebuildJob?.status === "running",
    publishMessage: rebuildJob?.message ?? null,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const sourceGid = parseProductGid(String(form.get("sourceGid") ?? ""));
  const targetGid = parseProductGid(String(form.get("targetGid") ?? ""));
  const type = String(form.get("type") ?? "similar") as RelationshipType;
  const nextType = String(form.get("nextType") ?? "") as RelationshipType;

  if (!sourceGid) return { ok: false, message: "Choose a source product" };
  if (
    !RELATIONSHIP_TYPES.includes(type) ||
    (nextType && !RELATIONSHIP_TYPES.includes(nextType))
  ) {
    return { ok: false, message: "Invalid relationship type" };
  }

  if (intent === "add") {
    if (!targetGid) return { ok: false, message: "Select a product" };
    if (targetGid === sourceGid) {
      return { ok: false, message: "Choose a different product" };
    }
    await addManualRelationship(session.shop, sourceGid, targetGid, type, true);
    await publishFromStore(admin, session.shop, [sourceGid]);
    return { ok: true, message: "Added and locked" };
  }
  if (intent === "retype") {
    if (!targetGid || !nextType)
      return { ok: false, message: "Choose a relationship type" };
    await changeRelationshipType(
      session.shop,
      sourceGid,
      targetGid,
      type,
      nextType,
    );
    await publishFromStore(admin, session.shop, [sourceGid]);
    return { ok: true, message: "Relationship updated" };
  }
  if (intent === "remove") {
    await removeRelationship(session.shop, sourceGid, targetGid, type);
    await publishFromStore(admin, session.shop, [sourceGid]);
    return { ok: true, message: "Removed" };
  }
  if (intent === "lock") {
    await lockRelationship(session.shop, sourceGid, targetGid, type, true);
    return { ok: true, message: "Locked" };
  }
  if (intent === "unlock") {
    await lockRelationship(session.shop, sourceGid, targetGid, type, false);
    return { ok: true, message: "Unlocked" };
  }
  if (intent === "exclude") {
    await excludeRelationship(session.shop, sourceGid, targetGid, type);
    await publishFromStore(admin, session.shop, [sourceGid]);
    return { ok: true, message: "Excluded" };
  }
  if (intent === "lock_product") {
    await setProductLock(admin, session.shop, sourceGid, true);
    return { ok: true, message: "Product locked" };
  }
  if (intent === "unlock_product") {
    await setProductLock(admin, session.shop, sourceGid, false);
    return { ok: true, message: "Product unlocked" };
  }
  if (intent === "rebuild_one") {
    await rebuildSelected(admin, session.shop, [sourceGid]);
    return { ok: true, message: "Rebuilt this product" };
  }
  return { ok: false, message: "Unknown action" };
};

export default function ReviewPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  useActionToast(actionData);
  if (data.detail) return <ProductDetail />;
  return <ProductIndex />;
}

function ProductIndex() {
  const {
    products,
    facets,
    query,
    status,
    related,
    automation,
    productType,
    vendor,
    offset,
    metrics,
  } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const [search, setSearch] = useState(query);
  const searchInitialized = useRef(false);
  useEffect(() => setSearch(query), [query]);

  const emptyCatalog =
    products.total === 0 && !query && !status && !related && !automation;
  const filteredEmpty = products.items.length === 0 && !emptyCatalog;
  const loading = useSamePageLoading();

  const href = useCallback(
    ({
      nextOffset = 0,
      nextQuery = query,
    }: {
      nextOffset?: number;
      nextQuery?: string;
    } = {}) => {
      const params = new URLSearchParams();
      if (nextQuery.trim()) params.set("q", nextQuery.trim());
      if (status) params.set("status", status);
      if (related) params.set("related", related);
      if (automation) params.set("automation", automation);
      if (productType) params.set("type", productType);
      if (vendor) params.set("vendor", vendor);
      if (nextOffset) params.set("offset", String(nextOffset));
      const qs = params.toString();
      return qs ? `/app/review?${qs}` : "/app/review";
    },
    [automation, productType, query, related, status, vendor],
  );
  const activeFilterCount = [
    status,
    related,
    automation,
    productType,
    vendor,
  ].filter(Boolean).length;
  const viewLabel =
    related === "with"
      ? "With matches"
      : related === "none"
        ? "Without matches"
        : "All products";

  useEffect(() => {
    if (!searchInitialized.current) {
      searchInitialized.current = true;
      return;
    }
    if (search === query) return;
    const timer = window.setTimeout(() => {
      navigate(href({ nextQuery: search }), { replace: true });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [href, navigate, query, search]);

  return (
    <s-page heading="Products" inlineSize="large">
      {emptyCatalog ? (
        <EmptyState
          heading="Sync the catalog"
          primaryAction={
            <s-button variant="primary" href="/app/sync">
              Sync catalog
            </s-button>
          }
        >
          Products stored in Merchkit appear here after a catalog sync.
        </EmptyState>
      ) : (
        <>
          <s-section>
            <s-grid gap="base">
              <s-grid gap="small-200">
                <s-heading>Relationship coverage</s-heading>
                <s-paragraph color="subdued">
                  Review published matches, then fine-tune individual products
                  when needed.
                </s-paragraph>
              </s-grid>
              <s-grid
                gridTemplateColumns="@container (inline-size <= 560px) 1fr, 1fr auto 1fr auto 1fr"
                gap="small"
              >
                <ProductMetric
                  href="/app/review"
                  label="Products"
                  value={formatCount(metrics.products)}
                  detail="In this catalog"
                />
                <s-divider direction="block" />
                <ProductMetric
                  href="/app/review?related=with"
                  label="With matches"
                  value={formatCount(metrics.productsWithRelationships)}
                  detail="Ready to review"
                />
                <s-divider direction="block" />
                <ProductMetric
                  href="/app/review?related=none"
                  label="Without matches"
                  value={formatCount(
                    Math.max(
                      0,
                      metrics.products - metrics.productsWithRelationships,
                    ),
                  )}
                  detail="May need a rebuild"
                />
              </s-grid>
            </s-grid>
          </s-section>

          <s-section padding="none" accessibilityLabel="Products">
            <Form method="get">
              <s-table
                variant="auto"
                paginate
                loading={loading}
                hasPreviousPage={offset > 0}
                hasNextPage={products.hasNextPage}
                onPreviousPage={() =>
                  navigate(
                    href({ nextOffset: Math.max(0, offset - PAGE_SIZE) }),
                  )
                }
                onNextPage={() =>
                  navigate(href({ nextOffset: offset + PAGE_SIZE }))
                }
              >
                <s-grid
                  slot="filters"
                  gridTemplateColumns="@container (inline-size <= 620px) 1fr, auto 1fr auto"
                  gap="small-200"
                  alignItems="center"
                >
                  <s-button
                    type="button"
                    commandFor="product-views"
                    accessibilityLabel="Choose product view"
                  >
                    {viewLabel}
                  </s-button>
                  <s-search-field
                    name="q"
                    label="Search and filter products"
                    labelAccessibilityVisibility="exclusive"
                    placeholder="Search and filter products"
                    value={search}
                    onInput={(event) => setSearch(event.currentTarget.value)}
                  />
                  <s-button
                    type="button"
                    commandFor="product-filter-popover"
                    command="--toggle"
                  >
                    {activeFilterCount
                      ? `Filters (${activeFilterCount})`
                      : "Filter"}
                  </s-button>
                </s-grid>
                <s-table-header-row>
                  <s-table-header listSlot="primary">Product</s-table-header>
                  <s-table-header listSlot="labeled">
                    Shopify status
                  </s-table-header>
                  <s-table-header listSlot="labeled">
                    Relationships
                  </s-table-header>
                  <s-table-header listSlot="labeled">Automation</s-table-header>
                  <s-table-header listSlot="labeled">
                    Last generated
                  </s-table-header>
                  <s-table-header listSlot="kicker">Actions</s-table-header>
                </s-table-header-row>
                <s-table-body>
                  {filteredEmpty ? (
                    <s-table-row>
                      <s-table-cell>
                        <s-stack
                          direction="inline"
                          gap="base"
                          alignItems="center"
                        >
                          <s-paragraph>
                            No products match those filters.
                          </s-paragraph>
                          <s-link href="/app/review">Clear filters</s-link>
                        </s-stack>
                      </s-table-cell>
                    </s-table-row>
                  ) : (
                    products.items.map((product) => {
                      const subtitle = [product.vendor, product.productType]
                        .filter(Boolean)
                        .join(" · ");
                      const menuId = `product-menu-${product.id.replace(/[^a-zA-Z0-9]/g, "")}`;
                      return (
                        <s-table-row key={product.id}>
                          <s-table-cell>
                            <ProductCell
                              href={`/app/review?id=${encodeURIComponent(product.id)}`}
                              title={product.title}
                              subtitle={subtitle}
                              imageUrl={product.imageUrl}
                            />
                          </s-table-cell>
                          <s-table-cell>
                            <s-badge tone={shopifyStatusTone(product.status)}>
                              {shopifyStatusLabel(product.status)}
                            </s-badge>
                          </s-table-cell>
                          <s-table-cell>
                            {product.relatedCount
                              ? formatCount(product.relatedCount)
                              : "None"}
                          </s-table-cell>
                          <s-table-cell>
                            {product.locked ? "Locked" : "Automatic"}
                          </s-table-cell>
                          <s-table-cell>
                            {formatWhen(product.lastGeneratedAt)}
                          </s-table-cell>
                          <s-table-cell>
                            <OverflowMenu
                              id={menuId}
                              label={`Actions for ${product.title}`}
                            >
                              <s-button
                                variant="tertiary"
                                href={`/app/review?id=${encodeURIComponent(product.id)}`}
                              >
                                Review
                              </s-button>
                              <s-button
                                variant="tertiary"
                                href={productAdminHref(product.id)}
                              >
                                Open in Shopify
                              </s-button>
                            </OverflowMenu>
                          </s-table-cell>
                        </s-table-row>
                      );
                    })
                  )}
                </s-table-body>
              </s-table>
              <s-menu id="product-views" accessibilityLabel="Product views">
                <s-button href="/app/review">All products</s-button>
                <s-button href="/app/review?related=with">
                  With matches
                </s-button>
                <s-button href="/app/review?related=none">
                  Without matches
                </s-button>
                <s-button href="/app/review?automation=locked">
                  Locked products
                </s-button>
              </s-menu>
              <s-popover id="product-filter-popover">
                <s-box padding="base" minInlineSize="320px">
                  <s-grid gap="base">
                    <s-heading>Filters</s-heading>
                    <s-select name="status" label="Status" value={status}>
                      <s-option value="">All statuses</s-option>
                      <s-option value="ACTIVE">Active</s-option>
                      <s-option value="DRAFT">Draft</s-option>
                      <s-option value="ARCHIVED">Archived</s-option>
                    </s-select>
                    <s-select
                      name="related"
                      label="Relationships"
                      value={related}
                    >
                      <s-option value="">All relationships</s-option>
                      <s-option value="with">Has relationships</s-option>
                      <s-option value="none">No relationships</s-option>
                    </s-select>
                    <s-select
                      name="automation"
                      label="Automation"
                      value={automation}
                    >
                      <s-option value="">All automation</s-option>
                      <s-option value="automatic">Automatic</s-option>
                      <s-option value="locked">Locked</s-option>
                    </s-select>
                    {facets.productTypes.length ? (
                      <s-select
                        name="type"
                        label="Product type"
                        value={productType}
                      >
                        <s-option value="">All product types</s-option>
                        {facets.productTypes.map((item) => (
                          <s-option key={item} value={item}>
                            {item}
                          </s-option>
                        ))}
                      </s-select>
                    ) : null}
                    {facets.vendors.length ? (
                      <s-select name="vendor" label="Vendor" value={vendor}>
                        <s-option value="">All vendors</s-option>
                        {facets.vendors.map((item) => (
                          <s-option key={item} value={item}>
                            {item}
                          </s-option>
                        ))}
                      </s-select>
                    ) : null}
                    <s-button-group gap="base">
                      <s-button type="submit" variant="primary">
                        Apply filters
                      </s-button>
                      <s-button href="/app/review">Clear all</s-button>
                    </s-button-group>
                  </s-grid>
                </s-box>
              </s-popover>
            </Form>
          </s-section>
        </>
      )}
    </s-page>
  );
}

function ProductMetric({
  href,
  label,
  value,
  detail,
}: {
  href: string;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <s-clickable
      href={href}
      paddingBlock="small-400"
      paddingInline="small-100"
      borderRadius="base"
    >
      <s-grid gap="small-300">
        <s-heading>{label}</s-heading>
        <s-text type="strong">{value}</s-text>
        <s-paragraph color="subdued">{detail}</s-paragraph>
      </s-grid>
    </s-clickable>
  );
}

function ProductDetail() {
  const { detail, publishing } = useLoaderData<typeof loader>();
  const shopify = useAppBridge();
  const busy = useFormBusy();
  const [pending, setPending] = useState<{
    intent: "remove" | "exclude";
    targetGid: string;
    type: string;
    title: string;
  } | null>(null);
  const [retype, setRetype] = useState<{
    targetGid: string;
    type: string;
    title: string;
  } | null>(null);
  const [picked, setPicked] = useState<{ id: string; title: string } | null>(
    null,
  );
  const [advancedGid, setAdvancedGid] = useState("");

  useEffect(() => {
    if (picked) showOverlay("add-type-modal");
    else hideOverlay("add-type-modal");
  }, [picked]);
  useEffect(() => {
    if (pending) showOverlay("confirm-edge-modal");
    else hideOverlay("confirm-edge-modal");
  }, [pending]);
  useEffect(() => {
    if (retype) showOverlay("retype-modal");
    else hideOverlay("retype-modal");
  }, [retype]);

  if (!detail) return null;
  const sourceGid = detail.id;
  const accepted = detail.relationships.filter(
    (edge) => edge.status === "accepted",
  );
  const rejected = detail.relationships.filter(
    (edge) => edge.status === "rejected",
  );

  async function openPicker() {
    const selected = await shopify.resourcePicker({
      type: "product",
      multiple: false,
      action: "add",
      filter: { variants: false },
    });
    const product = selected?.[0];
    if (!product) return;
    if (product.id === sourceGid) {
      shopify.toast.show("Choose a different product");
      return;
    }
    setPicked({ id: product.id, title: product.title });
  }

  return (
    <s-page heading={detail.title} inlineSize="base">
      <s-link slot="breadcrumb-actions" href="/app/review">
        Products
      </s-link>
      <s-button
        slot="primary-action"
        variant="primary"
        type="button"
        onClick={() => submitForm("rebuild-one-form")}
        {...(busy("rebuild_one") ? { loading: true } : {})}
      >
        Generate matches
      </s-button>
      <s-button slot="secondary-actions" href={productAdminHref(detail.id)}>
        Open in Shopify
      </s-button>
      <s-button
        slot="secondary-actions"
        commandFor="product-overflow"
        icon="menu-vertical"
        accessibilityLabel="More actions"
        type="button"
      />
      <s-menu id="product-overflow" accessibilityLabel="More actions">
        <s-button
          variant="tertiary"
          type="button"
          onClick={() => submitForm("lock-product-form")}
        >
          {detail.locked ? "Allow automatic updates" : "Lock automation"}
        </s-button>
        <s-button
          variant="tertiary"
          type="button"
          onClick={() => submitForm("rebuild-one-form")}
        >
          Regenerate
        </s-button>
      </s-menu>

      {publishing && accepted.length === 0 ? (
        <s-banner heading="Generating matches" tone="info">
          {"Merchkit is still writing related products onto this item."}
        </s-banner>
      ) : null}

      {accepted.length === 0 ? (
        <EmptyState
          heading="No related products yet"
          primaryAction={
            <s-button
              variant="primary"
              type="button"
              onClick={() => submitForm("rebuild-one-form")}
              {...(busy("rebuild_one") ? { loading: true } : {})}
            >
              Generate matches
            </s-button>
          }
          secondaryAction={
            <s-button type="button" onClick={() => void openPicker()}>
              Add product
            </s-button>
          }
        >
          Generate matches from the catalog, or add a product by hand.
        </EmptyState>
      ) : (
        <s-section padding="none" accessibilityLabel="Related products">
          <s-table variant="auto">
            <s-table-header-row>
              <s-table-header listSlot="primary">Product</s-table-header>
              <s-table-header listSlot="labeled">Relationship</s-table-header>
              <s-table-header listSlot="labeled">Source</s-table-header>
              <s-table-header listSlot="labeled">Match</s-table-header>
              <s-table-header listSlot="labeled">State</s-table-header>
              <s-table-header listSlot="kicker">Actions</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {accepted.map((edge) => {
                const menuId = `edge-${edge.targetGid}-${edge.type}`.replace(
                  /[^a-zA-Z0-9-]/g,
                  "",
                );
                const state = edge.locked ? "Locked" : "Active";
                return (
                  <s-table-row key={`${edge.targetGid}:${edge.type}`}>
                    <s-table-cell>
                      <ProductCell
                        href={`/app/review?id=${encodeURIComponent(edge.targetGid)}`}
                        title={edge.targetTitle}
                        subtitle={edge.targetVendor}
                        imageUrl={edge.targetImageUrl}
                      />
                    </s-table-cell>
                    <s-table-cell>{humanType(edge.type)}</s-table-cell>
                    <s-table-cell>
                      {edge.origin === "manual" ? "Manual" : "Automatic"}
                    </s-table-cell>
                    <s-table-cell>
                      <s-stack direction="block" gap="small-200">
                        <s-text type="strong">{Math.round(edge.score)}</s-text>
                        {edge.evidence[0] ? (
                          <s-paragraph color="subdued">
                            {edge.evidence[0]}
                          </s-paragraph>
                        ) : null}
                      </s-stack>
                    </s-table-cell>
                    <s-table-cell>
                      <s-badge tone={edge.locked ? "warning" : "success"}>
                        {state}
                      </s-badge>
                    </s-table-cell>
                    <s-table-cell>
                      <OverflowMenu
                        id={menuId}
                        label={`Actions for ${edge.targetTitle}`}
                      >
                        {edge.locked ? (
                          <s-button
                            variant="tertiary"
                            type="button"
                            onClick={() => {
                              const form = document.getElementById(
                                `unlock-${menuId}`,
                              );
                              if (form instanceof HTMLFormElement)
                                form.requestSubmit();
                            }}
                          >
                            Keep and allow future changes
                          </s-button>
                        ) : (
                          <s-button
                            variant="tertiary"
                            type="button"
                            onClick={() => {
                              const form = document.getElementById(
                                `lock-${menuId}`,
                              );
                              if (form instanceof HTMLFormElement)
                                form.requestSubmit();
                            }}
                          >
                            Lock relationship
                          </s-button>
                        )}
                        <s-button
                          variant="tertiary"
                          type="button"
                          onClick={() =>
                            setRetype({
                              targetGid: edge.targetGid,
                              type: edge.type,
                              title: edge.targetTitle,
                            })
                          }
                        >
                          Change relationship type
                        </s-button>
                        <s-button
                          variant="tertiary"
                          tone="critical"
                          type="button"
                          onClick={() =>
                            setPending({
                              intent: "remove",
                              targetGid: edge.targetGid,
                              type: edge.type,
                              title: edge.targetTitle,
                            })
                          }
                        >
                          Remove
                        </s-button>
                        <s-button
                          variant="tertiary"
                          tone="critical"
                          type="button"
                          onClick={() =>
                            setPending({
                              intent: "exclude",
                              targetGid: edge.targetGid,
                              type: edge.type,
                              title: edge.targetTitle,
                            })
                          }
                        >
                          Never suggest again
                        </s-button>
                      </OverflowMenu>
                      <Form id={`lock-${menuId}`} method="post">
                        <input type="hidden" name="intent" value="lock" />
                        <input
                          type="hidden"
                          name="sourceGid"
                          value={detail.id}
                        />
                        <input
                          type="hidden"
                          name="targetGid"
                          value={edge.targetGid}
                        />
                        <input type="hidden" name="type" value={edge.type} />
                      </Form>
                      <Form id={`unlock-${menuId}`} method="post">
                        <input type="hidden" name="intent" value="unlock" />
                        <input
                          type="hidden"
                          name="sourceGid"
                          value={detail.id}
                        />
                        <input
                          type="hidden"
                          name="targetGid"
                          value={edge.targetGid}
                        />
                        <input type="hidden" name="type" value={edge.type} />
                      </Form>
                    </s-table-cell>
                  </s-table-row>
                );
              })}
            </s-table-body>
          </s-table>
          <s-box padding="base">
            <s-button type="button" onClick={() => void openPicker()}>
              Add product
            </s-button>
          </s-box>
        </s-section>
      )}

      {rejected.length ? (
        <s-section padding="none" accessibilityLabel="Skipped and excluded">
          <s-table variant="auto">
            <s-table-header-row>
              <s-table-header listSlot="primary">Product</s-table-header>
              <s-table-header listSlot="labeled">Relationship</s-table-header>
              <s-table-header listSlot="labeled">Reason</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {rejected.slice(0, 20).map((edge) => (
                <s-table-row key={`${edge.targetGid}:${edge.type}`}>
                  <s-table-cell>{edge.targetTitle}</s-table-cell>
                  <s-table-cell>{humanType(edge.type)}</s-table-cell>
                  <s-table-cell>
                    <s-paragraph color="subdued">
                      {edge.conflicts[0] ?? "Excluded"}
                    </s-paragraph>
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        </s-section>
      ) : null}

      <s-box slot="aside">
        <s-section heading="Product">
          <s-stack direction="block" gap="small-200">
            <ProductCell
              title={detail.title}
              subtitle={[
                shopifyStatusLabel(detail.status),
                detail.snapshot.vendor,
                detail.snapshot.productType,
              ]
                .filter(Boolean)
                .join(" · ")}
              imageUrl={detail.imageUrl}
            />
            <s-paragraph color="subdued">
              {detail.locked
                ? "Automation locked"
                : "Automatic updates allowed"}
            </s-paragraph>
          </s-stack>
        </s-section>
        <s-section heading="Advanced">
          <s-paragraph color="subdued">
            Paste a product ID only if the picker cannot find the item.
          </s-paragraph>
          <Form method="post">
            <input type="hidden" name="intent" value="add" />
            <input type="hidden" name="sourceGid" value={detail.id} />
            <s-stack direction="block" gap="base">
              <s-text-field
                name="targetGid"
                label="Product ID"
                value={advancedGid}
                onInput={(event) => setAdvancedGid(event.currentTarget.value)}
              />
              <s-select name="type" label="How they relate">
                {RELATE_AS.map((option) => (
                  <s-option key={option.value} value={option.value}>
                    {option.label}
                  </s-option>
                ))}
              </s-select>
              <s-button
                type="submit"
                {...(!advancedGid ? { disabled: true } : {})}
              >
                Add by ID
              </s-button>
            </s-stack>
          </Form>
        </s-section>
      </s-box>

      <s-modal
        id="add-type-modal"
        heading="How they relate"
        {...(picked ? {} : { hidden: true })}
      >
        <s-paragraph>
          {picked
            ? `Add ${picked.title} as a related product.`
            : "Select a product first."}
        </s-paragraph>
        <Form method="post" onSubmit={() => setPicked(null)}>
          <input type="hidden" name="intent" value="add" />
          <input type="hidden" name="sourceGid" value={detail.id} />
          <input type="hidden" name="targetGid" value={picked?.id ?? ""} />
          <s-select name="type" label="Relationship">
            {RELATE_AS.map((option) => (
              <s-option key={option.value} value={option.value}>
                {option.label}
              </s-option>
            ))}
          </s-select>
          <s-button
            slot="secondary-actions"
            type="button"
            onClick={() => setPicked(null)}
          >
            Cancel
          </s-button>
          <s-button slot="primary-action" type="submit" variant="primary">
            Add and keep
          </s-button>
        </Form>
      </s-modal>

      <s-modal
        id="confirm-edge-modal"
        heading={
          pending?.intent === "exclude"
            ? "Never suggest again"
            : "Remove related product"
        }
      >
        <s-paragraph>
          {pending?.intent === "exclude"
            ? `${pending.title} will not be suggested for this product again.`
            : `${pending?.title ?? "This product"} will be removed from related products.`}
        </s-paragraph>
        <s-button
          slot="secondary-actions"
          type="button"
          onClick={() => setPending(null)}
        >
          Cancel
        </s-button>
        <s-button
          slot="primary-action"
          variant="primary"
          tone="critical"
          type="button"
          onClick={() => {
            const form = document.getElementById("confirm-edge-form");
            if (form instanceof HTMLFormElement) form.requestSubmit();
            setPending(null);
          }}
        >
          {pending?.intent === "exclude" ? "Never suggest" : "Remove"}
        </s-button>
      </s-modal>

      <s-modal id="retype-modal" heading="Change relationship type">
        <s-paragraph>{retype ? `Update ${retype.title}.` : ""}</s-paragraph>
        <Form method="post" onSubmit={() => setRetype(null)}>
          <input type="hidden" name="intent" value="retype" />
          <input type="hidden" name="sourceGid" value={detail.id} />
          <input
            type="hidden"
            name="targetGid"
            value={retype?.targetGid ?? ""}
          />
          <input type="hidden" name="type" value={retype?.type ?? ""} />
          <s-select name="nextType" label="Relationship" value={retype?.type}>
            {RELATE_AS.map((option) => (
              <s-option key={option.value} value={option.value}>
                {option.label}
              </s-option>
            ))}
          </s-select>
          <s-button
            slot="secondary-actions"
            type="button"
            onClick={() => setRetype(null)}
          >
            Cancel
          </s-button>
          <s-button slot="primary-action" type="submit" variant="primary">
            Save
          </s-button>
        </Form>
      </s-modal>

      <Form id="rebuild-one-form" method="post">
        <input type="hidden" name="intent" value="rebuild_one" />
        <input type="hidden" name="sourceGid" value={detail.id} />
      </Form>
      <Form id="lock-product-form" method="post">
        <input
          type="hidden"
          name="intent"
          value={detail.locked ? "unlock_product" : "lock_product"}
        />
        <input type="hidden" name="sourceGid" value={detail.id} />
      </Form>
      <Form id="confirm-edge-form" method="post">
        <input
          type="hidden"
          name="intent"
          value={pending?.intent ?? "remove"}
        />
        <input type="hidden" name="sourceGid" value={detail.id} />
        <input
          type="hidden"
          name="targetGid"
          value={pending?.targetGid ?? ""}
        />
        <input type="hidden" name="type" value={pending?.type ?? ""} />
      </Form>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
