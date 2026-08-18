import { useEffect, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { useActionData, useLoaderData, useNavigation, useRevalidator } from "react-router";
import {
  Badge,
  Banner,
  BlockStack,
  Button,
  Card,
  Collapsible,
  DescriptionList,
  InlineStack,
  Layout,
  Link as PolarisLink,
  Page,
  Text,
} from "@shopify/polaris";

import prisma from "../db.server";
import { clientIp, requireStaff } from "../control/auth.server";
import { hasCapability, type Capability } from "../control/capabilities";
import { loadAccount } from "../control/accounts";
import { storeHref } from "../control/store-urls";
import { handleStoreAction, toActionData } from "../control/store-actions";
import { assertRateLimit } from "../control/rate-limit";
import {
  CodeBlock,
  ConfirmAction,
  ControlRouteError,
  DetailPageSkeleton,
  useFormatStamp,
  jobBadge,
  labelFor,
  useActionToast,
} from "../control/polaris";
import { formatJobProgressLabel } from "../platform/job-copy";

const JOB_INTENTS = ["retry_job", "pause_job", "stop_job", "resume_job"] as const;

type JobIntent = (typeof JOB_INTENTS)[number];

function isJobIntent(value: string): value is JobIntent {
  return (JOB_INTENTS as readonly string[]).includes(value);
}

/**
 * Controlling a job is the same privilege as starting the equivalent work by
 * hand, so it reuses the capability the store action requires.
 */
function capabilityFor(featureId: string): Capability {
  return featureId === "catalog-sync" ? "can_run_sync" : "can_run_rebuild";
}

function durationOf(startedAt: string, finishedAt: string | null, now: string): string {
  const end = finishedAt ?? now;
  const seconds = Math.max(
    0,
    Math.round((new Date(end).getTime() - new Date(startedAt).getTime()) / 1000),
  );
  let body = `${seconds}s`;
  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60);
    body = minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  }
  return finishedAt ? body : `${body} elapsed`;
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const staff = await requireStaff(request, "can_view_logs");
  const job = await prisma.jobRun.findUnique({ where: { id: params.id ?? "" } });
  if (!job) throw new Response("Job not found", { status: 404 });
  const account = await loadAccount(job.shop);

  return {
    job: {
      id: job.id,
      shop: job.shop,
      featureId: job.featureId,
      status: job.status,
      message: job.message,
      cursor: job.cursor,
      cursorGid: job.cursorGid,
      cancelRequested: job.cancelRequested,
      log: job.log,
      startedAt: job.startedAt.toISOString(),
      finishedAt: job.finishedAt?.toISOString() ?? null,
    },
    store: account
      ? { name: account.name, shop: account.shop, href: storeHref(account.id, "operations") }
      : { name: job.shop, shop: job.shop, href: "/control/stores" },
    canControl: hasCapability(staff.capabilities, capabilityFor(job.featureId)),
    now: new Date().toISOString(),
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const staff = await requireStaff(request);
  const job = await prisma.jobRun.findUnique({ where: { id: params.id ?? "" } });
  if (!job) throw new Response("Job not found", { status: 404 });

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (!isJobIntent(intent)) {
    return { ok: false, message: `Unknown action ${intent}` };
  }
  assertRateLimit(`${staff.id}:${intent}`);
  await requireStaff(request, capabilityFor(job.featureId));

  // The shared handler keys off these; the route never reimplements job logic.
  form.set("jobId", job.id);
  form.set("featureId", job.featureId);

  try {
    const result = await handleStoreAction(staff, job.shop, form, clientIp(request));
    return toActionData(result);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
};

export default function JobDetail() {
  const formatStamp = useFormatStamp();
  const { job, store, canControl, now } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const [logOpen, setLogOpen] = useState(false);
  const [confirm, setConfirm] = useState<JobIntent | null>(null);
  useActionToast(actionData);

  const pendingPath = navigation.location?.pathname;
  if (
    navigation.state === "loading" &&
    pendingPath?.startsWith("/control/jobs/") &&
    pendingPath !== `/control/jobs/${job.id}`
  ) {
    return <DetailPageSkeleton title="Job" />;
  }

  const failed = job.status === "error";
  const running = job.status === "running";
  const paused = job.status === "paused";
  const busy = navigation.state === "submitting";

  useEffect(() => {
    if (!running && !paused) return;
    const timer = window.setInterval(() => revalidator.revalidate(), 2000);
    return () => window.clearInterval(timer);
  }, [running, paused, revalidator]);

  const summary = [
    {
      term: "Store",
      description: <PolarisLink url={store.href}>{store.shop}</PolarisLink>,
    },
    { term: "Job type", description: labelFor(job.featureId) },
    { term: "Status", description: <Badge {...jobBadge(job.status)} /> },
    { term: "Started", description: formatStamp(job.startedAt) },
    {
      term: "Finished",
      description: job.finishedAt ? formatStamp(job.finishedAt) : "—",
    },
    { term: "Duration", description: durationOf(job.startedAt, job.finishedAt, now) },
    {
      term: "Progress",
      description: formatJobProgressLabel(job),
    },
    {
      term: "Stop requested",
      description: job.cancelRequested ? "Yes" : "No",
    },
    { term: "Job ID", description: job.id },
  ];

  const confirmCopy: Record<JobIntent, { label: string; description: string; destructive?: boolean }> = {
    retry_job: {
      label: "Retry job",
      description: `Retry this ${labelFor(job.featureId)} run for ${store.shop} from saved progress. Already published products are skipped.`,
    },
    pause_job: {
      label: "Pause job",
      description: `Pause the running ${labelFor(job.featureId)} job for ${store.shop}. Progress is kept so the job can be resumed.`,
    },
    stop_job: {
      label: "Stop job",
      description: `Stop this ${labelFor(job.featureId)} job for ${store.shop} and clear saved progress. It cannot be resumed.`,
      destructive: true,
    },
    resume_job: {
      label: "Resume job",
      description: `Resume the paused ${labelFor(job.featureId)} job for ${store.shop} from where it stopped.`,
    },
  };

  return (
    <Page fullWidth
      backAction={{ content: "Jobs", url: "/control/jobs" }}
      title={`${labelFor(job.featureId)} · ${job.id.slice(-8)}`}
      subtitle={store.shop}
      titleMetadata={<Badge {...jobBadge(job.status)} />}
      primaryAction={
        running && canControl
          ? { content: "Pause job", onAction: () => setConfirm("pause_job") }
          : paused && canControl
            ? { content: "Resume job", onAction: () => setConfirm("resume_job") }
            : failed && canControl
              ? { content: "Retry job", onAction: () => setConfirm("retry_job") }
              : undefined
      }
      secondaryActions={[
        ...((running || paused || failed) && canControl
          ? [
              {
                content: "Stop job",
                destructive: true,
                onAction: () => setConfirm("stop_job"),
              },
            ]
          : []),
        {
          content: "Refresh",
          onAction: () => revalidator.revalidate(),
          loading: revalidator.state === "loading" || busy,
        },
      ]}
    >
      <Layout>
        <Layout.Section>
          <BlockStack gap="400">
            {running ? (
              <Banner title="This job is running" tone="info">
                <p>{job.message || "Starting…"}</p>
              </Banner>
            ) : null}

            {failed ? (
              <Banner
                title="This job failed"
                tone="critical"
                action={
                  canControl
                    ? { content: "View store operations", url: store.href }
                    : undefined
                }
              >
                <p>{job.message || "No error message was recorded."}</p>
              </Banner>
            ) : null}

            {paused ? (
              <Banner title="This job is paused" tone="warning">
                <p>
                  {job.message ||
                    "The job paused before finishing. Resuming continues from the recorded cursor."}
                </p>
              </Banner>
            ) : null}

            {!canControl ? (
              <Banner title="Read-only access" tone="info">
                <p>
                  You can review this job but not pause, stop, retry, or resume it. Ask an
                  administrator for the{" "}
                  {capabilityFor(job.featureId) === "can_run_sync"
                    ? "Run catalog sync"
                    : "Run relationship rebuild"}{" "}
                  permission.
                </p>
              </Banner>
            ) : null}

            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  Execution summary
                </Text>
                <DescriptionList gap="tight" items={summary} />
              </BlockStack>
            </Card>

            {!failed && !running && job.message ? (
              <Card>
                <BlockStack gap="200">
                  <Text as="h2" variant="headingMd">
                    Result
                  </Text>
                  <Text as="p" variant="bodyMd">
                    {job.message}
                  </Text>
                </BlockStack>
              </Card>
            ) : null}

            <Card>
              <BlockStack gap="300">
                <InlineStack align="space-between" blockAlign="center" gap="200">
                  <Text as="h2" variant="headingMd">
                    Log output
                  </Text>
                  <Button
                    onClick={() => setLogOpen((open) => !open)}
                    disclosure={logOpen ? "up" : "down"}
                    ariaExpanded={logOpen}
                    ariaControls="job-log"
                    disabled={!job.log}
                  >
                    {logOpen ? "Hide log" : "Show log"}
                  </Button>
                </InlineStack>
                {job.log ? (
                  <Collapsible id="job-log" open={logOpen}>
                    <CodeBlock maxHeight="24rem">{job.log}</CodeBlock>
                  </Collapsible>
                ) : (
                  <Text as="p" variant="bodyMd" tone="subdued">
                    {running
                      ? "Live status is in Progress above. Diagnostic lines appear when the worker claims the job, errors, or finishes."
                      : "This job did not record any log output."}
                  </Text>
                )}
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
      </Layout>
      {confirm ? (
        <ConfirmAction
          hideTrigger
          open
          onOpenChange={(next) => {
            if (!next) setConfirm(null);
          }}
          intent={confirm}
          label={confirmCopy[confirm].label}
          destructive={confirmCopy[confirm].destructive}
          variant={confirm === "retry_job" ? "primary" : undefined}
          description={confirmCopy[confirm].description}
        />
      ) : null}
    </Page>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
