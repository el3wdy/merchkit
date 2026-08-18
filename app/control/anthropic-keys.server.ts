import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { loadAccount } from "./accounts";
import { writeAudit } from "./audit";
import type { ControlStaff } from "./auth.server";
import { currentPeriod } from "./usage";
import { isUnlimited, type PlanLimits } from "./types";

export const AI_USAGE_KEY = "ai_enrichment";
export const KEY_PREFIX = "mk_ant_";

export class QuotaExceededError extends Error {
  readonly code = "quota_exceeded";
  readonly window: "day" | "month";
  readonly remaining: number;
  readonly resetAt: string;

  constructor(message: string, window: "day" | "month", remaining: number, resetAt: string) {
    super(message);
    this.name = "QuotaExceededError";
    this.window = window;
    this.remaining = remaining;
    this.resetAt = resetAt;
  }
}

export class AnthropicKeyError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "AnthropicKeyError";
    this.code = code;
    this.status = status;
  }
}

export type KeyStatus = "active" | "disabled" | "revoked";

export type EffectiveAiLimits = {
  monthly: number | null;
  daily: number | null;
  freeAllowance: number;
};

export type AiAllowanceSnapshot = {
  monthlyUsed: number;
  monthlyLimit: number | null;
  monthlyRemaining: number | null;
  monthlyResetsAt: string;
  dailyUsed: number;
  dailyLimit: number | null;
  dailyRemaining: number | null;
  dailyResetsAt: string;
  freeAllowance: number;
};

export type StoreKeyView = {
  id: string;
  shop: string;
  name: string;
  keyPrefix: string;
  status: KeyStatus;
  monthlyLimit: number | null;
  dailyLimit: number | null;
  monthlyUsed: number;
  dailyUsed: number;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

type UsageTx = Prisma.TransactionClient;

function newId(): string {
  return `c${randomBytes(12).toString("hex")}`;
}

export function currentDay(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export function monthResetAt(period = currentPeriod()): string {
  const [year, month] = period.split("-").map(Number);
  const next = new Date(Date.UTC(year, month, 1));
  return next.toISOString();
}

export function dayResetAt(day = currentDay()): string {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, date + 1));
  return next.toISOString();
}

export function hashAnthropicKey(plaintext: string): string {
  return createHash("sha256").update(plaintext).digest("hex");
}

export function generateAnthropicKey(): { plaintext: string; prefix: string; hash: string } {
  const secret = randomBytes(24).toString("hex");
  const plaintext = `${KEY_PREFIX}${secret}`;
  return {
    plaintext,
    prefix: `${plaintext.slice(0, 16)}…`,
    hash: hashAnthropicKey(plaintext),
  };
}

export function looksLikeStoreKey(value: string): boolean {
  return value.startsWith(KEY_PREFIX) && value.length >= KEY_PREFIX.length + 16;
}

export function effectiveAiLimitsFromPlan(limits: PlanLimits): EffectiveAiLimits {
  const freeAllowance = Math.max(0, limits.aiFreeAllowance ?? 0);
  const monthly = isUnlimited(limits.aiProcessingLimit)
    ? null
    : Math.max(limits.aiProcessingLimit ?? 0, freeAllowance);
  return {
    monthly,
    daily: limits.aiDailyLimit == null ? null : Math.max(0, limits.aiDailyLimit),
    freeAllowance,
  };
}

export function assertKeyLimitWithinPlan(
  plan: EffectiveAiLimits,
  monthlyLimit: number | null,
  dailyLimit: number | null,
): void {
  if (monthlyLimit != null && monthlyLimit < 0) {
    throw new Error("Monthly key limit must be a non-negative number or empty");
  }
  if (dailyLimit != null && dailyLimit < 0) {
    throw new Error("Daily key limit must be a non-negative number or empty");
  }
  if (plan.monthly != null && monthlyLimit != null && monthlyLimit > plan.monthly) {
    throw new Error(
      `This key's monthly limit cannot exceed the store plan allowance of ${plan.monthly}`,
    );
  }
  if (plan.daily != null && dailyLimit != null && dailyLimit > plan.daily) {
    throw new Error(
      `This key's daily limit cannot exceed the store plan daily allowance of ${plan.daily}`,
    );
  }
}

async function planLimitsForShop(shop: string): Promise<EffectiveAiLimits> {
  const account = await loadAccount(shop);
  if (!account) {
    return { monthly: 0, daily: null, freeAllowance: 0 };
  }
  return effectiveAiLimitsFromPlan(account.limits);
}

export async function aiAllowanceSnapshot(shop: string): Promise<AiAllowanceSnapshot> {
  const plan = await planLimitsForShop(shop);
  const month = currentPeriod();
  const day = currentDay();
  const [monthlyUsed, dailyUsed] = await Promise.all([
    storeUsage(shop, month),
    storeUsage(shop, day),
  ]);
  return {
    monthlyUsed,
    monthlyLimit: plan.monthly,
    monthlyRemaining: plan.monthly == null ? null : Math.max(0, plan.monthly - monthlyUsed),
    monthlyResetsAt: monthResetAt(month),
    dailyUsed,
    dailyLimit: plan.daily,
    dailyRemaining: plan.daily == null ? null : Math.max(0, plan.daily - dailyUsed),
    dailyResetsAt: dayResetAt(day),
    freeAllowance: plan.freeAllowance,
  };
}

async function storeUsage(shop: string, period: string): Promise<number> {
  const row = await prisma.usageCounter.findUnique({
    where: { shop_period_key: { shop, period, key: AI_USAGE_KEY } },
  });
  return row?.count ?? 0;
}

export async function listStoreKeys(shop: string): Promise<StoreKeyView[]> {
  const month = currentPeriod();
  const day = currentDay();
  const keys = await prisma.anthropicStoreKey.findMany({
    where: { shop },
    orderBy: { createdAt: "desc" },
  });
  const usage = await prisma.anthropicKeyUsage.findMany({
    where: {
      shop,
      OR: [
        { period: month, window: "month" },
        { period: day, window: "day" },
      ],
    },
  });
  const byKey = new Map<string, { monthly: number; daily: number }>();
  for (const row of usage) {
    const current = byKey.get(row.keyId) ?? { monthly: 0, daily: 0 };
    if (row.window === "month") current.monthly = row.count;
    if (row.window === "day") current.daily = row.count;
    byKey.set(row.keyId, current);
  }
  return keys.map((key) => {
    const counts = byKey.get(key.id) ?? { monthly: 0, daily: 0 };
    return {
      id: key.id,
      shop: key.shop,
      name: key.name,
      keyPrefix: key.keyPrefix,
      status: asKeyStatus(key.status),
      monthlyLimit: key.monthlyLimit,
      dailyLimit: key.dailyLimit,
      monthlyUsed: counts.monthly,
      dailyUsed: counts.daily,
      lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
      revokedAt: key.revokedAt?.toISOString() ?? null,
      createdAt: key.createdAt.toISOString(),
    };
  });
}

function asKeyStatus(value: string): KeyStatus {
  if (value === "active" || value === "disabled" || value === "revoked") return value;
  return "disabled";
}

function optionalLimit(raw: FormDataEntryValue | string | null | undefined): number | null {
  if (raw == null) return null;
  const text = String(raw).trim();
  if (!text) return null;
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error("Limits must be empty or a non-negative number");
  }
  return Math.floor(parsed);
}

export async function createStoreKey(input: {
  shop: string;
  name: string;
  monthlyLimit?: number | null;
  dailyLimit?: number | null;
  staff?: ControlStaff;
  actor?: string;
  ip?: string | null;
}): Promise<{ key: StoreKeyView; plaintext: string }> {
  const name = input.name.trim();
  if (!name) throw new Error("Enter a name for this key");
  const plan = await planLimitsForShop(input.shop);
  const monthlyLimit = input.monthlyLimit ?? null;
  const dailyLimit = input.dailyLimit ?? null;
  assertKeyLimitWithinPlan(plan, monthlyLimit, dailyLimit);
  const generated = generateAnthropicKey();
  const row = await prisma.anthropicStoreKey.create({
    data: {
      shop: input.shop,
      name,
      keyPrefix: generated.prefix,
      keyHash: generated.hash,
      status: "active",
      monthlyLimit,
      dailyLimit,
    },
  });
  await writeAudit({
    staff: input.staff,
    actorId: input.staff?.id ?? input.shop,
    actor: input.actor,
    action: "anthropic_key_create",
    shop: input.shop,
    newValue: { id: row.id, name, keyPrefix: generated.prefix, monthlyLimit, dailyLimit },
    ip: input.ip,
  });
  const created = (await listStoreKeys(input.shop)).find((item) => item.id === row.id);
  return { key: created ?? toView(row), plaintext: generated.plaintext };
}

function toView(row: {
  id: string;
  shop: string;
  name: string;
  keyPrefix: string;
  status: string;
  monthlyLimit: number | null;
  dailyLimit: number | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}): StoreKeyView {
  return {
    id: row.id,
    shop: row.shop,
    name: row.name,
    keyPrefix: row.keyPrefix,
    status: asKeyStatus(row.status),
    monthlyLimit: row.monthlyLimit,
    dailyLimit: row.dailyLimit,
    monthlyUsed: 0,
    dailyUsed: 0,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

async function loadOwnedKey(shop: string, keyId: string) {
  const row = await prisma.anthropicStoreKey.findFirst({ where: { id: keyId, shop } });
  if (!row) throw new Error("API key not found for this store");
  return row;
}

export async function updateStoreKeyLimits(input: {
  shop: string;
  keyId: string;
  monthlyLimit?: number | null;
  dailyLimit?: number | null;
  staff?: ControlStaff;
  actor?: string;
  ip?: string | null;
}): Promise<void> {
  const row = await loadOwnedKey(input.shop, input.keyId);
  if (row.status === "revoked") throw new Error("Revoked keys cannot be edited");
  const plan = await planLimitsForShop(input.shop);
  const monthlyLimit = input.monthlyLimit ?? null;
  const dailyLimit = input.dailyLimit ?? null;
  assertKeyLimitWithinPlan(plan, monthlyLimit, dailyLimit);
  await prisma.anthropicStoreKey.update({
    where: { id: row.id },
    data: { monthlyLimit, dailyLimit },
  });
  await writeAudit({
    staff: input.staff,
    actorId: input.staff?.id ?? input.shop,
    actor: input.actor,
    action: "anthropic_key_limits",
    shop: input.shop,
    oldValue: { id: row.id, monthlyLimit: row.monthlyLimit, dailyLimit: row.dailyLimit },
    newValue: { id: row.id, monthlyLimit, dailyLimit },
    ip: input.ip,
  });
}

export async function setStoreKeyStatus(input: {
  shop: string;
  keyId: string;
  status: Exclude<KeyStatus, "revoked">;
  staff?: ControlStaff;
  actor?: string;
  ip?: string | null;
}): Promise<void> {
  const row = await loadOwnedKey(input.shop, input.keyId);
  if (row.status === "revoked") throw new Error("Revoked keys cannot be re-enabled");
  await prisma.anthropicStoreKey.update({
    where: { id: row.id },
    data: { status: input.status },
  });
  await writeAudit({
    staff: input.staff,
    actorId: input.staff?.id ?? input.shop,
    actor: input.actor,
    action: input.status === "active" ? "anthropic_key_enable" : "anthropic_key_disable",
    shop: input.shop,
    oldValue: { id: row.id, status: row.status },
    newValue: { id: row.id, status: input.status },
    ip: input.ip,
  });
}

export async function revokeStoreKey(input: {
  shop: string;
  keyId: string;
  staff?: ControlStaff;
  actor?: string;
  ip?: string | null;
}): Promise<void> {
  const row = await loadOwnedKey(input.shop, input.keyId);
  if (row.status === "revoked") return;
  await prisma.anthropicStoreKey.update({
    where: { id: row.id },
    data: { status: "revoked", revokedAt: new Date() },
  });
  await writeAudit({
    staff: input.staff,
    actorId: input.staff?.id ?? input.shop,
    actor: input.actor,
    action: "anthropic_key_revoke",
    shop: input.shop,
    oldValue: { id: row.id, status: row.status, keyPrefix: row.keyPrefix },
    newValue: { id: row.id, status: "revoked" },
    ip: input.ip,
  });
}

export async function rotateStoreKey(input: {
  shop: string;
  keyId: string;
  staff?: ControlStaff;
  actor?: string;
  ip?: string | null;
}): Promise<{ key: StoreKeyView; plaintext: string }> {
  const row = await loadOwnedKey(input.shop, input.keyId);
  if (row.status === "revoked") throw new Error("Revoked keys cannot be rotated");
  await prisma.anthropicStoreKey.update({
    where: { id: row.id },
    data: { status: "revoked", revokedAt: new Date() },
  });
  const created = await createStoreKey({
    shop: input.shop,
    name: row.name,
    monthlyLimit: row.monthlyLimit,
    dailyLimit: row.dailyLimit,
    staff: input.staff,
    actor: input.actor,
    ip: input.ip,
  });
  await prisma.anthropicStoreKey.update({
    where: { id: created.key.id },
    data: { rotatedFromId: row.id },
  });
  await writeAudit({
    staff: input.staff,
    actorId: input.staff?.id ?? input.shop,
    actor: input.actor,
    action: "anthropic_key_rotate",
    shop: input.shop,
    oldValue: { id: row.id, keyPrefix: row.keyPrefix },
    newValue: { id: created.key.id, keyPrefix: created.key.keyPrefix },
    ip: input.ip,
  });
  return created;
}

export async function authenticateStoreKey(plaintext: string): Promise<{
  shop: string;
  keyId: string;
  monthlyLimit: number | null;
  dailyLimit: number | null;
}> {
  if (!looksLikeStoreKey(plaintext)) {
    throw new AnthropicKeyError("Invalid API key", "invalid_api_key", 401);
  }
  const hash = hashAnthropicKey(plaintext);
  const row = await prisma.anthropicStoreKey.findUnique({ where: { keyHash: hash } });
  if (!row) {
    throw new AnthropicKeyError("Invalid API key", "invalid_api_key", 401);
  }
  if (row.status === "revoked") {
    throw new AnthropicKeyError("This API key has been revoked", "revoked_api_key", 401);
  }
  if (row.status !== "active") {
    throw new AnthropicKeyError("This API key is disabled", "disabled_api_key", 403);
  }
  return {
    shop: row.shop,
    keyId: row.id,
    monthlyLimit: row.monthlyLimit,
    dailyLimit: row.dailyLimit,
  };
}

export async function consumeAiUsage(input: {
  shop: string;
  keyId?: string | null;
  count?: number;
  costCents?: number;
}): Promise<void> {
  const count = input.count ?? 1;
  const costCents = input.costCents ?? 0;
  if (count <= 0) return;
  const plan = await planLimitsForShop(input.shop);
  const month = currentPeriod();
  const day = currentDay();
  const key = input.keyId
    ? await prisma.anthropicStoreKey.findFirst({
        where: { id: input.keyId, shop: input.shop },
      })
    : null;
  if (input.keyId && !key) {
    throw new AnthropicKeyError("API key not found for this store", "invalid_api_key", 401);
  }

  const reserved = await prisma.$transaction(async (tx) => {
    const monthlyOk = await incrementStoreUsage(tx, input.shop, month, count, costCents, plan.monthly);
    if (!monthlyOk) return { ok: false as const, window: "month" as const, scope: "store" as const };
    const dailyOk = await incrementStoreUsage(tx, input.shop, day, count, costCents, plan.daily);
    if (!dailyOk) {
      await incrementStoreUsage(tx, input.shop, month, -count, -costCents, null);
      return { ok: false as const, window: "day" as const, scope: "store" as const };
    }
    if (key) {
      const keyMonthOk = await incrementKeyUsage(
        tx,
        input.shop,
        key.id,
        month,
        "month",
        count,
        costCents,
        key.monthlyLimit,
      );
      if (!keyMonthOk) {
        await incrementStoreUsage(tx, input.shop, month, -count, -costCents, null);
        await incrementStoreUsage(tx, input.shop, day, -count, -costCents, null);
        return { ok: false as const, window: "month" as const, scope: "key" as const };
      }
      const keyDayOk = await incrementKeyUsage(
        tx,
        input.shop,
        key.id,
        day,
        "day",
        count,
        costCents,
        key.dailyLimit,
      );
      if (!keyDayOk) {
        await incrementStoreUsage(tx, input.shop, month, -count, -costCents, null);
        await incrementStoreUsage(tx, input.shop, day, -count, -costCents, null);
        await incrementKeyUsage(tx, input.shop, key.id, month, "month", -count, -costCents, null);
        return { ok: false as const, window: "day" as const, scope: "key" as const };
      }
      await tx.anthropicStoreKey.update({
        where: { id: key.id },
        data: { lastUsedAt: new Date() },
      });
    }
    return { ok: true as const };
  });

  if (reserved.ok) return;
  const snapshot = await aiAllowanceSnapshot(input.shop);
  if (reserved.scope === "key") {
    throw new QuotaExceededError(
      `This API key has reached its ${reserved.window === "day" ? "daily" : "monthly"} AI allowance.`,
      reserved.window,
      0,
      reserved.window === "day" ? snapshot.dailyResetsAt : snapshot.monthlyResetsAt,
    );
  }
  if (reserved.window === "day") {
    throw new QuotaExceededError(
      snapshot.dailyLimit == null
        ? "This store has reached its daily AI allowance."
        : `This store has used its ${snapshot.dailyLimit} daily AI requests. Allowance resets at ${snapshot.dailyResetsAt}.`,
      "day",
      snapshot.dailyRemaining ?? 0,
      snapshot.dailyResetsAt,
    );
  }
  throw new QuotaExceededError(
    snapshot.monthlyLimit == null
      ? "This store has reached its monthly AI allowance."
      : `This store has used its ${snapshot.monthlyLimit} monthly AI requests. Allowance resets at ${snapshot.monthlyResetsAt}.`,
    "month",
    snapshot.monthlyRemaining ?? 0,
    snapshot.monthlyResetsAt,
  );
}

export async function refundAiUsage(input: {
  shop: string;
  keyId?: string | null;
  count?: number;
  costCents?: number;
}): Promise<void> {
  const count = input.count ?? 1;
  const costCents = input.costCents ?? 0;
  const month = currentPeriod();
  const day = currentDay();
  await prisma.$transaction(async (tx) => {
    await incrementStoreUsage(tx, input.shop, month, -count, -costCents, null);
    await incrementStoreUsage(tx, input.shop, day, -count, -costCents, null);
    if (input.keyId) {
      await incrementKeyUsage(tx, input.shop, input.keyId, month, "month", -count, -costCents, null);
      await incrementKeyUsage(tx, input.shop, input.keyId, day, "day", -count, -costCents, null);
    }
  });
}

async function incrementStoreUsage(
  tx: UsageTx,
  shop: string,
  period: string,
  count: number,
  costCents: number,
  limit: number | null,
): Promise<boolean> {
  if (count === 0 && costCents === 0) return true;
  if (count > 0 && limit != null && limit < count) return false;
  const id = newId();
  if (limit == null || count < 0) {
    const affected = await tx.$executeRaw`
      INSERT INTO "UsageCounter" ("id", "shop", "period", "key", "count", "costCents")
      VALUES (${id}, ${shop}, ${period}, ${AI_USAGE_KEY}, ${Math.max(count, 0)}, ${Math.max(costCents, 0)})
      ON CONFLICT("shop", "period", "key") DO UPDATE SET
        "count" = MAX("UsageCounter"."count" + ${count}, 0),
        "costCents" = MAX("UsageCounter"."costCents" + ${costCents}, 0)
    `;
    return affected > 0;
  }
  const affected = await tx.$executeRaw`
    INSERT INTO "UsageCounter" ("id", "shop", "period", "key", "count", "costCents")
    SELECT ${id}, ${shop}, ${period}, ${AI_USAGE_KEY}, ${count}, ${costCents}
    WHERE ${count} <= ${limit}
    ON CONFLICT("shop", "period", "key") DO UPDATE SET
      "count" = "UsageCounter"."count" + ${count},
      "costCents" = "UsageCounter"."costCents" + ${costCents}
    WHERE "UsageCounter"."count" + ${count} <= ${limit}
  `;
  return affected > 0;
}

async function incrementKeyUsage(
  tx: UsageTx,
  shop: string,
  keyId: string,
  period: string,
  window: "day" | "month",
  count: number,
  costCents: number,
  limit: number | null,
): Promise<boolean> {
  if (count === 0 && costCents === 0) return true;
  if (count > 0 && limit != null && limit < count) return false;
  const id = newId();
  if (limit == null || count < 0) {
    const affected = await tx.$executeRaw`
      INSERT INTO "AnthropicKeyUsage" ("id", "shop", "keyId", "period", "window", "count", "costCents")
      VALUES (${id}, ${shop}, ${keyId}, ${period}, ${window}, ${Math.max(count, 0)}, ${Math.max(costCents, 0)})
      ON CONFLICT("keyId", "period", "window") DO UPDATE SET
        "count" = MAX("AnthropicKeyUsage"."count" + ${count}, 0),
        "costCents" = MAX("AnthropicKeyUsage"."costCents" + ${costCents}, 0)
    `;
    return affected > 0;
  }
  const affected = await tx.$executeRaw`
    INSERT INTO "AnthropicKeyUsage" ("id", "shop", "keyId", "period", "window", "count", "costCents")
    SELECT ${id}, ${shop}, ${keyId}, ${period}, ${window}, ${count}, ${costCents}
    WHERE ${count} <= ${limit}
    ON CONFLICT("keyId", "period", "window") DO UPDATE SET
      "count" = "AnthropicKeyUsage"."count" + ${count},
      "costCents" = "AnthropicKeyUsage"."costCents" + ${costCents}
    WHERE "AnthropicKeyUsage"."count" + ${count} <= ${limit}
  `;
  return affected > 0;
}

export function parseKeyLimits(form: FormData): {
  monthlyLimit: number | null;
  dailyLimit: number | null;
} {
  return {
    monthlyLimit: optionalLimit(form.get("monthlyLimit")),
    dailyLimit: optionalLimit(form.get("dailyLimit")),
  };
}

export function masterAnthropicKey(): string | null {
  const value = process.env.ANTHROPIC_API_KEY?.trim();
  return value ? value : null;
}
