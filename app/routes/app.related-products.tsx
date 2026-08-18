import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import {
  Form,
  useActionData,
  useLoaderData,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { durableAdmin } from "../control/shop-admin";
import { startRebuild, stopJob, pauseJob, resumeJob } from "../platform/jobs";
import { getFeature } from "../platform/features";
import {
  parseRelatedSettings,
  type RelatedProductsSettings,
} from "../features/related-products/settings";
import {
  relatedSettings,
  saveRelatedSettings,
  rebuildType,
} from "../features/related-products/sync";
import { actionError } from "../control/service";
import { getShopSettings, saveShopSettings } from "../platform/shop-settings";
import {
  deleteManagedDefinition,
  isManaged,
  listManagedMetafields,
  listRemoteDefinitions,
  recordManagedMetafields,
} from "../platform/metafield-lifecycle";
import { ensureMetafieldDefinitions } from "../platform/metafields";
import { relatedMetafieldDefinitions } from "../features/related-products/definitions";
import {
  hideOverlay,
  OverflowMenu,
  showOverlay,
  submitForm,
  useActionToast,
  useFormBusy,
} from "./merchkit-ui";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const [settings, managed, products, collections] = await Promise.all([
    relatedSettings(session.shop),
    listManagedMetafields(session.shop),
    listRemoteDefinitions(admin, "PRODUCT"),
    listRemoteDefinitions(admin, "COLLECTION"),
  ]);

  return {
    settings,
    definitions: [
      ...products.map((definition) => ({
        ...definition,
        ownerType: "PRODUCT" as const,
        managed: isManaged(definition.namespace, definition.key, managed),
      })),
      ...collections.map((definition) => ({
        ...definition,
        ownerType: "COLLECTION" as const,
        managed: isManaged(definition.namespace, definition.key, managed),
      })),
    ],
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "save");
  try {
    if (intent === "rebuild") {
      const feature = getFeature("related-products");
      if (!feature?.onRebuild) {
        return { ok: false, message: "Rebuild is not available" };
      }
      await startRebuild(session.shop, feature.id, (jobId, signal) =>
        feature.onRebuild!(durableAdmin(session.shop), session.shop, jobId, signal),
        "Generating relationships from the local catalog, then publishing metafields to Shopify…",
      );
      return { ok: true, message: "Relationship rebuild started" };
    }

    if (intent === "pause") {
      await pauseJob(session.shop, "related-products");
      return { ok: true, message: "Paused. Resume continues from saved progress." };
    }

    if (intent === "stop") {
      await stopJob(session.shop, "related-products");
      return { ok: true, message: "Stopped. Progress was cleared." };
    }

    if (intent === "resume") {
      const feature = getFeature("related-products");
      if (!feature?.onRebuild) {
        return { ok: false, message: "Resume is not available" };
      }
      const resumed = await resumeJob(session.shop, feature.id, (jobId, signal) =>
        feature.onRebuild!(durableAdmin(session.shop), session.shop, jobId, signal),
      );
      if (!resumed) return { ok: false, message: "Nothing to resume" };
      return { ok: true, message: "Resumed from where it stopped" };
    }

    if (intent === "rebuild_type") {
      const type = String(form.get("type") ?? "accessory");
      const message = await rebuildType(admin, session.shop, type);
      return { ok: true, message };
    }

    if (intent === "ensure") {
      await ensureMetafieldDefinitions(admin, relatedMetafieldDefinitions);
      await recordManagedMetafields(session.shop);
      return { ok: true, message: "Metafield definitions are installed" };
    }

    if (intent === "delete") {
      await deleteManagedDefinition(
        admin,
        session.shop,
        String(form.get("definitionId") ?? ""),
        String(form.get("namespace") ?? ""),
        String(form.get("key") ?? ""),
        String(form.get("ownerType") ?? "PRODUCT"),
        form.get("deleteValues") === "on",
      );
      return { ok: true, message: "Deleted Merchkit metafield" };
    }

    const next: RelatedProductsSettings = parseRelatedSettings({
      enabled: form.get("enabled") === "on",
      top_n: Number(form.get("top_n")),
      min_score: Number(form.get("min_score")),
      price_similarity_percent: Number(form.get("price_similarity_percent")),
      excluded_collection_handles: String(
        form.get("excluded_collection_handles") ?? "",
      ),
      important_tags: String(form.get("important_tags") ?? ""),
      advanced_rules: String(form.get("advanced_rules") ?? "{}"),
      weights: {
        same_primary_collection: Number(form.get("same_primary_collection")),
        additional_shared_collection: Number(
          form.get("additional_shared_collection"),
        ),
        same_product_type: Number(form.get("same_product_type")),
        same_vendor: Number(form.get("same_vendor")),
        matching_important_tag: Number(form.get("matching_important_tag")),
        similar_price: Number(form.get("similar_price")),
        out_of_stock: Number(form.get("out_of_stock")),
      },
    });

    await saveRelatedSettings(session.shop, next);
    const shopSettings = await getShopSettings(session.shop);
    shopSettings.setup = { ...shopSettings.setup, rulesConfigured: true };
    await saveShopSettings(session.shop, shopSettings);
    return { ok: true, message: "Settings saved" };
  } catch (error) {
    return actionError(error);
  }
};

export default function RelatedProductsSettingsPage() {
  const { settings, definitions } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const shopify = useAppBridge();
  const busy = useFormBusy();
  const [handles, setHandles] = useState(
    settings.excluded_collection_handles.join("\n"),
  );
  const [showWeights, setShowWeights] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<
    (typeof definitions)[number] | null
  >(null);
  const merchkit = definitions.filter((item) => item.managed);
  useActionToast(actionData);

  async function pickCollections() {
    const selected = await shopify.resourcePicker({
      type: "collection",
      multiple: true,
      action: "select",
    });
    if (!selected) return;
    const next = selected
      .map((collection) => collection.handle)
      .filter(Boolean)
      .join("\n");
    setHandles(next);
  }

  return (
    <s-page heading="Settings" inlineSize="base">
      {actionData && !actionData.ok ? (
        <s-banner heading="Couldn't save settings" tone="critical">
          {actionData.message}
        </s-banner>
      ) : null}

      <s-section>
        <s-box padding="base" background="subdued" borderRadius="base">
          <s-grid gridTemplateColumns="1fr auto" gap="base" alignItems="center">
            <s-grid gap="small-200">
              <s-heading>Related product automation</s-heading>
              <s-paragraph>
                Control how Merchkit generates and publishes related products
                for this store.
              </s-paragraph>
            </s-grid>
            <s-stack direction="inline" gap="small-200" alignItems="center">
              <s-badge tone={settings.enabled ? "success" : "warning"}>
                {settings.enabled ? "Enabled" : "Paused"}
              </s-badge>
              <s-button href="/app/review">View products</s-button>
            </s-stack>
          </s-grid>
        </s-box>
      </s-section>

      <Form method="post" data-save-bar data-discard-confirmation>
        <input type="hidden" name="intent" value="save" />
        <input
          type="hidden"
          name="min_score"
          value={String(settings.min_score)}
        />
        <input
          type="hidden"
          name="advanced_rules"
          value={JSON.stringify(settings.advanced_rules)}
        />

        <s-section heading="Relationship generation">
          <s-stack direction="block" gap="base">
            <s-checkbox
              name="enabled"
              label="Enable related products"
              details="When off, Merchkit keeps stored matches but does not publish new ones."
              value="on"
              {...(settings.enabled ? { checked: true } : {})}
            />
            <s-grid gridTemplateColumns="1fr 1fr" gap="base">
              <s-number-field
                name="top_n"
                label="Items per product"
                details="Maximum related products published on each item."
                value={String(settings.top_n)}
              />
              <s-number-field
                name="price_similarity_percent"
                label="Similar price range %"
                details="How close prices should be to count as similar."
                value={String(settings.price_similarity_percent)}
              />
            </s-grid>
          </s-stack>
        </s-section>

        <s-section heading="Matching rules">
          <s-stack direction="block" gap="base">
            <s-text-area
              name="important_tags"
              label="Important tags"
              details="Matching tags boost the score. One tag per line."
              value={settings.important_tags.join("\n")}
              rows={2}
            />
            <s-text-area
              name="excluded_collection_handles"
              label="Ignored collections"
              details="Products in these collections are not used as matches. One handle per line."
              value={handles}
              rows={3}
              onInput={(event) => setHandles(event.currentTarget.value)}
            />
            <s-button type="button" onClick={() => void pickCollections()}>
              Browse collections
            </s-button>
          </s-stack>
        </s-section>

        <s-section heading="Advanced scoring">
          <s-stack direction="block" gap="base">
            <s-button
              type="button"
              onClick={() => setShowWeights((value) => !value)}
            >
              {showWeights ? "Hide scoring weights" : "Show scoring weights"}
            </s-button>
            {showWeights ? (
              <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                <s-number-field
                  name="same_primary_collection"
                  label="Same collection"
                  value={String(settings.weights.same_primary_collection)}
                />
                <s-number-field
                  name="additional_shared_collection"
                  label="Extra shared collection"
                  value={String(settings.weights.additional_shared_collection)}
                />
                <s-number-field
                  name="same_product_type"
                  label="Same product type"
                  value={String(settings.weights.same_product_type)}
                />
                <s-number-field
                  name="same_vendor"
                  label="Same vendor"
                  value={String(settings.weights.same_vendor)}
                />
                <s-number-field
                  name="matching_important_tag"
                  label="Matching tag"
                  value={String(settings.weights.matching_important_tag)}
                />
                <s-number-field
                  name="similar_price"
                  label="Similar price"
                  value={String(settings.weights.similar_price)}
                />
                <s-number-field
                  name="out_of_stock"
                  label="Out of stock"
                  value={String(settings.weights.out_of_stock)}
                />
              </s-grid>
            ) : (
              <>
                <input
                  type="hidden"
                  name="same_primary_collection"
                  value={String(settings.weights.same_primary_collection)}
                />
                <input
                  type="hidden"
                  name="additional_shared_collection"
                  value={String(settings.weights.additional_shared_collection)}
                />
                <input
                  type="hidden"
                  name="same_product_type"
                  value={String(settings.weights.same_product_type)}
                />
                <input
                  type="hidden"
                  name="same_vendor"
                  value={String(settings.weights.same_vendor)}
                />
                <input
                  type="hidden"
                  name="matching_important_tag"
                  value={String(settings.weights.matching_important_tag)}
                />
                <input
                  type="hidden"
                  name="similar_price"
                  value={String(settings.weights.similar_price)}
                />
                <input
                  type="hidden"
                  name="out_of_stock"
                  value={String(settings.weights.out_of_stock)}
                />
              </>
            )}
          </s-stack>
        </s-section>
      </Form>

      <s-section heading="Storefront publishing">
        <s-paragraph color="subdued">
          Storefront related products read custom.related_products. Repair
          definitions if a theme field is missing.
        </s-paragraph>
        <s-stack direction="block" gap="base">
          <s-button
            type="button"
            onClick={() => submitForm("ensure-form")}
            {...(busy("ensure") ? { loading: true } : {})}
          >
            Repair definitions
          </s-button>
          {merchkit.length ? (
            <s-table variant="auto">
              <s-table-header-row>
                <s-table-header listSlot="primary">Definition</s-table-header>
                <s-table-header listSlot="labeled">Owner</s-table-header>
                <s-table-header listSlot="labeled">State</s-table-header>
                <s-table-header listSlot="kicker">Actions</s-table-header>
              </s-table-header-row>
              <s-table-body>
                {merchkit.map((definition) => {
                  const menuId = `def-${definition.id.replace(/[^a-zA-Z0-9]/g, "")}`;
                  return (
                    <s-table-row key={definition.id}>
                      <s-table-cell>
                        <s-stack direction="block" gap="small-200">
                          <s-text type="strong">{definition.name}</s-text>
                          <s-paragraph color="subdued">
                            {definition.namespace}.{definition.key}
                          </s-paragraph>
                        </s-stack>
                      </s-table-cell>
                      <s-table-cell>
                        {definition.ownerType === "PRODUCT"
                          ? "Product"
                          : "Collection"}
                      </s-table-cell>
                      <s-table-cell>
                        <s-badge tone="success">Managed</s-badge>
                      </s-table-cell>
                      <s-table-cell>
                        <OverflowMenu
                          id={menuId}
                          label={`Actions for ${definition.name}`}
                        >
                          <s-button
                            variant="tertiary"
                            tone="critical"
                            type="button"
                            onClick={() => {
                              setPendingDelete(definition);
                              showOverlay("delete-definition-modal");
                            }}
                          >
                            Remove definition
                          </s-button>
                        </OverflowMenu>
                      </s-table-cell>
                    </s-table-row>
                  );
                })}
              </s-table-body>
            </s-table>
          ) : (
            <s-paragraph color="subdued">
              No Merchkit definitions installed yet.
            </s-paragraph>
          )}
        </s-stack>
      </s-section>

      <s-modal id="delete-definition-modal" heading="Remove definition">
        <s-paragraph>
          {pendingDelete
            ? `Remove ${pendingDelete.namespace}.${pendingDelete.key}? Storefront related products may stop rendering until you repair definitions.`
            : "Remove this metafield definition?"}
        </s-paragraph>
        <s-button
          slot="secondary-actions"
          type="button"
          onClick={() => {
            setPendingDelete(null);
            hideOverlay("delete-definition-modal");
          }}
        >
          Cancel
        </s-button>
        <s-button
          slot="primary-action"
          variant="primary"
          tone="critical"
          type="button"
          onClick={() => {
            const form = document.getElementById("delete-definition-form");
            if (form instanceof HTMLFormElement) form.requestSubmit();
            hideOverlay("delete-definition-modal");
          }}
        >
          Remove definition
        </s-button>
      </s-modal>
      <Form id="ensure-form" method="post">
        <input type="hidden" name="intent" value="ensure" />
      </Form>
      <Form id="delete-definition-form" method="post">
        <input type="hidden" name="intent" value="delete" />
        <input
          type="hidden"
          name="definitionId"
          value={pendingDelete?.id ?? ""}
        />
        <input
          type="hidden"
          name="namespace"
          value={pendingDelete?.namespace ?? ""}
        />
        <input type="hidden" name="key" value={pendingDelete?.key ?? ""} />
        <input
          type="hidden"
          name="ownerType"
          value={pendingDelete?.ownerType ?? "PRODUCT"}
        />
      </Form>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
