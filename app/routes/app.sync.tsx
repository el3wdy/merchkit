import { useEffect } from "react";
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
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { durableAdmin } from "../control/shop-admin";
import {
  latestJobRun,
  listJobRuns,
  startRebuild,
  stopJob,
  pauseJob,
  resumeJob,
} from "../platform/jobs";
import { catalogMetrics } from "../features/related-products/local-review.server";
import {
  syncCatalogOnly,
  syncChangedCatalog,
} from "../features/related-products/sync";
import { actionError } from "../control/service";
import {
  EmptyState,
  formatCount,
  formatDuration,
  formatWhen,
  JobProgress,
  jobDisplayPercent,
  jobLabel,
  jobTone,
  showOverlay,
  submitForm,
  useActionToast,
  useFormBusy,
} from "./merchkit-ui";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const now = new Date().toISOString();
  const [metrics, catalogJob, history] = await Promise.all([
    catalogMetrics(session.shop),
    latestJobRun(session.shop, "catalog-sync"),
    listJobRuns(session.shop, 0, 25, "catalog-sync"),
  ]);
  return {
    metrics,
    now,
    catalogJob: catalogJob
      ? {
          status: catalogJob.status,
          message: catalogJob.message,
          percent: jobDisplayPercent(catalogJob.status, catalogJob.cursor),
          startedAt: catalogJob.startedAt.toISOString(),
          finishedAt: catalogJob.finishedAt?.toISOString() ?? null,
          log: catalogJob.log || "",
        }
      : null,
    history: history.items.map((job) => ({
      id: job.id,
      status: job.status,
      message: job.message,
      startedAt: job.startedAt.toISOString(),
      finishedAt: job.finishedAt?.toISOString() ?? null,
      mode: job.message?.toLowerCase().includes("changed")
        ? "Recent changes"
        : "Full sync",
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  try {
    if (intent === "pause") {
      await pauseJob(session.shop, "catalog-sync");
      return { ok: true, message: "Paused. Resume continues from saved progress." };
    }
    if (intent === "stop") {
      await stopJob(session.shop, "catalog-sync");
      return { ok: true, message: "Stopped. Progress was cleared." };
    }
    if (intent === "resume") {
      const resumed = await resumeJob(session.shop, "catalog-sync", (jobId, signal) =>
        syncCatalogOnly(durableAdmin(session.shop), session.shop, jobId, signal),
      );
      if (!resumed) return { ok: false, message: "Nothing to resume" };
      return { ok: true, message: "Resumed catalog sync from where it stopped" };
    }
    if (intent === "full" || intent === "reconcile") {
      await startRebuild(session.shop, "catalog-sync", (jobId, signal) =>
        syncCatalogOnly(durableAdmin(session.shop), session.shop, jobId, signal),
        "Copying the full Shopify catalog into Merchkit…",
      );
      return { ok: true, message: "Catalog sync started" };
    }
    if (intent === "changed") {
      await startRebuild(session.shop, "catalog-sync", (jobId, signal) =>
        syncChangedCatalog(durableAdmin(session.shop), session.shop, jobId, signal),
        "Syncing recently changed products from Shopify…",
      );
      return { ok: true, message: "Syncing recently changed products" };
    }
    return { ok: false, message: "Unknown action" };
  } catch (error) {
    return actionError(error);
  }
};

export default function CatalogSyncPage() {
  const { metrics, catalogJob, history, now } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const revalidator = useRevalidator();
  const shopify = useAppBridge();
  const busy = useFormBusy();
  const empty = metrics.products === 0;
  const running = catalogJob?.status === "running";
  const paused = catalogJob?.status === "paused";
  useActionToast(actionData);

  useEffect(() => {
    if (catalogJob?.status !== "running") return;
    const timer = window.setInterval(() => revalidator.revalidate(), 2000);
    return () => window.clearInterval(timer);
  }, [catalogJob?.status, revalidator]);

  return (
    <s-page heading="Catalog" inlineSize="large">
      <s-button
        slot="primary-action"
        variant="primary"
        type="button"
        onClick={() => submitForm("full-sync")}
        {...(busy("full") ? { loading: true } : {})}
      >
        Sync catalog
      </s-button>
      <s-button
        slot="secondary-actions"
        type="button"
        onClick={() => submitForm("changed-sync")}
        {...(busy("changed") || empty ? { disabled: true } : {})}
      >
        Sync recent changes
      </s-button>
      {running ? (
        <s-button
          slot="secondary-actions"
          type="button"
          onClick={() => submitForm("pause-sync")}
          {...(busy("pause") ? { loading: true } : {})}
        >
          Pause
        </s-button>
      ) : null}
      {paused || catalogJob?.status === "error" ? (
        <s-button
          slot="secondary-actions"
          type="button"
          onClick={() => submitForm("resume-sync")}
          {...(busy("resume") ? { loading: true } : {})}
        >
          {catalogJob?.status === "error" ? "Retry" : "Resume"}
        </s-button>
      ) : null}
      {running || paused || catalogJob?.status === "error" ? (
        <s-button
          slot="secondary-actions"
          tone="critical"
          type="button"
          onClick={() => submitForm("stop-sync")}
          {...(busy("stop") ? { loading: true } : {})}
        >
          Stop
        </s-button>
      ) : null}

      {running || paused ? (
        <s-banner
          heading={paused ? "Sync paused" : "Sync in progress"}
          tone={paused ? "warning" : "info"}
        >
          <s-stack direction="block" gap="base">
            <JobProgress
              message={catalogJob?.message ?? "Copying products from Shopify."}
              percent={catalogJob?.percent}
              paused={paused}
            />
            <s-stack direction="inline" gap="small-200">
              {running ? (
                <s-button
                  type="button"
                  onClick={() => submitForm("pause-sync")}
                  {...(busy("pause") ? { loading: true } : {})}
                >
                  Pause
                </s-button>
              ) : (
                <s-button
                  variant="primary"
                  type="button"
                  onClick={() => submitForm("resume-sync")}
                  {...(busy("resume") ? { loading: true } : {})}
                >
                  Resume
                </s-button>
              )}
              <s-button
                type="button"
                tone="critical"
                onClick={() => submitForm("stop-sync")}
                {...(busy("stop") ? { loading: true } : {})}
              >
                Stop
              </s-button>
            </s-stack>
          </s-stack>
        </s-banner>
      ) : catalogJob?.status === "error" ? (
        <s-banner heading="Sync failed" tone="critical">
          <s-stack direction="block" gap="base">
            <s-paragraph>{catalogJob.message ?? "Try again."}</s-paragraph>
            <s-stack direction="inline" gap="small-200">
              <s-button
                variant="primary"
                type="button"
                onClick={() => submitForm("resume-sync")}
                {...(busy("resume") ? { loading: true } : {})}
              >
                Retry
              </s-button>
              <s-button
                type="button"
                tone="critical"
                onClick={() => submitForm("stop-sync")}
                {...(busy("stop") ? { loading: true } : {})}
              >
                Stop
              </s-button>
            </s-stack>
          </s-stack>
        </s-banner>
      ) : empty ? (
        <s-banner heading="Catalog is empty" tone="warning">
          Sync products from Shopify into Merchkit before generating
          relationships.
        </s-banner>
      ) : null}

      <s-section>
        <s-grid gap="base">
          <s-grid gap="small-200">
            <s-heading>Catalog overview</s-heading>
            <s-paragraph color="subdued">
              Merchkit keeps a local copy of your Shopify catalog to generate
              accurate matches.
            </s-paragraph>
          </s-grid>
          <s-grid
            gridTemplateColumns="@container (inline-size <= 560px) 1fr, 1fr auto 1fr auto 1fr"
            gap="small"
          >
            <CatalogMetric
              href="/app/review"
              label="Products"
              value={formatCount(metrics.products)}
              detail="Available for matching"
            />
            <s-divider direction="block" />
            <CatalogMetric
              href="/app/review"
              label="Collections"
              value={formatCount(metrics.collections)}
              detail="Used as matching signals"
            />
            <s-divider direction="block" />
            <CatalogMetric
              href="/app/activity?tab=jobs"
              label="Last sync"
              value={formatWhen(metrics.lastReconcileAt)}
              detail="View sync activity"
            />
          </s-grid>
        </s-grid>
      </s-section>

      {history.length === 0 ? (
        <EmptyState
          heading="No sync history yet"
          primaryAction={
            <s-button
              variant="primary"
              type="button"
              onClick={() => submitForm("full-sync")}
            >
              Sync catalog
            </s-button>
          }
        >
          The first catalog sync will appear here.
        </EmptyState>
      ) : (
        <s-section padding="none" accessibilityLabel="Recent syncs">
          <s-table variant="auto">
            <s-table-header-row>
              <s-table-header listSlot="primary">Mode</s-table-header>
              <s-table-header listSlot="labeled">Status</s-table-header>
              <s-table-header listSlot="labeled">Started</s-table-header>
              <s-table-header listSlot="labeled">Duration</s-table-header>
              <s-table-header listSlot="labeled">Result</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {history.map((job) => (
                <s-table-row key={job.id}>
                  <s-table-cell>{job.mode}</s-table-cell>
                  <s-table-cell>
                    <s-badge tone={jobTone(job.status)}>
                      {jobLabel(job.status)}
                    </s-badge>
                  </s-table-cell>
                  <s-table-cell>{formatWhen(job.startedAt)}</s-table-cell>
                  <s-table-cell>
                    {formatDuration(job.startedAt, job.finishedAt, now)}
                  </s-table-cell>
                  <s-table-cell>
                    <s-paragraph color="subdued">
                      {job.message ?? "—"}
                    </s-paragraph>
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        </s-section>
      )}

      {catalogJob?.log ? (
        <s-section heading="Diagnostics">
          <s-button
            type="button"
            onClick={() => showOverlay("catalog-log-modal")}
          >
            View copy log
          </s-button>
          <s-modal id="catalog-log-modal" heading="Catalog copy log">
            <s-text-area
              label="Catalog copy log"
              value={catalogJob.log}
              rows={12}
            />
            <s-button
              slot="primary-action"
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(catalogJob.log);
                shopify.toast.show("Log copied");
              }}
            >
              Copy log
            </s-button>
          </s-modal>
        </s-section>
      ) : null}

      <Form id="full-sync" method="post">
        <input type="hidden" name="intent" value="full" />
      </Form>
      <Form id="changed-sync" method="post">
        <input type="hidden" name="intent" value="changed" />
      </Form>
      <Form id="stop-sync" method="post">
        <input type="hidden" name="intent" value="stop" />
      </Form>
      <Form id="pause-sync" method="post">
        <input type="hidden" name="intent" value="pause" />
      </Form>
      <Form id="resume-sync" method="post">
        <input type="hidden" name="intent" value="resume" />
      </Form>
    </s-page>
  );
}

function CatalogMetric({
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

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
