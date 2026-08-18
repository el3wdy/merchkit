import prisma from "../db.server";
import {
  assertPlanAllowsRebuild,
  assertServiceAllows,
} from "../control/service";
import { bumpUsage } from "../control/usage";
import { recordActivity } from "../control/activity";
import { formatUnknownError } from "./errors";
import {
  formatJobFailureMessage,
  isPlaceholderJobMessage,
  isResumableJobStatus,
  isStoppableJobStatus,
  jobStartMessage,
  STOPPED_JOB_MESSAGE,
} from "./job-copy";

export type { JobStatus } from "./job-copy";
export {
  formatJobFailureMessage,
  formatJobProgressLabel,
  isPlaceholderJobMessage,
  isResumableJobStatus,
  isStoppableJobStatus,
  jobStartMessage,
  STOPPED_JOB_MESSAGE,
} from "./job-copy";

const queues = new Map<string, Promise<void>>();
const inflight = new Map<string, number>();
const runningWork = new Set<string>();
const queuedCount = new Map<string, number>();
const aborts = new Map<string, AbortController>();

export class JobCancelledError extends Error {
  constructor() {
    super("Job cancelled");
    this.name = "JobCancelledError";
  }
}

export type JobRunRecord = {
  id: string;
  shop: string;
  featureId: string;
  status: string;
  message: string | null;
  cursor: number;
  cursorGid: string | null;
  cancelRequested: boolean;
  attemptCount: number;
  maxAttempts: number;
  leaseToken: string | null;
  leaseExpiresAt: Date | null;
  log: string;
  startedAt: Date;
  finishedAt: Date | null;
};

export type JobWork = (jobId: string, signal: AbortSignal) => Promise<string | void>;

function queueKey(shop: string, featureId: string): string {
  return `${shop}:${featureId}`;
}

export async function latestJobRun(
  shop: string,
  featureId: string,
): Promise<JobRunRecord | null> {
  return prisma.jobRun.findFirst({
    where: { shop, featureId },
    orderBy: { startedAt: "desc" },
  });
}

export async function listJobRuns(
  shop: string,
  offset = 0,
  take = 25,
  featureId?: string,
): Promise<{ items: JobRunRecord[]; total: number; hasNextPage: boolean }> {
  const where = { shop, ...(featureId ? { featureId } : {}) };
  const [total, items] = await Promise.all([
    prisma.jobRun.count({ where }),
    prisma.jobRun.findMany({
      where,
      orderBy: { startedAt: "desc" },
      skip: offset,
      take,
    }),
  ]);
  return { items, total, hasNextPage: offset + take < total };
}

export async function isJobRunning(
  shop: string,
  featureId: string,
): Promise<boolean> {
  const job = await latestJobRun(shop, featureId);
  return job?.status === "running" && !job.cancelRequested;
}

export function isJobInflight(shop: string, featureId: string): boolean {
  const key = queueKey(shop, featureId);
  return (inflight.get(key) ?? 0) > 0 || (queuedCount.get(key) ?? 0) > 0;
}

export function isJobWorkRunning(jobId: string): boolean {
  return runningWork.has(jobId);
}

export async function listInterruptedJobs(): Promise<JobRunRecord[]> {
  return prisma.jobRun.findMany({
    where: { status: "running", cancelRequested: false },
    orderBy: { startedAt: "asc" },
  });
}

export async function getJob(jobId: string): Promise<JobRunRecord | null> {
  return prisma.jobRun.findUnique({ where: { id: jobId } });
}

export async function throwIfCancelled(jobId: string, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new JobCancelledError();
  const job = await prisma.jobRun.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "running" || job.cancelRequested) {
    throw new JobCancelledError();
  }
}

export async function setJobProgress(
  jobId: string,
  message: string,
  cursor?: number,
  cursorGid?: string,
): Promise<void> {
  const job = await prisma.jobRun.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "running" || job.cancelRequested) return;
  await prisma.jobRun.update({
    where: { id: jobId },
    data: {
      message,
      ...(cursor != null ? { cursor } : {}),
      ...(cursorGid != null ? { cursorGid } : {}),
      leaseExpiresAt: new Date(Date.now() + 10 * 60_000),
    },
  });
}

const LOG_MAX = 80_000;

export async function appendJobLog(jobId: string, line: string): Promise<void> {
  const job = await prisma.jobRun.findUnique({ where: { id: jobId } });
  if (!job) return;
  const stamp = new Date().toISOString();
  const next = `${job.log ?? ""}${stamp} ${line.trim()}\n`;
  const log = next.length > LOG_MAX ? next.slice(next.length - LOG_MAX) : next;
  await prisma.jobRun.update({
    where: { id: jobId },
    data: { log },
  });
}

export async function startRebuild(
  shop: string,
  featureId: string,
  work: JobWork,
  detail?: string,
): Promise<void> {
  await assertServiceAllows(shop, "jobs");
  await assertPlanAllowsRebuild(shop);
  const waiting = isJobInflight(shop, featureId);
  abortQueue(shop, featureId);
  const message = jobStartMessage(featureId, { waiting, detail });
  const run = await prisma.$transaction(async (tx) => {
    await tx.jobRun.updateMany({
      where: { shop, featureId, status: { in: ["running", "paused"] } },
      data: {
        status: "cancelled",
        cancelRequested: true,
        message: "Replaced by a new rebuild",
        finishedAt: new Date(),
        leaseToken: null,
        leaseExpiresAt: null,
      },
    });
    return tx.jobRun.create({
      data: {
        shop,
        featureId,
        status: "running",
        message,
        cursor: 0,
        log: "",
      },
    });
  });
  await appendJobLog(run.id, `queued: ${message}`);
  enqueueExisting(shop, featureId, run.id, work, true);
}

export async function pauseJob(shop: string, featureId: string): Promise<boolean> {
  const job = await latestJobRun(shop, featureId);
  if (!job || job.status !== "running") return false;
  await prisma.jobRun.update({
    where: { id: job.id },
    data: {
      status: "paused",
      cancelRequested: true,
      finishedAt: new Date(),
      leaseToken: null,
      leaseExpiresAt: null,
    },
  });
  abortQueue(shop, featureId);
  return true;
}

export async function stopJob(shop: string, featureId: string): Promise<boolean> {
  const job = await latestJobRun(shop, featureId);
  if (!job || !isStoppableJobStatus(job.status)) return false;
  await prisma.jobRun.update({
    where: { id: job.id },
    data: {
      status: "cancelled",
      cancelRequested: true,
      cursor: 0,
      cursorGid: null,
      message: STOPPED_JOB_MESSAGE,
      finishedAt: new Date(),
      leaseToken: null,
      leaseExpiresAt: null,
    },
  });
  abortQueue(shop, featureId);
  return true;
}

export async function resumeJob(
  shop: string,
  featureId: string,
  work: JobWork,
  jobId?: string,
): Promise<boolean> {
  const job = jobId ? await getJob(jobId) : await latestJobRun(shop, featureId);
  if (!job || job.shop !== shop || job.featureId !== featureId) return false;
  if (!isResumableJobStatus(job.status)) return false;
  for (let attempt = 0; attempt < 20 && isJobInflight(shop, featureId); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (isJobInflight(shop, featureId)) return false;
  await prisma.jobRun.update({
    where: { id: job.id },
    data: {
      status: "running",
      cancelRequested: false,
      finishedAt: null,
      leaseToken: null,
      leaseExpiresAt: null,
    },
  });
  enqueueExisting(shop, featureId, job.id, work, true);
  return true;
}

export function enqueueWebhook(
  shop: string,
  featureId: string,
  work: JobWork,
): void {
  enqueueExisting(shop, featureId, null, work, false);
}

export function resumeExistingJob(
  job: JobRunRecord,
  work: JobWork,
): void {
  if (isJobWorkRunning(job.id)) return;
  if (isJobInflight(job.shop, job.featureId)) return;
  enqueueExisting(job.shop, job.featureId, job.id, work, true);
}

function abortQueue(shop: string, featureId: string): void {
  const key = queueKey(shop, featureId);
  aborts.get(key)?.abort();
  queues.set(key, Promise.resolve());
}

function enqueueExisting(
  shop: string,
  featureId: string,
  jobId: string | null,
  work: JobWork,
  persist: boolean,
): void {
  const key = queueKey(shop, featureId);
  const controller = new AbortController();
  aborts.set(key, controller);
  queuedCount.set(key, (queuedCount.get(key) ?? 0) + 1);
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(() => runJob(shop, featureId, jobId, work, controller.signal, persist));
  queues.set(key, next.catch((error) => {
    console.error("[merchkit] background work failed", shop, featureId, error);
  }));
}

async function runJob(
  shop: string,
  featureId: string,
  jobId: string | null,
  work: JobWork,
  signal: AbortSignal,
  persist: boolean,
): Promise<void> {
  const key = queueKey(shop, featureId);
  inflight.set(key, (inflight.get(key) ?? 0) + 1);

  const release = () => {
    const nextInflight = (inflight.get(key) ?? 1) - 1;
    if (nextInflight <= 0) inflight.delete(key);
    else inflight.set(key, nextInflight);
    const remaining = (queuedCount.get(key) ?? 1) - 1;
    if (remaining <= 0) queuedCount.delete(key);
    else queuedCount.set(key, remaining);
  };

  if (!persist) {
    try {
      if (signal.aborted) throw new JobCancelledError();
      await work("webhook", signal);
    } catch (error) {
      if (error instanceof JobCancelledError || signal.aborted) return;
      throw error;
    } finally {
      release();
    }
    return;
  }

  const runId = jobId;
  if (!runId) {
    release();
    throw new Error("Persisted job is missing an id");
  }

  const leaseToken = crypto.randomUUID();
  const claimed = await prisma.jobRun.updateMany({
    where: {
      id: runId,
      status: "running",
      cancelRequested: false,
      OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: new Date() } }],
    },
    data: {
      leaseToken,
      leaseExpiresAt: new Date(Date.now() + 10 * 60_000),
      attemptCount: { increment: 1 },
    },
  });
  if (claimed.count !== 1) {
    release();
    return;
  }

  runningWork.add(runId);
  const heartbeat = startJobHeartbeat(runId, featureId);
  try {
    await appendJobLog(runId, "claimed");
    await throwIfCancelled(runId, signal);
    const message = (await work(runId, signal)) ?? "Completed";
    await appendJobLog(runId, `done: ${message}`);
    await prisma.jobRun.update({
      where: { id: runId },
      data: { status: "success", message, finishedAt: new Date(), leaseToken: null, leaseExpiresAt: null },
    });
    await bumpUsage(shop, featureId === "catalog-sync" ? "catalog_rebuilds" : "relationship_rebuilds");
    await recordActivity({
      shop,
      type: featureId === "catalog-sync" ? "catalog_synced" : "relationship_rebuild",
      message,
    });
  } catch (error) {
    if (error instanceof JobCancelledError || signal.aborted) {
      const current = await prisma.jobRun.findUnique({ where: { id: runId } });
      if (current?.status === "paused" || current?.status === "cancelled") return;
      await appendJobLog(runId, "stopped");
      await prisma.jobRun.updateMany({
        where: { id: runId, status: "running" },
        data: {
          status: "paused",
          cancelRequested: true,
          finishedAt: new Date(),
          leaseToken: null,
          leaseExpiresAt: null,
        },
      });
      return;
    }
    const message = await formatUnknownError(error);
    await appendJobLog(runId, `error: ${message}`);
    const current = await prisma.jobRun.findUnique({ where: { id: runId } });
    await prisma.jobRun.updateMany({
      where: { id: runId, status: "running" },
      data: {
        status: "error",
        message: formatJobFailureMessage(current?.message, message),
        finishedAt: new Date(),
        leaseToken: null,
        leaseExpiresAt: null,
      },
    });
    throw error;
  } finally {
    clearInterval(heartbeat);
    runningWork.delete(runId);
    release();
  }
}

function startJobHeartbeat(jobId: string, featureId: string): ReturnType<typeof setInterval> {
  return setInterval(() => {
    void (async () => {
      const current = await prisma.jobRun.findUnique({ where: { id: jobId } });
      if (!current || current.status !== "running") return;
      await prisma.jobRun.updateMany({
        where: { id: jobId, status: "running" },
        data: {
          leaseExpiresAt: new Date(Date.now() + 10 * 60_000),
          ...(isPlaceholderJobMessage(current.message)
            ? { message: jobStartMessage(featureId) }
            : {}),
        },
      });
    })();
  }, 15_000);
}
