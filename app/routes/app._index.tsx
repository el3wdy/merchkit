import { useEffect, type ReactNode } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import {
  Form,
  useActionData,
  useLoaderData,
  useRevalidator,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { durableAdmin } from "../control/shop-admin";
import {
  startRebuild,
  latestJobRun,
  stopJob,
  resumeJob,
  pauseJob,
  isResumableJobStatus,
  isStoppableJobStatus,
} from "../platform/jobs";
import { getFeature } from "../platform/features";
import { loadShopSnapshot } from "../platform/shop-snapshot";
import { catalogMetrics } from "../features/related-products/local-review.server";
import { syncCatalogOnly } from "../features/related-products/sync";
import {
  setupJobStep,
  type SampleProduct,
} from "../features/related-products/setup";
import { loadSetupProgress } from "../features/related-products/setup.server";
import { ensureMetafieldDefinitions } from "../platform/metafields";
import { recordManagedMetafields } from "../platform/metafield-lifecycle";
import { relatedMetafieldDefinitions } from "../features/related-products/definitions";
import { getShopSettings, saveShopSettings } from "../platform/shop-settings";
import { ensureShopAccount } from "../control/accounts";
import { actionError } from "../control/service";
import {
  formatCount,
  formatWhen,
  jobLabel,
  JobProgress,
  jobDisplayPercent,
  jobTone,
  productAdminHref,
  submitForm,
  useActionToast,
  useFormBusy,
} from "./merchkit-ui";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const [shop, metrics, rebuildJob, catalogJob, progress] = await Promise.all([
    loadShopSnapshot(admin, session.shop),
    catalogMetrics(session.shop),
    latestJobRun(session.shop, "related-products"),
    latestJobRun(session.shop, "catalog-sync"),
    loadSetupProgress(session.shop),
  ]);

  await ensureShopAccount(session.shop, {
    name: shop.name,
    email: shop.email,
    country: shop.country,
    currency: shop.currencyCode,
    shopifyStoreGid: shop.storeGid,
    storeUrl: shop.storeUrl,
  });

  return {
    shop,
    metrics,
    progress,
    rebuildJob: serializeJob(rebuildJob),
    catalogJob: serializeJob(catalogJob),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

  try {
    if (intent === "metafields") {
      await ensureMetafieldDefinitions(admin, relatedMetafieldDefinitions);
      await recordManagedMetafields(session.shop);
      return { ok: true, message: "Theme metafields are ready" };
    }

    if (intent === "sync") {
      await startRebuild(session.shop, "catalog-sync", (jobId, signal) =>
        syncCatalogOnly(durableAdmin(session.shop), session.shop, jobId, signal),
        "Copying the Shopify catalog into Merchkit…",
      );
      return { ok: true, message: "Catalog sync started" };
    }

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
      const featureId = await resolveJobFeature(session.shop, form, "pause");
      await pauseJob(session.shop, featureId);
      return { ok: true, message: "Paused. Resume continues from saved progress." };
    }

    if (intent === "stop") {
      const featureId = await resolveJobFeature(session.shop, form, "stop");
      await stopJob(session.shop, featureId);
      return { ok: true, message: "Stopped. Progress was cleared." };
    }

    if (intent === "resume") {
      const featureId = await resolveJobFeature(session.shop, form, "resume");
      if (featureId === "catalog-sync") {
        const catalogJob = await latestJobRun(session.shop, "catalog-sync");
        const retrying = catalogJob?.status === "error";
        const resumed = await resumeJob(session.shop, "catalog-sync", (jobId, signal) =>
          syncCatalogOnly(durableAdmin(session.shop), session.shop, jobId, signal),
        );
        if (!resumed) return { ok: false, message: "Nothing to resume" };
        return {
          ok: true,
          message: retrying
            ? "Retrying catalog sync from where it stopped"
            : "Resumed catalog sync",
        };
      }
      const feature = getFeature("related-products");
      if (!feature?.onRebuild) {
        return { ok: false, message: "Resume is not available" };
      }
      const rebuildJob = await latestJobRun(session.shop, feature.id);
      const retrying = rebuildJob?.status === "error";
      const resumed = await resumeJob(session.shop, feature.id, (jobId, signal) =>
        feature.onRebuild!(durableAdmin(session.shop), session.shop, jobId, signal),
      );
      if (!resumed) return { ok: false, message: "Nothing to resume" };
      return {
        ok: true,
        message: retrying
          ? "Retrying relationship generation from where it stopped"
          : "Resumed",
      };
    }

    if (intent === "confirm_storefront") {
      const settings = await getShopSettings(session.shop);
      settings.setup = { ...settings.setup, storefrontConfirmed: true };
      await saveShopSettings(session.shop, settings);
      return { ok: true, message: "Setup complete" };
    }

    if (intent === "confirm_rules") {
      const settings = await getShopSettings(session.shop);
      settings.setup = { ...settings.setup, rulesConfigured: true };
      await saveShopSettings(session.shop, settings);
      return { ok: true, message: "Using recommended settings" };
    }

    return { ok: false, message: "Unknown action" };
  } catch (error) {
    return actionError(error);
  }
};

type JobFeatureId = "catalog-sync" | "related-products";

function featureFromForm(form: FormData): JobFeatureId | null {
  const value = String(form.get("featureId") ?? "");
  if (value === "catalog-sync" || value === "related-products") return value;
  return null;
}

async function resolveJobFeature(
  shop: string,
  form: FormData,
  kind: "pause" | "stop" | "resume",
): Promise<JobFeatureId> {
  const explicit = featureFromForm(form);
  if (explicit) return explicit;

  const [catalog, rebuild] = await Promise.all([
    latestJobRun(shop, "catalog-sync"),
    latestJobRun(shop, "related-products"),
  ]);

  switch (kind) {
    case "pause":
      if (rebuild?.status === "running") return "related-products";
      if (catalog?.status === "running") return "catalog-sync";
      return "related-products";
    case "stop":
      if (rebuild && (rebuild.status === "running" || rebuild.status === "paused")) {
        return "related-products";
      }
      if (catalog && isStoppableJobStatus(catalog.status)) return "catalog-sync";
      if (rebuild && isStoppableJobStatus(rebuild.status)) return "related-products";
      return "related-products";
    case "resume":
      if (catalog && isResumableJobStatus(catalog.status)) return "catalog-sync";
      if (rebuild && isResumableJobStatus(rebuild.status)) return "related-products";
      return "related-products";
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

const MERCHANT_STEPS = [
  {
    id: "catalog" as const,
    title: "Sync Shopify catalog",
    blurb: "Copy products and collections from Shopify into Merchkit.",
  },
  {
    id: "rules" as const,
    title: "Configure relationship rules",
    blurb:
      "Set limits, exclusions, and matching signals. Recommended defaults work for most catalogs.",
  },
  {
    id: "relationships" as const,
    title: "Generate relationships",
    blurb: "Score the local catalog and write related products onto each item.",
  },
  {
    id: "storefront" as const,
    title: "Publish storefront data",
    blurb: "Confirm theme metafields and check a live product page.",
  },
];

export default function Index() {
  const { shop, metrics, progress, rebuildJob, catalogJob } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const revalidator = useRevalidator();
  const busy = useFormBusy();
  useActionToast(actionData);

  const catalogRunning = catalogJob?.status === "running";
  const rebuildRunning = rebuildJob?.status === "running";
  const catalogPaused = catalogJob?.status === "paused";
  const rebuildPaused = rebuildJob?.status === "paused";
  const running = catalogRunning || rebuildRunning;
  const paused = catalogPaused || rebuildPaused;
  const active =
    rebuildRunning || rebuildPaused
      ? {
          step: setupJobStep("related-products", rebuildJob?.message),
          job: rebuildJob,
        }
      : catalogRunning || catalogPaused
        ? {
            step: setupJobStep("catalog-sync", catalogJob?.message),
            job: catalogJob,
          }
        : null;

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => revalidator.revalidate(), 2000);
    return () => window.clearInterval(timer);
  }, [running, revalidator]);

  const done = {
    catalog: progress.catalogReady,
    rules: progress.rulesConfigured,
    relationships: progress.relationshipsReady,
    storefront: progress.storefrontConfirmed && progress.metafieldsReady,
  };
  const currentId =
    (active?.step === "catalog" || active?.step === "relationships"
      ? active.step
      : MERCHANT_STEPS.find((step) => !done[step.id])?.id) ?? "storefront";
  const completedCount = MERCHANT_STEPS.filter((step) => done[step.id]).length;
  const catalogFailed = catalogJob?.status === "error";
  const rebuildFailed = rebuildJob?.status === "error";
  const blocked = catalogFailed || rebuildFailed;
  const controlFeatureId: JobFeatureId =
    rebuildRunning || rebuildPaused
      ? "related-products"
      : catalogRunning || catalogPaused
        ? "catalog-sync"
        : catalogFailed
          ? "catalog-sync"
          : "related-products";

  const primary =
    blocked
      ? {
          label: "Retry",
          onClick: () =>
            submitForm("resume-form", { featureId: controlFeatureId }),
        }
      : metrics.relationships === 0
        ? {
            label: "Generate relationships",
            onClick: () => submitForm("rebuild-form"),
          }
        : { label: "Review products", href: "/app/review" };

  return (
    <s-page heading="Home">
      {primary.href ? (
        <s-button slot="primary-action" variant="primary" href={primary.href}>
          {primary.label}
        </s-button>
      ) : (
        <s-button
          slot="primary-action"
          variant="primary"
          type="button"
          onClick={primary.onClick}
          {...(busy(blocked ? "resume" : "rebuild") ? { loading: true } : {})}
        >
          {primary.label}
        </s-button>
      )}

      {blocked ? (
        <s-banner heading="A job needs attention" tone="critical">
          <s-stack direction="block" gap="base">
            <s-paragraph>
              {catalogJob?.status === "error"
                ? (catalogJob.message ?? "Catalog sync failed.")
                : (rebuildJob?.message ?? "Relationship generation failed.")}
            </s-paragraph>
            <JobRunButtons
              featureId={controlFeatureId}
              running={false}
              failed
              busy={busy}
            />
          </s-stack>
        </s-banner>
      ) : running || paused ? (
        <s-banner
          heading={paused ? "Paused" : "Working"}
          tone={paused ? "warning" : "info"}
        >
          <s-stack direction="block" gap="base">
            <JobProgress
              message={active?.job?.message}
              percent={active?.job?.percent}
              paused={paused}
            />
            <JobRunButtons
              featureId={controlFeatureId}
              running={running}
              failed={false}
              busy={busy}
            />
          </s-stack>
        </s-banner>
      ) : null}

      {!progress.complete ? (
        <s-section>
          <s-grid gap="base">
            <s-grid gap="small-200">
              <s-heading>Setup guide</s-heading>
              <s-paragraph>
                Finish these steps to keep product relationships accurate on
                your storefront.
              </s-paragraph>
              <s-paragraph color="subdued">
                {completedCount} of {MERCHANT_STEPS.length} steps completed
              </s-paragraph>
            </s-grid>
            <s-box border="base" borderRadius="base" background="base">
              {MERCHANT_STEPS.map((step, index) => {
                const isDone = done[step.id];
                const isCurrent = step.id === currentId;
                return (
                  <s-box key={step.id}>
                    {index > 0 ? <s-divider /> : null}
                    <s-box padding="small">
                      <s-stack direction="block" gap="small-200">
                        <s-stack
                          direction="inline"
                          gap="small-200"
                          alignItems="center"
                        >
                          {isDone ? (
                            <s-icon type="check-circle" tone="success" />
                          ) : (
                            <s-badge>{index + 1}</s-badge>
                          )}
                          <s-heading>{step.title}</s-heading>
                          {isCurrent ? (
                            <s-badge tone="info">Current</s-badge>
                          ) : null}
                        </s-stack>
                        {isCurrent ? (
                          <s-box
                            padding="base"
                            background="subdued"
                            borderRadius="base"
                          >
                            <s-stack direction="block" gap="base">
                              <s-paragraph>{step.blurb}</s-paragraph>
                              <StepActions
                                stepId={step.id}
                                shop={shop}
                                sample={progress.sampleProduct}
                                busy={busy}
                                running={running && active?.step === step.id}
                                paused={paused && active?.step === step.id}
                                failed={
                                  (step.id === "catalog" && catalogFailed) ||
                                  (step.id === "relationships" && rebuildFailed)
                                }
                                metafieldsReady={progress.metafieldsReady}
                              />
                            </s-stack>
                          </s-box>
                        ) : null}
                      </s-stack>
                    </s-box>
                  </s-box>
                );
              })}
            </s-box>
          </s-grid>
        </s-section>
      ) : null}

      <s-section>
        <s-grid gap="base">
          <s-grid gap="small-200">
            <s-heading>Store performance</s-heading>
            <s-paragraph color="subdued">
              Catalog and relationships Merchkit is maintaining for {shop.name}.
            </s-paragraph>
          </s-grid>
          <s-grid
            gridTemplateColumns="@container (inline-size <= 560px) 1fr, 1fr auto 1fr auto 1fr auto 1fr"
            gap="small"
          >
            <DashboardMetric
              href="/app/review"
              label="Shopify products"
              value={formatCount(shop.productCount)}
              detail="In your catalog"
            />
            <s-divider direction="block" />
            <DashboardMetric
              href="/app/review?related=with"
              label="Products with matches"
              value={formatCount(metrics.productsWithRelationships)}
              detail="Ready to review"
            />
            <s-divider direction="block" />
            <DashboardMetric
              href="/app/review?related=with"
              label="Published relationships"
              value={formatCount(metrics.relationships)}
              detail="Available to the storefront"
            />
            <s-divider direction="block" />
            <DashboardMetric
              href="/app/activity?tab=webhooks"
              label="Catalog health"
              value={
                metrics.webhookHealth === "ok" ? "Healthy" : "Needs attention"
              }
              detail="Product updates from Shopify"
              tone={metrics.webhookHealth === "ok" ? "success" : "warning"}
            />
          </s-grid>
        </s-grid>
      </s-section>

      <s-section heading="Keep Merchkit current">
        <s-grid
          gridTemplateColumns="@container (inline-size <= 620px) 1fr, 1fr 1fr"
          gap="base"
        >
          <AutomationAction
            title="Catalog sync"
            description="Import recent product and collection changes from Shopify."
            status={jobLabel(catalogJob?.status)}
            tone={jobTone(catalogJob?.status)}
            detail={formatWhen(catalogJob?.finishedAt ?? catalogJob?.startedAt)}
            action={<s-button href="/app/sync">Open catalog</s-button>}
          />
          <AutomationAction
            title="Generate relationships"
            description="Refresh the related products published to your storefront."
            status={jobLabel(rebuildJob?.status)}
            tone={jobTone(rebuildJob?.status)}
            detail={formatWhen(rebuildJob?.finishedAt ?? rebuildJob?.startedAt)}
            action={
              <s-button
                type="button"
                onClick={() => submitForm("rebuild-form")}
                {...(busy("rebuild") ? { loading: true } : {})}
              >
                Generate now
              </s-button>
            }
          />
        </s-grid>
      </s-section>
      <HiddenJobForms />
    </s-page>
  );
}

function AutomationAction({
  title,
  description,
  status,
  tone,
  detail,
  action,
}: {
  title: string;
  description: string;
  status: string;
  tone: "success" | "critical" | "info" | "warning";
  detail: string;
  action: ReactNode;
}) {
  return (
    <s-box padding="base" border="base" borderRadius="base" background="base">
      <s-grid gap="base">
        <s-grid gap="small-200">
          <s-stack direction="inline" gap="small-200" alignItems="center">
            <s-heading>{title}</s-heading>
            <s-badge tone={tone}>{status}</s-badge>
          </s-stack>
          <s-paragraph color="subdued">{description}</s-paragraph>
          <s-paragraph color="subdued">Last run {detail}</s-paragraph>
        </s-grid>
        {action}
      </s-grid>
    </s-box>
  );
}

function DashboardMetric({
  href,
  label,
  value,
  detail,
  tone,
}: {
  href: string;
  label: string;
  value: string;
  detail: string;
  tone?: "success" | "warning";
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
        <s-stack direction="inline" gap="small-200" alignItems="center">
          {tone ? (
            <s-badge tone={tone}>{value}</s-badge>
          ) : (
            <s-text type="strong">{value}</s-text>
          )}
        </s-stack>
        <s-paragraph color="subdued">{detail}</s-paragraph>
      </s-grid>
    </s-clickable>
  );
}

function HiddenJobForms() {
  return (
    <>
      <Form id="metafields-form" method="post">
        <input type="hidden" name="intent" value="metafields" />
      </Form>
      <Form id="sync-form" method="post">
        <input type="hidden" name="intent" value="sync" />
      </Form>
      <Form id="rebuild-form" method="post">
        <input type="hidden" name="intent" value="rebuild" />
      </Form>
      <Form id="stop-form" method="post">
        <input type="hidden" name="intent" value="stop" />
        <input type="hidden" name="featureId" value="" />
      </Form>
      <Form id="pause-form" method="post">
        <input type="hidden" name="intent" value="pause" />
        <input type="hidden" name="featureId" value="" />
      </Form>
      <Form id="resume-form" method="post">
        <input type="hidden" name="intent" value="resume" />
        <input type="hidden" name="featureId" value="" />
      </Form>
      <Form id="confirm-form" method="post">
        <input type="hidden" name="intent" value="confirm_storefront" />
      </Form>
      <Form id="confirm-rules-form" method="post">
        <input type="hidden" name="intent" value="confirm_rules" />
      </Form>
    </>
  );
}

function JobRunButtons({
  featureId,
  running,
  failed,
  busy,
}: {
  featureId: JobFeatureId;
  running: boolean;
  failed: boolean;
  busy: (intent?: string) => boolean;
}) {
  const fields = { featureId };
  return (
    <s-stack direction="inline" gap="small-200">
      {running ? (
        <s-button
          type="button"
          onClick={() => submitForm("pause-form", fields)}
          {...(busy("pause") ? { loading: true } : {})}
        >
          Pause
        </s-button>
      ) : (
        <s-button
          variant="primary"
          type="button"
          onClick={() => submitForm("resume-form", fields)}
          {...(busy("resume") ? { loading: true } : {})}
        >
          {failed ? "Retry" : "Resume"}
        </s-button>
      )}
      <s-button
        type="button"
        tone="critical"
        onClick={() => submitForm("stop-form", fields)}
        {...(busy("stop") ? { loading: true } : {})}
      >
        Stop
      </s-button>
    </s-stack>
  );
}

function StepActions({
  stepId,
  shop,
  sample,
  busy,
  running,
  paused,
  failed,
  metafieldsReady,
}: {
  stepId: (typeof MERCHANT_STEPS)[number]["id"];
  shop: { storeUrl: string | null };
  sample: SampleProduct | null;
  busy: (intent?: string) => boolean;
  running: boolean;
  paused: boolean;
  failed: boolean;
  metafieldsReady: boolean;
}) {
  if (stepId === "catalog") {
    if (running || paused || failed) {
      return (
        <JobRunButtons
          featureId="catalog-sync"
          running={running}
          failed={failed}
          busy={busy}
        />
      );
    }
    return (
      <s-button
        variant="primary"
        type="button"
        onClick={() => submitForm("sync-form")}
        {...(busy("sync") ? { loading: true } : {})}
      >
        Sync catalog
      </s-button>
    );
  }

  if (stepId === "rules") {
    return (
      <s-stack direction="inline" gap="small-200">
        <s-button
          variant="primary"
          type="button"
          onClick={() => submitForm("confirm-rules-form")}
          {...(busy("confirm_rules") ? { loading: true } : {})}
        >
          Use recommended settings
        </s-button>
        <s-button href="/app/related-products">Open settings</s-button>
      </s-stack>
    );
  }

  if (stepId === "relationships") {
    if (running || paused || failed) {
      return (
        <JobRunButtons
          featureId="related-products"
          running={running}
          failed={failed}
          busy={busy}
        />
      );
    }
    return (
      <s-button
        variant="primary"
        type="button"
        onClick={() => submitForm("rebuild-form")}
        {...(busy("rebuild") ? { loading: true } : {})}
      >
        Generate relationships
      </s-button>
    );
  }

  if (!metafieldsReady) {
    return (
      <s-button
        variant="primary"
        type="button"
        onClick={() => submitForm("metafields-form")}
        {...(busy("metafields") ? { loading: true } : {})}
      >
        Create metafields
      </s-button>
    );
  }

  const liveOnStorefront = Boolean(
    sample?.published && sample.status === "ACTIVE",
  );
  const storefrontHref =
    shop.storeUrl && sample && liveOnStorefront
      ? `${shop.storeUrl}/products/${sample.handle}`
      : null;

  return (
    <s-stack direction="block" gap="base">
      {sample ? (
        <s-paragraph>
          Check <s-text type="strong">{sample.title}</s-text> on your
          storefront.
        </s-paragraph>
      ) : (
        <s-paragraph>
          Open any live product on the storefront to verify.
        </s-paragraph>
      )}
      <s-stack direction="inline" gap="small-200">
        {sample ? (
          <s-button href={productAdminHref(sample.id)}>
            Open in Shopify
          </s-button>
        ) : null}
        {storefrontHref ? (
          <s-button href={storefrontHref} target="_blank">
            View on storefront
          </s-button>
        ) : null}
        <s-button
          variant="primary"
          type="button"
          onClick={() => submitForm("confirm-form")}
          {...(busy("confirm_storefront") ? { loading: true } : {})}
        >
          Finish setup
        </s-button>
      </s-stack>
    </s-stack>
  );
}

function serializeJob(job: Awaited<ReturnType<typeof latestJobRun>>) {
  if (!job) return null;
  return {
    status: job.status,
    message: job.message,
    percent: jobDisplayPercent(job.status, job.cursor),
    startedAt: job.startedAt.toISOString(),
    finishedAt: job.finishedAt?.toISOString() ?? null,
  };
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
