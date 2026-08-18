import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import prisma from "../../app/db.server";
import {
  QuotaExceededError,
  assertKeyLimitWithinPlan,
  authenticateStoreKey,
  consumeAiUsage,
  createStoreKey,
  effectiveAiLimitsFromPlan,
  generateAnthropicKey,
  hashAnthropicKey,
  listStoreKeys,
  looksLikeStoreKey,
  parseKeyLimits,
  revokeStoreKey,
} from "../../app/control/anthropic-keys.server";
import { capabilityForIntent } from "../../app/control/intent-capabilities";
import { DEFAULT_LIMITS, sanitizeLimits } from "../../app/control/types";

describe("managed Anthropic key limits", () => {
  it("uses the greater of plan cap and free allowance", () => {
    expect(
      effectiveAiLimitsFromPlan({
        ...DEFAULT_LIMITS,
        aiProcessingLimit: 0,
        aiFreeAllowance: 50,
        aiDailyLimit: 25,
      }),
    ).toEqual({ monthly: 50, daily: 25, freeAllowance: 50 });
  });

  it("keeps unlimited monthly plans unlimited", () => {
    expect(
      effectiveAiLimitsFromPlan({
        ...DEFAULT_LIMITS,
        aiProcessingLimit: null,
        aiFreeAllowance: 50,
        aiDailyLimit: null,
      }),
    ).toEqual({ monthly: null, daily: null, freeAllowance: 50 });
  });

  it("rejects a key monthly cap above the store plan", () => {
    expect(() =>
      assertKeyLimitWithinPlan({ monthly: 50, daily: 10, freeAllowance: 50 }, 80, null),
    ).toThrow(/cannot exceed the store plan allowance of 50/);
  });

  it("allows a key without its own cap", () => {
    expect(() =>
      assertKeyLimitWithinPlan({ monthly: 50, daily: 10, freeAllowance: 50 }, null, null),
    ).not.toThrow();
  });
});

describe("store Anthropic key material", () => {
  it("hashes the plaintext and never embeds it in the prefix", () => {
    const generated = generateAnthropicKey();
    expect(generated.plaintext.startsWith("mk_ant_")).toBe(true);
    expect(looksLikeStoreKey(generated.plaintext)).toBe(true);
    expect(generated.hash).toBe(hashAnthropicKey(generated.plaintext));
    expect(generated.prefix.includes(generated.plaintext)).toBe(false);
    expect(generated.hash).not.toContain(generated.plaintext);
  });

  it("does not treat the platform env key as a store key", () => {
    expect(looksLikeStoreKey("sk-ant-api03-secret")).toBe(false);
  });

  it("parses empty key limits as unset", () => {
    const form = new FormData();
    form.set("monthlyLimit", "");
    form.set("dailyLimit", "3");
    expect(parseKeyLimits(form)).toEqual({ monthlyLimit: null, dailyLimit: 3 });
  });
});

describe("anthropic key intents", () => {
  it("maps key lifecycle intents to store edit access", () => {
    expect(capabilityForIntent("create_anthropic_key")).toBe("can_edit_stores");
    expect(capabilityForIntent("update_anthropic_key_limits")).toBe("can_edit_stores");
    expect(capabilityForIntent("revoke_anthropic_key")).toBe("can_edit_stores");
    expect(capabilityForIntent("rotate_anthropic_key")).toBe("can_edit_stores");
  });
});

describe("plan limit sanitization", () => {
  it("keeps a numeric free allowance and nullable daily cap", () => {
    const sanitized = sanitizeLimits({
      ...DEFAULT_LIMITS,
      aiFreeAllowance: 40,
      aiDailyLimit: null,
    });
    expect(sanitized.aiFreeAllowance).toBe(40);
    expect(sanitized.aiDailyLimit).toBeNull();
  });
});

describe("Anthropic usage metering", () => {
  const shops: string[] = [];

  afterEach(async () => {
    for (const shop of shops.splice(0)) {
      await prisma.anthropicKeyUsage.deleteMany({ where: { shop } });
      await prisma.anthropicStoreKey.deleteMany({ where: { shop } });
      await prisma.usageCounter.deleteMany({ where: { shop } });
      await prisma.auditLog.deleteMany({ where: { shop } });
      await prisma.shopAccount.deleteMany({ where: { shop } });
    }
  });

  async function setupShop(limits: {
    aiProcessingLimit: number | null;
    aiFreeAllowance?: number;
    aiDailyLimit?: number | null;
  }) {
    const shop = `anthropic-test-${randomBytes(4).toString("hex")}.myshopify.com`;
    shops.push(shop);
    await prisma.shopAccount.create({
      data: {
        shop,
        name: "Anthropic test",
        isTest: true,
        customLimitsJson: JSON.stringify({
          ...DEFAULT_LIMITS,
          aiProcessingLimit: limits.aiProcessingLimit,
          aiFreeAllowance: limits.aiFreeAllowance ?? 0,
          aiDailyLimit: limits.aiDailyLimit === undefined ? null : limits.aiDailyLimit,
        }),
      },
    });
    return shop;
  }

  it("blocks store overage even when extra keys have no per-key cap", async () => {
    const shop = await setupShop({ aiProcessingLimit: 2, aiDailyLimit: null });
    const first = await createStoreKey({ shop, name: "A" });
    const second = await createStoreKey({ shop, name: "B" });
    await consumeAiUsage({ shop, keyId: first.key.id });
    await consumeAiUsage({ shop, keyId: second.key.id });
    await expect(consumeAiUsage({ shop, keyId: first.key.id })).rejects.toBeInstanceOf(
      QuotaExceededError,
    );
    const listed = await listStoreKeys(shop);
    expect(listed.reduce((sum, key) => sum + key.monthlyUsed, 0)).toBe(2);
  });

  it("enforces a per-key cap below the store plan", async () => {
    const shop = await setupShop({ aiProcessingLimit: 10, aiDailyLimit: null });
    const created = await createStoreKey({ shop, name: "Limited", monthlyLimit: 1 });
    await consumeAiUsage({ shop, keyId: created.key.id });
    await expect(consumeAiUsage({ shop, keyId: created.key.id })).rejects.toThrow(
      /API key has reached its monthly AI allowance/,
    );
  });

  it("keeps usage after revoke and rejects the secret", async () => {
    const shop = await setupShop({ aiProcessingLimit: 10, aiDailyLimit: null });
    const created = await createStoreKey({ shop, name: "Keep history" });
    await consumeAiUsage({ shop, keyId: created.key.id });
    await revokeStoreKey({ shop, keyId: created.key.id });
    await expect(authenticateStoreKey(created.plaintext)).rejects.toThrow(/revoked/);
    const listed = await listStoreKeys(shop);
    expect(listed[0]?.status).toBe("revoked");
    expect(listed[0]?.monthlyUsed).toBe(1);
  });

  it("does not let parallel requests exceed the store cap", async () => {
    const shop = await setupShop({ aiProcessingLimit: 2, aiDailyLimit: null });
    const created = await createStoreKey({ shop, name: "Burst" });
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => consumeAiUsage({ shop, keyId: created.key.id })),
    );
    const accepted = results.filter((result) => result.status === "fulfilled").length;
    const rejected = results.filter(
      (result) =>
        result.status === "rejected" && result.reason instanceof QuotaExceededError,
    ).length;
    expect(accepted).toBe(2);
    expect(rejected).toBe(6);
    const listed = await listStoreKeys(shop);
    expect(listed[0]?.monthlyUsed).toBe(2);
  });

  it("maps a store key only to its owning shop", async () => {
    const shop = await setupShop({ aiProcessingLimit: 5 });
    const other = await setupShop({ aiProcessingLimit: 5 });
    const created = await createStoreKey({ shop, name: "Owned" });
    const auth = await authenticateStoreKey(created.plaintext);
    expect(auth.shop).toBe(shop);
    expect(auth.shop).not.toBe(other);
  });
});
