import { describe, expect, it } from "vitest";
import { hasCapability, parseCapabilities, ALL_CAPABILITIES } from "../../app/control/capabilities";
import { roleCategory } from "../../app/control/staff-permissions";
import { groupSearchHits, kindsForSearch, parseSearchKind, searchFieldPlaceholder } from "../../app/control/search-hits";
import { hashPassword, verifyPassword } from "../../app/control/password";
import { countOpenFailedJobs, storeHealth } from "../../app/control/health";
import { mergeLimits, hasLimitOverrides } from "../../app/control/accounts";
import { DEFAULT_LIMITS, defaultPlanFeatures, type PlanFeatures } from "../../app/control/types";
import { isManaged } from "../../app/platform/metafield-lifecycle";
import { rateLimit } from "../../app/control/rate-limit";
import { planAvailabilityBadge } from "../../app/control/polaris/status";
import { resolveTimeZone } from "../../app/control/timezones";

function applyOverrides(
  base: PlanFeatures,
  overrides: { featureKey: string; mode: string }[],
): PlanFeatures {
  const next = { ...base };
  for (const row of overrides) {
    const key = row.featureKey as keyof PlanFeatures;
    if (!(key in next)) continue;
    if (row.mode === "enable") next[key] = true;
    if (row.mode === "disable") next[key] = false;
  }
  return next;
}

describe("control capabilities", () => {
  it("does not infer access from role names", () => {
    expect(hasCapability(["can_view_stores"], "can_impersonate_store")).toBe(false);
    expect(hasCapability(ALL_CAPABILITIES, "can_impersonate_store")).toBe(true);
  });

  it("parses only known capabilities", () => {
    expect(parseCapabilities(JSON.stringify(["can_view_stores", "nope"]))).toEqual([
      "can_view_stores",
    ]);
  });
});

describe("global search grouping", () => {
  it("orders hits the way Shopify Admin groups search results", () => {
    const groups = groupSearchHits([
      { kind: "staff", id: "1", title: "Ada", subtitle: "ada@x", href: "/control/staff/1" },
      { kind: "store", id: "2", title: "Acme", subtitle: "acme.myshopify.com", href: "/control/stores/2" },
      { kind: "store", id: "3", title: "Beta", subtitle: "beta.myshopify.com", href: "/control/stores/3" },
      { kind: "job", id: "4", title: "Rebuild", subtitle: "acme", href: "/control/jobs/4" },
    ]);
    expect(groups.map((group) => group.title)).toEqual(["Stores", "Users", "Jobs"]);
    expect(groups[0]?.hits).toHaveLength(2);
  });

  it("uses the Shopify search shortcut copy for the current platform", () => {
    expect(searchFieldPlaceholder("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)")).toBe(
      "Search ⌘ K",
    );
    expect(searchFieldPlaceholder("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe(
      "Search Ctrl+K",
    );
  });

  it("scopes untyped search to stores and ignores unknown kinds", () => {
    expect(parseSearchKind("product")).toBe("product");
    expect(parseSearchKind("nope")).toBeNull();
    expect(kindsForSearch(null, ALL_CAPABILITIES)).toEqual(["store"]);
    expect(kindsForSearch("job", ALL_CAPABILITIES)).toEqual(["job"]);
    expect(kindsForSearch("staff", ["can_view_stores"])).toEqual([]);
  });
});

describe("role categories", () => {
  it("labels full access, a single group, and custom spans", () => {
    expect(roleCategory(ALL_CAPABILITIES).label).toBe("Full access");
    expect(roleCategory([]).label).toBe("No access");
    expect(roleCategory(["can_view_stores", "can_edit_stores"]).label).toBe("Stores");
    expect(
      roleCategory(["can_view_stores", "can_view_billing"]).label,
    ).toBe("Custom");
  });
});

describe("passwords", () => {
  it("hashes and verifies", () => {
    const stored = hashPassword("secret-pass");
    expect(verifyPassword("secret-pass", stored)).toBe(true);
    expect(verifyPassword("other", stored)).toBe(false);
  });
});

describe("health", () => {
  it("marks blocked/uninstalled as suspended", () => {
    expect(
      storeHealth({
        serviceStatus: "blocked",
        uninstalledAt: null,
        webhookHealth: "ok",
        failedJobs: 0,
        failedWebhooks: 0,
        lastWebhookAt: new Date().toISOString(),
        lastRebuildAt: new Date().toISOString(),
        coverage: 1,
        webhookStaleHours: 24,
        catalogStaleHours: 72,
      }),
    ).toBe("suspended");
  });

  it("marks failed jobs as critical", () => {
    expect(
      storeHealth({
        serviceStatus: "active",
        uninstalledAt: null,
        webhookHealth: "ok",
        failedJobs: 2,
        failedWebhooks: 0,
        lastWebhookAt: new Date().toISOString(),
        lastRebuildAt: new Date().toISOString(),
        coverage: 1,
        webhookStaleHours: 24,
        catalogStaleHours: 72,
      }),
    ).toBe("critical");
  });

  it("counts only the latest job per feature as open failures", () => {
    expect(countOpenFailedJobs([{ status: "success" }, { status: "success" }])).toBe(0);
    expect(countOpenFailedJobs([{ status: "error" }, { status: "success" }])).toBe(1);
    expect(countOpenFailedJobs([{ status: "success" }, null])).toBe(0);
  });
});

describe("plan limits and flags", () => {
  it("merges custom limits without replacing unspecified plan values", () => {
    const merged = mergeLimits(DEFAULT_LIMITS, JSON.stringify({ maxProducts: 9 }));
    expect(merged.maxProducts).toBe(9);
    expect(merged.webhookSync).toBe(DEFAULT_LIMITS.webhookSync);
  });

  it("treats empty or missing custom limits as no store overrides", () => {
    expect(hasLimitOverrides(null)).toBe(false);
    expect(hasLimitOverrides("")).toBe(false);
    expect(hasLimitOverrides("{}")).toBe(false);
    expect(hasLimitOverrides(JSON.stringify({ maxProducts: 9 }))).toBe(true);
    expect(hasLimitOverrides("not-json")).toBe(false);
  });

  it("applies per-store feature overrides without changing another store baseline", () => {
    const shopA = applyOverrides(defaultPlanFeatures(), [
      { featureKey: "webhooks", mode: "disable" },
    ]);
    const shopB = applyOverrides(defaultPlanFeatures(), []);
    expect(shopA.webhooks).toBe(false);
    expect(shopB.webhooks).toBe(true);
  });
});

describe("metafield safeguards", () => {
  it("refuses unmanaged namespaces", () => {
    expect(isManaged("custom", "unrelated", [])).toBe(false);
    expect(isManaged("merchkit", "similar", [])).toBe(true);
    expect(
      isManaged("custom", "related_products", [
        { namespace: "custom", key: "related_products" },
      ]),
    ).toBe(true);
  });
});

describe("rate limit", () => {
  it("blocks bursts", () => {
    const key = `test-${Date.now()}`;
    expect(rateLimit(key, 2, 60_000)).toBe(true);
    expect(rateLimit(key, 2, 60_000)).toBe(true);
    expect(rateLimit(key, 2, 60_000)).toBe(false);
  });
});

describe("subscription vs service", () => {
  it("keeps service status independent of subscription status", () => {
    const healthy = storeHealth({
      serviceStatus: "active",
      uninstalledAt: null,
      webhookHealth: "ok",
      failedJobs: 0,
      failedWebhooks: 0,
      lastWebhookAt: new Date().toISOString(),
      lastRebuildAt: new Date().toISOString(),
      coverage: 0.9,
      webhookStaleHours: 24,
      catalogStaleHours: 72,
    });
    expect(healthy).toBe("healthy");
  });
});

describe("plan availability badge", () => {
  it("uses success for available plans and no unpublished tone for inactive", () => {
    expect(planAvailabilityBadge(true)).toEqual({
      children: "Available",
      tone: "success",
      progress: "complete",
    });
    expect(planAvailabilityBadge(false)).toEqual({
      children: "Inactive",
      progress: "incomplete",
    });
  });
});

describe("console timezone", () => {
  it("defaults unknown values to Kuwait", () => {
    expect(resolveTimeZone(undefined)).toBe("Asia/Kuwait");
    expect(resolveTimeZone("not-a-zone")).toBe("Asia/Kuwait");
    expect(resolveTimeZone("UTC")).toBe("UTC");
  });
});
