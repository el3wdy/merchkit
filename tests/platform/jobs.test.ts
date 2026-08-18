import { describe, expect, it } from "vitest";
import {
  formatJobFailureMessage,
  formatJobProgressLabel,
  isPlaceholderJobMessage,
  isResumableJobStatus,
  isStoppableJobStatus,
  jobStartMessage,
  STOPPED_JOB_MESSAGE,
} from "../../app/platform/jobs";
import { capabilityForIntent } from "../../app/control/intent-capabilities";

describe("isResumableJobStatus", () => {
  it("resumes paused and failed jobs from saved progress", () => {
    expect(isResumableJobStatus("paused")).toBe(true);
    expect(isResumableJobStatus("error")).toBe(true);
  });

  it("does not resume finished or running jobs", () => {
    expect(isResumableJobStatus("running")).toBe(false);
    expect(isResumableJobStatus("success")).toBe(false);
    expect(isResumableJobStatus("cancelled")).toBe(false);
  });
});

describe("isStoppableJobStatus", () => {
  it("lets Stop clear running, paused, or failed progress", () => {
    expect(isStoppableJobStatus("running")).toBe(true);
    expect(isStoppableJobStatus("paused")).toBe(true);
    expect(isStoppableJobStatus("error")).toBe(true);
  });

  it("does not stop completed jobs", () => {
    expect(isStoppableJobStatus("success")).toBe(false);
    expect(isStoppableJobStatus("cancelled")).toBe(false);
  });
});

describe("formatJobFailureMessage", () => {
  it("keeps publish progress so retry can resume metafield writes", () => {
    expect(
      formatJobFailureMessage(
        "Writing metafields · 2,980 of 3,670 (81%)",
        "Shopify returned 401 Unauthorized",
      ),
    ).toBe(
      "Writing metafields · 2,980 of 3,670 (81%) · failed: Shopify returned 401 Unauthorized",
    );
  });
});

describe("jobStartMessage", () => {
  it("says what a relationship rebuild will do", () => {
    expect(jobStartMessage("related-products")).toMatch(/generating relationships/i);
    expect(jobStartMessage("related-products")).toMatch(/metafields/i);
  });

  it("says what a catalog sync will do", () => {
    expect(jobStartMessage("catalog-sync")).toMatch(/catalog/i);
  });

  it("keeps a waiting note without losing the action", () => {
    expect(jobStartMessage("related-products", { waiting: true })).toMatch(
      /waiting for the previous run/i,
    );
  });

  it("uses a specific detail when provided", () => {
    expect(
      jobStartMessage("catalog-sync", {
        detail: "Syncing recently changed products from Shopify…",
      }),
    ).toBe("Syncing recently changed products from Shopify…");
  });
});

describe("isPlaceholderJobMessage", () => {
  it("treats Starting as empty status", () => {
    expect(isPlaceholderJobMessage("Starting…")).toBe(true);
    expect(isPlaceholderJobMessage("Generating relationships from the local catalog, then publishing metafields to Shopify…")).toBe(false);
  });
});

describe("formatJobProgressLabel", () => {
  it("uses the live job message instead of a processed count", () => {
    expect(
      formatJobProgressLabel({
        message: "Building relationships · 120 of 3,670 (3%)",
        cursor: 3,
      }),
    ).toBe("Building relationships · 120 of 3,670 (3%)");
  });

  it("includes the resume cursor when present", () => {
    expect(
      formatJobProgressLabel({
        message: "Writing metafields · 80%",
        cursor: 80,
        cursorGid: "gid://shopify/Product/1",
      }),
    ).toBe("Writing metafields · 80% · resumes at gid://shopify/Product/1");
  });
});

describe("stopped job progress", () => {
  it("uses a cleared-progress message that is not resumable", () => {
    expect(STOPPED_JOB_MESSAGE).toMatch(/progress cleared/i);
    expect(isResumableJobStatus("cancelled")).toBe(false);
  });
});

describe("job control intents", () => {
  it("maps pause and stop to the same job-run capabilities", () => {
    expect(capabilityForIntent("pause_job", "related-products")).toBe("can_run_rebuild");
    expect(capabilityForIntent("stop_job", "related-products")).toBe("can_run_rebuild");
    expect(capabilityForIntent("pause_job", "catalog-sync")).toBe("can_run_sync");
  });
});
