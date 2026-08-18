export type JobStatus = "running" | "success" | "error" | "cancelled" | "paused";

export function isResumableJobStatus(status: string): boolean {
  return status === "paused" || status === "error";
}

export function isStoppableJobStatus(status: string): boolean {
  return status === "running" || status === "paused" || status === "error";
}

export const STOPPED_JOB_MESSAGE = "Stopped · progress cleared";

export function jobStartMessage(
  featureId: string,
  options?: { waiting?: boolean; detail?: string },
): string {
  const detail = options?.detail?.trim() || defaultJobStartDetail(featureId);
  if (options?.waiting) {
    return `${detail} Waiting for the previous run to stop.`;
  }
  return detail;
}

export function isPlaceholderJobMessage(message: string | null | undefined): boolean {
  const text = message?.trim() ?? "";
  return (
    text === "" ||
    text === "Starting…" ||
    text.startsWith("Waiting for previous") ||
    text.startsWith("Waiting for the previous")
  );
}

function defaultJobStartDetail(featureId: string): string {
  switch (featureId) {
    case "catalog-sync":
      return "Copying the Shopify catalog into Merchkit…";
    case "related-products":
      return "Generating relationships from the local catalog, then publishing metafields to Shopify…";
    case "webhook-events":
      return "Processing Shopify webhooks…";
    default:
      return "Starting…";
  }
}

export function formatJobProgressLabel(job: {
  message: string | null;
  cursor: number;
  cursorGid?: string | null;
}): string {
  const message = job.message?.trim() || "No status yet";
  return job.cursorGid ? `${message} · resumes at ${job.cursorGid}` : message;
}

export function formatJobFailureMessage(
  progress: string | null | undefined,
  error: string,
): string {
  const previous = progress?.trim() ?? "";
  if (previous && previous !== error && !previous.includes(`failed: ${error}`)) {
    return `${previous} · failed: ${error}`;
  }
  return error;
}
