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
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { listJobRuns } from "../platform/jobs";
import {
  clearQueuedWebhooks,
  listWebhookEvents,
} from "../platform/webhook-events";
import {
  EmptyState,
  featureLabel,
  formatDuration,
  formatWhen,
  humanTopic,
  jobLabel,
  jobTone,
  useActionToast,
  useFormBusy,
  useSamePageLoading,
} from "./merchkit-ui";

const PAGE_SIZE = 25;

function ActivityViews({
  tab,
  href,
  onNavigate,
}: {
  tab: string;
  href: (next: { tab?: string; offset?: number; status?: string }) => string;
  onNavigate: (to: string) => void;
}) {
  return (
    <s-button-group gap="none" accessibilityLabel="Activity view">
      <s-button
        slot="secondary-actions"
        type="button"
        variant={tab === "jobs" ? "primary" : "secondary"}
        onClick={() => onNavigate(href({ tab: "jobs", offset: 0 }))}
      >
        Jobs
      </s-button>
      <s-button
        slot="secondary-actions"
        type="button"
        variant={tab === "webhooks" ? "primary" : "secondary"}
        onClick={() => onNavigate(href({ tab: "webhooks", offset: 0 }))}
      >
        Webhooks
      </s-button>
    </s-button-group>
  );
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const tab = url.searchParams.get("tab") === "webhooks" ? "webhooks" : "jobs";
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const status = url.searchParams.get("status") ?? "";
  const now = new Date().toISOString();

  if (tab === "webhooks") {
    const events = await listWebhookEvents(
      session.shop,
      PAGE_SIZE,
      Number.isFinite(offset) ? offset : 0,
      status || undefined,
    );
    return {
      tab,
      offset: Number.isFinite(offset) ? offset : 0,
      status,
      now,
      jobs: { items: [], total: 0, hasNextPage: false },
      events: {
        total: events.total,
        hasNextPage: events.hasNextPage,
        items: events.items.map((event) => ({
          id: event.id,
          topic: event.topic,
          resourceGid: event.resourceGid,
          status: event.status,
          receivedAt: event.receivedAt.toISOString(),
          processedAt: event.processedAt?.toISOString() ?? null,
          error: event.error,
          retryCount: event.retryCount,
        })),
      },
    };
  }

  const jobs = await listJobRuns(
    session.shop,
    Number.isFinite(offset) ? offset : 0,
    PAGE_SIZE,
  );
  return {
    tab,
    offset: Number.isFinite(offset) ? offset : 0,
    status,
    now,
    events: { items: [], total: 0, hasNextPage: false },
    jobs: {
      total: jobs.total,
      hasNextPage: jobs.hasNextPage,
      items: jobs.items.map((job) => ({
        id: job.id,
        featureId: job.featureId,
        status: job.status,
        message: job.message,
        percent: job.cursor,
        startedAt: job.startedAt.toISOString(),
        finishedAt: job.finishedAt?.toISOString() ?? null,
      })),
    },
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "clear_queued") {
    const removed = await clearQueuedWebhooks(session.shop);
    return {
      ok: true,
      message: removed
        ? `Cleared ${removed} queued events`
        : "Queue was already empty",
    };
  }
  return { ok: false, message: "Unknown action" };
};

export default function ActivityPage() {
  const { tab, offset, status, now, jobs, events } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigate = useNavigate();
  const saving = useFormBusy()("clear_queued");
  const pageLoading = useSamePageLoading();
  useActionToast(actionData);

  const href = (next: { tab?: string; offset?: number; status?: string }) => {
    const params = new URLSearchParams();
    const nextTab = next.tab ?? tab;
    if (nextTab === "webhooks") params.set("tab", "webhooks");
    const nextStatus = next.status ?? status;
    if (nextStatus) params.set("status", nextStatus);
    const nextOffset = next.offset ?? 0;
    if (nextOffset) params.set("offset", String(nextOffset));
    const query = params.toString();
    return query ? `/app/activity?${query}` : "/app/activity";
  };

  return (
    <s-page heading="Activity" inlineSize="large">
      <s-button
        slot="secondary-actions"
        commandFor="activity-menu"
        icon="menu-vertical"
        accessibilityLabel="More actions"
        type="button"
      />
      <s-menu id="activity-menu" accessibilityLabel="More actions">
        <s-button
          variant="tertiary"
          tone="critical"
          commandFor="clear-queued-modal"
          command="--show"
        >
          Clear queued
        </s-button>
      </s-menu>

      {tab === "jobs" ? (
        jobs.items.length === 0 ? (
          <EmptyState
            heading="No jobs yet"
            primaryAction={<s-button href="/app/sync">Sync catalog</s-button>}
            secondaryAction={
              <s-button
                type="button"
                onClick={() => navigate(href({ tab: "webhooks", offset: 0 }))}
              >
                View webhooks
              </s-button>
            }
          >
            Catalog syncs and relationship builds will appear here.
          </EmptyState>
        ) : (
          <s-section padding="none" accessibilityLabel="Jobs">
            <s-table
              variant="auto"
              paginate
              loading={pageLoading}
              hasPreviousPage={offset > 0}
              hasNextPage={jobs.hasNextPage}
              onPreviousPage={() =>
                navigate(href({ offset: Math.max(0, offset - PAGE_SIZE) }))
              }
              onNextPage={() => navigate(href({ offset: offset + PAGE_SIZE }))}
            >
              <s-grid
                slot="filters"
                gap="small-200"
                gridTemplateColumns="1fr auto"
                alignItems="center"
              >
                <ActivityViews tab={tab} href={href} onNavigate={navigate} />
              </s-grid>
              <s-table-header-row>
                <s-table-header listSlot="primary">Operation</s-table-header>
                <s-table-header listSlot="labeled">Status</s-table-header>
                <s-table-header listSlot="labeled">Progress</s-table-header>
                <s-table-header listSlot="labeled">Started</s-table-header>
                <s-table-header listSlot="labeled">Duration</s-table-header>
                <s-table-header listSlot="labeled">Result</s-table-header>
              </s-table-header-row>
              <s-table-body>
                {jobs.items.map((job) => (
                  <s-table-row key={job.id}>
                    <s-table-cell>
                      <s-text type="strong">
                        {featureLabel(job.featureId)}
                      </s-text>
                    </s-table-cell>
                    <s-table-cell>
                      <s-badge tone={jobTone(job.status)}>
                        {jobLabel(job.status)}
                      </s-badge>
                    </s-table-cell>
                    <s-table-cell>
                      {job.status === "running" && job.percent > 0
                        ? `${job.percent}%`
                        : "—"}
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
        )
      ) : events.items.length === 0 ? (
        <EmptyState
          heading="No webhook events yet"
          secondaryAction={
            <s-button
              type="button"
              onClick={() => navigate(href({ tab: "jobs", offset: 0 }))}
            >
              View jobs
            </s-button>
          }
        >
          Edit a product in Shopify to confirm events are arriving.
        </EmptyState>
      ) : (
        <s-section padding="none" accessibilityLabel="Webhook events">
          <s-table
            variant="auto"
            paginate
            loading={pageLoading}
            hasPreviousPage={offset > 0}
            hasNextPage={events.hasNextPage}
            onPreviousPage={() =>
              navigate(href({ offset: Math.max(0, offset - PAGE_SIZE) }))
            }
            onNextPage={() => navigate(href({ offset: offset + PAGE_SIZE }))}
          >
            <s-grid
              slot="filters"
              gap="small-200"
              gridTemplateColumns="1fr auto"
              alignItems="center"
            >
              <ActivityViews tab={tab} href={href} onNavigate={navigate} />
              <s-select
                label="Status"
                labelAccessibilityVisibility="exclusive"
                name="status"
                value={status}
                onChange={(event) =>
                  navigate(href({ status: event.currentTarget.value, offset: 0 }))
                }
              >
                <s-option value="">All statuses</s-option>
                <s-option value="completed">Completed</s-option>
                <s-option value="pending">Pending</s-option>
                <s-option value="retrying">Retrying</s-option>
                <s-option value="failed">Failed</s-option>
              </s-select>
            </s-grid>
            <s-table-header-row>
              <s-table-header listSlot="primary">Topic</s-table-header>
              <s-table-header listSlot="secondary">Resource</s-table-header>
              <s-table-header listSlot="labeled">Status</s-table-header>
              <s-table-header listSlot="labeled">Retries</s-table-header>
              <s-table-header listSlot="labeled">Received</s-table-header>
              <s-table-header listSlot="labeled">Error</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {events.items.map((event) => (
                <s-table-row key={event.id}>
                  <s-table-cell>
                    <s-text type="strong">{humanTopic(event.topic)}</s-text>
                  </s-table-cell>
                  <s-table-cell>
                    {event.resourceGid
                      ? event.resourceGid.split("/").pop()
                      : "—"}
                  </s-table-cell>
                  <s-table-cell>
                    <s-badge tone={jobTone(event.status)}>
                      {event.status}
                    </s-badge>
                  </s-table-cell>
                  <s-table-cell>{event.retryCount || "—"}</s-table-cell>
                  <s-table-cell>{formatWhen(event.receivedAt)}</s-table-cell>
                  <s-table-cell>
                    <s-paragraph color="subdued">
                      {event.error ?? "—"}
                    </s-paragraph>
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        </s-section>
      )}

      <s-modal id="clear-queued-modal" heading="Clear queued webhooks">
        <s-paragraph>
          Unprocessed events will be dropped. The catalog will not change.
          Failed events stay in the log.
        </s-paragraph>
        <s-button
          slot="secondary-actions"
          commandFor="clear-queued-modal"
          command="--hide"
          type="button"
        >
          Cancel
        </s-button>
        <s-button
          slot="primary-action"
          variant="primary"
          tone="critical"
          type="button"
          commandFor="clear-queued-modal"
          command="--hide"
          onClick={() => {
            const form = document.getElementById("clear-queued-form");
            if (form instanceof HTMLFormElement) form.requestSubmit();
          }}
          {...(saving ? { loading: true } : {})}
        >
          Clear queued
        </s-button>
      </s-modal>
      <Form id="clear-queued-form" method="post">
        <input type="hidden" name="intent" value="clear_queued" />
      </Form>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
