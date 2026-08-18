import { describe, expect, it } from "vitest";
import { jobDisplayPercent } from "../../app/routes/merchkit-ui";

describe("jobDisplayPercent", () => {
  it("shows 0% while a running job has started", () => {
    expect(jobDisplayPercent("running", 0)).toBe(0);
  });

  it("keeps paused progress including zero", () => {
    expect(jobDisplayPercent("paused", 0)).toBe(0);
    expect(jobDisplayPercent("paused", 41)).toBe(41);
  });

  it("hides percent for finished jobs", () => {
    expect(jobDisplayPercent("success", 100)).toBeNull();
    expect(jobDisplayPercent("cancelled", 0)).toBeNull();
  });
});
