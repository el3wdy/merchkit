#!/usr/bin/env node
/**
 * Copy one shop's catalog from production SQLite into local prisma/dev.sqlite.
 *
 * Use this to inspect and re-score related products locally before pushing
 * engine changes. Never copies Session access tokens. Publish and webhook
 * processing are turned off on the local copy so a Rebuild cannot write
 * metafields to the live shop.
 *
 * --mirror also copies Control settings, plans, staff/roles, every store
 * account, and ANTHROPIC_API_KEY when local .env does not already have one.
 * Pass a shop to include that catalog; omit the shop for Control-only.
 *
 * Usage:
 *   node scripts/pull-shop-db.mjs --list
 *   node scripts/pull-shop-db.mjs --mirror
 *   node scripts/pull-shop-db.mjs <shop>
 *   node scripts/pull-shop-db.mjs <shop> --mirror
 *   node scripts/pull-shop-db.mjs <shop> --with-ops
 *   node scripts/pull-shop-db.mjs <shop> --from prisma/.pull-source.sqlite
 *   node scripts/pull-shop-db.mjs <shop> --dry-run
 *
 * SSH defaults match scripts/deploy-live.sh (SSH_KEY, SSH_HOST, SSH_PORT).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCAL_DB = path.join(ROOT, "prisma", "dev.sqlite");
const SOURCE_DB = path.join(ROOT, "prisma", ".pull-source.sqlite");
const CONTROL_DB = path.join(ROOT, "prisma", ".pull-control.sqlite");
const REMOTE_DB = "~/apps/merchkit/prisma/dev.sqlite";
const REMOTE_BACKUP = "/tmp/merchkit-shop-pull.sqlite";
const REMOTE_CONTROL = "/tmp/merchkit-control-pull.sqlite";
const REMOTE_GZ = `${REMOTE_BACKUP}.gz`;
const REMOTE_CONTROL_GZ = `${REMOTE_CONTROL}.gz`;
const SOURCE_GZ = `${SOURCE_DB}.gz`;
const CONTROL_GZ = `${CONTROL_DB}.gz`;

const SSH_KEY = process.env.SSH_KEY || path.join(process.env.HOME ?? "", ".ssh/kit_servspacelinkus");
const SSH_HOST = process.env.SSH_HOST || "kit@serv.spacelink.us";
const SSH_PORT = process.env.SSH_PORT || "22";

const CATALOG_MODELS = [
  "shopSetting",
  "shopAccount",
  "shopSyncState",
  "productRecord",
  "collectionRecord",
  "productAttribute",
  "relationship",
  "merchantSignal",
  "managedMetafield",
  "featureOverride",
  "anthropicStoreKey",
  "anthropicKeyUsage",
];

const PRODUCT_MODELS = [
  "productRecord",
  "collectionRecord",
  "productAttribute",
  "relationship",
  "merchantSignal",
  "managedMetafield",
];

const OPS_MODELS = [
  "jobRun",
  "webhookEvent",
  "activityEvent",
  "internalNote",
  "alert",
  "usageCounter",
  "auditLog",
];

const BATCH_SIZES = {
  productRecord: 8,
  webhookEvent: 8,
  jobRun: 20,
  relationship: 50,
  productAttribute: 80,
  activityEvent: 50,
};

function parseArgs(argv) {
  const flags = new Set();
  const positional = [];
  let from = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") return { help: true };
    if (arg === "--from") {
      from = argv[i + 1];
      if (!from || from.startsWith("-")) {
        fail("--from requires a sqlite file path");
      }
      i += 1;
      continue;
    }
    if (arg.startsWith("--")) flags.add(arg);
    else positional.push(arg);
  }
  return {
    help: false,
    list: flags.has("--list"),
    withOps: flags.has("--with-ops"),
    mirror: flags.has("--mirror"),
    dryRun: flags.has("--dry-run"),
    keepPublish: flags.has("--keep-publish"),
    shopQuery: positional[0] ?? null,
    from,
  };
}

function usage() {
  console.log(`Copy one production shop into local prisma/dev.sqlite.

Usage:
  node scripts/pull-shop-db.mjs --list
  node scripts/pull-shop-db.mjs --mirror
  node scripts/pull-shop-db.mjs <shop>
  node scripts/pull-shop-db.mjs <shop> --mirror
  node scripts/pull-shop-db.mjs <shop> --with-ops
  node scripts/pull-shop-db.mjs <shop> --from prisma/.pull-source.sqlite
  node scripts/pull-shop-db.mjs <shop> --dry-run

Options:
  --list           List shops on production (no download)
  --mirror         Copy Control settings, plans, staff/roles, all store
                   accounts, shop usage, and ANTHROPIC_API_KEY if local .env
                   does not already have one. Catalog is included only when
                   <shop> is passed.
  --with-ops       Also copy jobs, webhooks, activity, alerts, usage
  --from <file>    Reuse a previous production snapshot (skip SSH)
  --keep-publish   Leave publishEnabled as it is on production (unsafe)
  --dry-run        Show counts only; do not write the local database

<shop> can be a full myshopify domain or a unique prefix (e.g. gulfstore).

Session tokens and Shopify app secrets are never copied. Local publish +
webhooks are disabled unless you pass --keep-publish. Local Control login
owner@merchkit.local is kept if that email is not on production.
`);
}

function fail(message, extra) {
  console.error(message);
  if (extra) console.error(extra);
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    ...options,
  });
  if (result.status !== 0) {
    fail(
      `${command} ${args.join(" ")} failed`,
      `${result.stderr || result.stdout || result.error?.message || ""}`.trim(),
    );
  }
  return result;
}

function ssh(script) {
  return run(
    "ssh",
    ["-p", SSH_PORT, "-i", SSH_KEY, "-o", "BatchMode=yes", SSH_HOST, "bash", "-s"],
    { input: script, cwd: ROOT },
  );
}

function sqliteUrl(filePath) {
  return `file:${path.resolve(filePath)}`;
}

function clientFor(filePath) {
  return new PrismaClient({
    datasources: { db: { url: sqliteUrl(filePath) } },
  });
}

function ensureLocalDb() {
  mkdirSync(path.dirname(LOCAL_DB), { recursive: true });
  if (existsSync(LOCAL_DB)) return;
  console.log("Local prisma/dev.sqlite missing — running migrations…");
  run("npx", ["prisma", "migrate", "deploy"], { cwd: ROOT, stdio: "inherit" });
}

function remoteListShops() {
  const result = ssh(`python3 - <<'PY'
import json, os, sqlite3
path = os.path.expanduser("${REMOTE_DB}")
con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
shops = set()
for table in ("ShopAccount", "ProductRecord", "ShopSetting"):
    try:
        shops.update(row[0] for row in con.execute(f"SELECT DISTINCT shop FROM {table}") if row[0])
    except sqlite3.OperationalError:
        pass
rows = []
for shop in sorted(shops):
    name_row = con.execute("SELECT name FROM ShopAccount WHERE shop = ?", (shop,)).fetchone()
    products = con.execute("SELECT COUNT(*) FROM ProductRecord WHERE shop = ?", (shop,)).fetchone()[0]
    relationships = con.execute("SELECT COUNT(*) FROM Relationship WHERE shop = ?", (shop,)).fetchone()[0]
    rows.append({
        "shop": shop,
        "name": name_row[0] if name_row else "",
        "products": products,
        "relationships": relationships,
    })
print(json.dumps(rows))
PY`);
  try {
    return JSON.parse(result.stdout.trim().split("\n").at(-1) ?? "[]");
  } catch {
    fail("Could not parse shop list from production", result.stdout);
  }
}

function shopKey(value) {
  return value.trim().toLowerCase().replace(/\.myshopify\.com$/, "");
}

function resolveShop(query, shops) {
  const needle = shopKey(query);
  const exact = shops.filter(
    (row) => shopKey(row.shop) === needle || shopKey(row.name) === needle,
  );
  if (exact.length === 1) return exact[0];
  const matches = shops.filter(
    (row) => shopKey(row.shop).includes(needle) || shopKey(row.name).includes(needle),
  );
  if (matches.length === 1) return matches[0];
  if (matches.length === 0) {
    console.error(`No shop matched "${query}". Clients on this database:\n`);
    printShopTable(shops);
    console.error(`\nRetry with a shop domain from the list, e.g. npm run db:pull-shop -- ${shops[0]?.shop ?? "example.myshopify.com"}`);
    process.exit(1);
  }
  console.error(`Ambiguous shop "${query}". Matches:\n`);
  printShopTable(matches);
  console.error("\nRetry with the full myshopify domain.");
  process.exit(1);
}

function downloadProductionSnapshot() {
  if (!existsSync(SSH_KEY)) {
    fail(`SSH key not found: ${SSH_KEY}`);
  }
  console.log(`==> snapshot ${SSH_HOST}:${REMOTE_DB}`);
  const backup = ssh(`python3 - <<'PY'
import os, sqlite3
src_path = os.path.expanduser("${REMOTE_DB}")
dst_path = "${REMOTE_BACKUP}"
if os.path.exists(dst_path):
    os.remove(dst_path)
src = sqlite3.connect(src_path)
dst = sqlite3.connect(dst_path)
src.backup(dst)
src.close()
dst.close()
print(os.path.getsize(dst_path))
PY`);
  const rawBytes = Number((backup.stdout.trim().split("\n").at(-1) ?? "0").trim());
  fetchRemoteSqlite(REMOTE_BACKUP, REMOTE_GZ, SOURCE_DB, SOURCE_GZ, rawBytes);
}

function downloadControlSnapshot() {
  if (!existsSync(SSH_KEY)) {
    fail(`SSH key not found: ${SSH_KEY}`);
  }
  console.log(`==> control snapshot ${SSH_HOST}:${REMOTE_DB}`);
  const backup = ssh(`python3 - <<'PY'
import os, sqlite3
src_path = os.path.expanduser("${REMOTE_DB}")
dst_path = "${REMOTE_CONTROL}"
tables = (
    "Plan", "PlatformConfig", "Role", "StaffUser",
    "ShopAccount", "ShopSetting", "FeatureOverride", "ShopSyncState", "UsageCounter",
    "AnthropicStoreKey", "AnthropicKeyUsage",
)
if os.path.exists(dst_path):
    os.remove(dst_path)
src = sqlite3.connect(f"file:{src_path}?mode=ro", uri=True)
dst = sqlite3.connect(dst_path)
for table in tables:
    row = src.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name=?",
        (table,),
    ).fetchone()
    if not row or not row[0]:
        continue
    dst.execute(row[0])
    cols = [info[1] for info in src.execute(f'PRAGMA table_info("{table}")')]
    quoted = ",".join(f'"{col}"' for col in cols)
    placeholders = ",".join("?" * len(cols))
    rows = list(src.execute(f'SELECT {quoted} FROM "{table}"'))
    if rows:
        dst.executemany(
            f'INSERT INTO "{table}" ({quoted}) VALUES ({placeholders})',
            rows,
        )
dst.commit()
src.close()
dst.close()
print(os.path.getsize(dst_path))
PY`);
  const rawBytes = Number((backup.stdout.trim().split("\n").at(-1) ?? "0").trim());
  fetchRemoteSqlite(REMOTE_CONTROL, REMOTE_CONTROL_GZ, CONTROL_DB, CONTROL_GZ, rawBytes);
}

function fetchRemoteSqlite(remotePath, remoteGz, localPath, localGz, rawBytes) {
  console.log(`==> gzip snapshot (${formatBytes(rawBytes)})`);
  ssh(`gzip -1 -f "${remotePath}" && ls -l "${remoteGz}"`);
  mkdirSync(path.dirname(localPath), { recursive: true });
  console.log(`==> scp compressed snapshot`);
  run(
    "scp",
    ["-P", SSH_PORT, "-i", SSH_KEY, "-o", "BatchMode=yes", `${SSH_HOST}:${remoteGz}`, localGz],
    { cwd: ROOT, stdio: "inherit" },
  );
  ssh(`rm -f "${remotePath}" "${remoteGz}"`);
  console.log("==> decompress");
  run("gzip", ["-df", localGz], { cwd: ROOT, stdio: "inherit" });
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "unknown size";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function listFromClient(prisma) {
  const [accounts, productShops, settingShops] = await Promise.all([
    prisma.shopAccount.findMany({ select: { shop: true, name: true } }).catch(() => []),
    prisma.productRecord.groupBy({ by: ["shop"], _count: { _all: true } }).catch(() => []),
    prisma.shopSetting.findMany({ select: { shop: true } }).catch(() => []),
  ]);
  const names = new Map(accounts.map((row) => [row.shop, row.name]));
  const productCounts = new Map(productShops.map((row) => [row.shop, row._count._all]));
  const shops = new Set([
    ...accounts.map((row) => row.shop),
    ...productShops.map((row) => row.shop),
    ...settingShops.map((row) => row.shop),
  ]);
  const rows = [];
  for (const shop of [...shops].sort()) {
    const relationships = await prisma.relationship.count({ where: { shop } });
    rows.push({
      shop,
      name: names.get(shop) ?? "",
      products: productCounts.get(shop) ?? 0,
      relationships,
    });
  }
  return rows;
}

function printShopTable(shops) {
  const width = Math.max(4, ...shops.map((row) => row.shop.length));
  console.log(
    `${"shop".padEnd(width)}  ${"products".padStart(8)}  ${"rels".padStart(8)}  name`,
  );
  for (const row of shops) {
    console.log(
      `${row.shop.padEnd(width)}  ${String(row.products).padStart(8)}  ${String(row.relationships).padStart(8)}  ${row.name}`,
    );
  }
}

function sanitizeOpsRow(model, row) {
  const next = { ...row };
  if (model === "jobRun") {
    next.leaseToken = null;
    next.leaseExpiresAt = null;
    next.cancelRequested = false;
    if (next.status === "running") next.status = "paused";
  }
  if (model === "webhookEvent") {
    next.claimedAt = null;
    next.leaseToken = null;
    next.leaseExpiresAt = null;
    if (next.status === "processing") next.status = "pending";
  }
  return next;
}

async function copyModel(source, dest, model, shop, dryRun) {
  const where = { shop };
  let rows;
  try {
    rows = await source[model].findMany({ where });
  } catch (error) {
    console.log(`  ${model.padEnd(20)} skipped (${error instanceof Error ? error.message : error})`);
    return 0;
  }
  if (dryRun) {
    console.log(`  ${model.padEnd(20)} ${rows.length}`);
    return rows.length;
  }
  await dest[model].deleteMany({ where });
  const batchSize = BATCH_SIZES[model] ?? 100;
  for (let i = 0; i < rows.length; i += batchSize) {
    const chunk = rows.slice(i, i + batchSize).map((row) => sanitizeOpsRow(model, row));
    try {
      await dest[model].createMany({ data: chunk });
    } catch {
      for (const row of chunk) {
        await dest[model].create({ data: row });
      }
    }
    if (rows.length > batchSize) {
      process.stdout.write(`  ${model} ${Math.min(i + chunk.length, rows.length)}/${rows.length}\r`);
    }
  }
  if (rows.length > batchSize) process.stdout.write("\n");
  else console.log(`  ${model.padEnd(20)} ${rows.length}`);
  return rows.length;
}

function planFields(plan) {
  return {
    handle: plan.handle,
    name: plan.name,
    sortOrder: plan.sortOrder,
    monthlyPriceCents: plan.monthlyPriceCents,
    currency: plan.currency,
    trialDays: plan.trialDays,
    limitsJson: plan.limitsJson,
    featuresJson: plan.featuresJson,
    active: plan.active,
  };
}

async function copyPlans(source, dest, account, dryRun) {
  if (!account?.planId) return null;
  const plan = await source.plan.findUnique({ where: { id: account.planId } });
  if (!plan) return null;
  if (dryRun) {
    console.log(`  ${"plan".padEnd(20)} ${plan.handle}`);
    return plan.id;
  }
  const byId = await dest.plan.findUnique({ where: { id: plan.id } });
  if (byId) {
    await dest.plan.update({
      where: { id: plan.id },
      data: planFields(plan),
    });
    console.log(`  ${"plan".padEnd(20)} ${plan.handle}`);
    return plan.id;
  }
  const byHandle = await dest.plan.findUnique({ where: { handle: plan.handle } });
  if (byHandle) {
    await dest.plan.update({
      where: { id: byHandle.id },
      data: planFields(plan),
    });
    console.log(`  ${"plan".padEnd(20)} ${plan.handle} (using local id)`);
    return byHandle.id;
  }
  await dest.plan.create({ data: plan });
  console.log(`  ${"plan".padEnd(20)} ${plan.handle}`);
  return plan.id;
}

async function copyAllPlans(source, dest, dryRun) {
  const plans = await source.plan.findMany({ orderBy: { sortOrder: "asc" } });
  const idMap = new Map();
  if (dryRun) {
    console.log(`  ${"plans".padEnd(20)} ${plans.map((plan) => plan.handle).join(", ") || "none"}`);
    return idMap;
  }
  for (const plan of plans) {
    const byHandle = await dest.plan.findUnique({ where: { handle: plan.handle } });
    if (byHandle) {
      await dest.plan.update({
        where: { id: byHandle.id },
        data: planFields(plan),
      });
      idMap.set(plan.id, byHandle.id);
      continue;
    }
    const byId = await dest.plan.findUnique({ where: { id: plan.id } });
    if (byId) {
      const created = await dest.plan.create({ data: planFields(plan) });
      idMap.set(plan.id, created.id);
      continue;
    }
    await dest.plan.create({ data: plan });
    idMap.set(plan.id, plan.id);
  }
  console.log(`  ${"plans".padEnd(20)} ${plans.map((plan) => plan.handle).join(", ") || "none"}`);
  return idMap;
}

function summarizePlatformConfig(rows) {
  const platform = rows.find((row) => row.key === "platform");
  if (!platform) return;
  try {
    const parsed = JSON.parse(platform.valueJson);
    console.log(`  ${"aiProvider".padEnd(20)} ${parsed.aiProvider ?? "none"}`);
    console.log(`  ${"aiModel".padEnd(20)} ${parsed.aiModel ?? "none"}`);
    if (parsed.confidenceThreshold != null) {
      console.log(`  ${"confidence".padEnd(20)} ${parsed.confidenceThreshold}`);
    }
  } catch {
    // valueJson is opaque; skip the summary rather than dump it
  }
}

async function copyPlatformConfig(source, dest, dryRun) {
  const rows = await source.platformConfig.findMany();
  if (dryRun) {
    console.log(`  ${"platformConfig".padEnd(20)} ${rows.length}`);
    summarizePlatformConfig(rows);
    return;
  }
  for (const row of rows) {
    await dest.platformConfig.upsert({
      where: { key: row.key },
      create: { key: row.key, valueJson: row.valueJson },
      update: { valueJson: row.valueJson },
    });
  }
  console.log(`  ${"platformConfig".padEnd(20)} ${rows.length}`);
  summarizePlatformConfig(rows);
}

async function copyControlAuth(source, dest, dryRun) {
  const roles = await source.role.findMany();
  const staff = await source.staffUser.findMany();
  const roleIds = new Map();
  const staffIds = new Map();
  if (dryRun) {
    console.log(`  ${"roles".padEnd(20)} ${roles.map((role) => role.name).join(", ") || "none"}`);
    console.log(`  ${"staff".padEnd(20)} ${staff.map((user) => user.email).join(", ") || "none"}`);
    return { roleIds, staffIds };
  }
  for (const role of roles) {
    const byName = await dest.role.findUnique({ where: { name: role.name } });
    if (byName) {
      await dest.role.update({
        where: { id: byName.id },
        data: { capabilitiesJson: role.capabilitiesJson },
      });
      roleIds.set(role.id, byName.id);
      continue;
    }
    const byId = await dest.role.findUnique({ where: { id: role.id } });
    if (byId) {
      const created = await dest.role.create({
        data: { name: role.name, capabilitiesJson: role.capabilitiesJson },
      });
      roleIds.set(role.id, created.id);
      continue;
    }
    await dest.role.create({ data: role });
    roleIds.set(role.id, role.id);
  }
  for (const user of staff) {
    const roleId = roleIds.get(user.roleId);
    if (!roleId) continue;
    const fields = {
      email: user.email,
      name: user.name,
      passwordHash: user.passwordHash,
      roleId,
      active: user.active,
    };
    const byEmail = await dest.staffUser.findUnique({ where: { email: user.email } });
    if (byEmail) {
      await dest.staffUser.update({ where: { id: byEmail.id }, data: fields });
      staffIds.set(user.id, byEmail.id);
      continue;
    }
    const byId = await dest.staffUser.findUnique({ where: { id: user.id } });
    if (byId) {
      const created = await dest.staffUser.create({ data: fields });
      staffIds.set(user.id, created.id);
      continue;
    }
    await dest.staffUser.create({ data: { ...user, roleId } });
    staffIds.set(user.id, user.id);
  }
  console.log(`  ${"roles".padEnd(20)} ${roles.map((role) => role.name).join(", ") || "none"}`);
  console.log(`  ${"staff".padEnd(20)} ${staff.length}`);
  return { roleIds, staffIds };
}

async function copyAllShopAccounts(source, dest, planIds, staffIds, dryRun, keepPublish) {
  const rows = await source.shopAccount.findMany();
  if (dryRun) {
    console.log(`  ${"shopAccount".padEnd(20)} ${rows.length} (all stores)`);
    return;
  }
  for (const row of rows) {
    const data = {
      ...row,
      planId: row.planId ? (planIds.get(row.planId) ?? row.planId) : null,
      assignedStaffId: row.assignedStaffId
        ? (staffIds.get(row.assignedStaffId) ?? null)
        : null,
      publishEnabled: keepPublish ? row.publishEnabled : false,
      webhookProcessingEnabled: keepPublish ? row.webhookProcessingEnabled : false,
    };
    const existing = await dest.shopAccount.findUnique({ where: { shop: row.shop } });
    if (existing) {
      const { shop: _shop, id: _id, ...update } = data;
      await dest.shopAccount.update({ where: { shop: row.shop }, data: update });
      continue;
    }
    const byId = row.id
      ? await dest.shopAccount.findFirst({ where: { id: row.id } })
      : null;
    if (byId) {
      const { id: _id, ...rest } = data;
      await dest.shopAccount.create({ data: rest });
    } else {
      await dest.shopAccount.create({ data });
    }
  }
  console.log(`  ${"shopAccount".padEnd(20)} ${rows.length} (all stores)`);
}

async function copyAllShopSettings(source, dest, dryRun) {
  const rows = await source.shopSetting.findMany();
  if (dryRun) {
    console.log(`  ${"shopSetting".padEnd(20)} ${rows.length} (all stores)`);
    return;
  }
  for (const row of rows) {
    await dest.shopSetting.upsert({
      where: { shop: row.shop },
      create: { shop: row.shop, data: row.data },
      update: { data: row.data },
    });
  }
  console.log(`  ${"shopSetting".padEnd(20)} ${rows.length} (all stores)`);
}

async function copyAllFeatureOverrides(source, dest, dryRun) {
  const rows = await source.featureOverride.findMany();
  if (dryRun) {
    console.log(`  ${"featureOverride".padEnd(20)} ${rows.length} (all stores)`);
    return;
  }
  for (const row of rows) {
    const existing = await dest.featureOverride.findUnique({
      where: { shop_featureKey: { shop: row.shop, featureKey: row.featureKey } },
    });
    if (existing) {
      await dest.featureOverride.update({
        where: { id: existing.id },
        data: { mode: row.mode },
      });
      continue;
    }
    const byId = await dest.featureOverride.findUnique({ where: { id: row.id } });
    if (byId) {
      await dest.featureOverride.create({
        data: { shop: row.shop, featureKey: row.featureKey, mode: row.mode },
      });
    } else {
      await dest.featureOverride.create({ data: row });
    }
  }
  console.log(`  ${"featureOverride".padEnd(20)} ${rows.length} (all stores)`);
}

async function copyAllShopSyncState(source, dest, dryRun) {
  const rows = await source.shopSyncState.findMany();
  if (dryRun) {
    console.log(`  ${"shopSyncState".padEnd(20)} ${rows.length} (all stores)`);
    return;
  }
  for (const row of rows) {
    await dest.shopSyncState.upsert({
      where: { shop: row.shop },
      create: row,
      update: Object.fromEntries(
        Object.entries(row).filter(([key]) => key !== "shop"),
      ),
    });
  }
  console.log(`  ${"shopSyncState".padEnd(20)} ${rows.length} (all stores)`);
}

async function copyAllUsageCounters(source, dest, dryRun) {
  const rows = await source.usageCounter.findMany();
  if (dryRun) {
    console.log(`  ${"usageCounter".padEnd(20)} ${rows.length} (all stores)`);
    return;
  }
  for (const row of rows) {
    const existing = await dest.usageCounter.findUnique({
      where: { shop_period_key: { shop: row.shop, period: row.period, key: row.key } },
    });
    if (existing) {
      await dest.usageCounter.update({
        where: { id: existing.id },
        data: { count: row.count, costCents: row.costCents },
      });
      continue;
    }
    const byId = await dest.usageCounter.findUnique({ where: { id: row.id } });
    if (byId) {
      await dest.usageCounter.create({
        data: {
          shop: row.shop,
          period: row.period,
          key: row.key,
          count: row.count,
          costCents: row.costCents,
        },
      });
    } else {
      await dest.usageCounter.create({ data: row });
    }
  }
  console.log(`  ${"usageCounter".padEnd(20)} ${rows.length} (all stores)`);
}

async function copyAllAnthropicKeys(source, dest, dryRun) {
  let keys;
  let usage;
  try {
    keys = await source.anthropicStoreKey.findMany();
    usage = await source.anthropicKeyUsage.findMany();
  } catch {
    console.log(`  ${"anthropicStoreKey".padEnd(20)} skipped (source has no table)`);
    return;
  }
  if (dryRun) {
    console.log(`  ${"anthropicStoreKey".padEnd(20)} ${keys.length} (all stores)`);
    console.log(`  ${"anthropicKeyUsage".padEnd(20)} ${usage.length} (all stores)`);
    return;
  }
  await dest.anthropicKeyUsage.deleteMany();
  await dest.anthropicStoreKey.deleteMany();
  if (keys.length) await dest.anthropicStoreKey.createMany({ data: keys });
  if (usage.length) await dest.anthropicKeyUsage.createMany({ data: usage });
  console.log(`  ${"anthropicStoreKey".padEnd(20)} ${keys.length} (all stores)`);
  console.log(`  ${"anthropicKeyUsage".padEnd(20)} ${usage.length} (all stores)`);
}

async function copyControlBundle(source, dest, dryRun, keepPublish) {
  const planIds = await copyAllPlans(source, dest, dryRun);
  await copyPlatformConfig(source, dest, dryRun);
  const { staffIds } = await copyControlAuth(source, dest, dryRun);
  await copyAllShopAccounts(source, dest, planIds, staffIds, dryRun, keepPublish);
  await copyAllShopSettings(source, dest, dryRun);
  await copyAllFeatureOverrides(source, dest, dryRun);
  await copyAllShopSyncState(source, dest, dryRun);
  await copyAllUsageCounters(source, dest, dryRun);
  await copyAllAnthropicKeys(source, dest, dryRun);
  return { planIds, staffIds };
}

function localEnvHasValue(text, name) {
  const match = text.match(new RegExp(`^${name}=(.*)$`, "m"));
  if (!match) return false;
  const value = match[1].trim().replace(/^["']|["']$/g, "");
  return value.length > 0;
}

function mergeRemoteEnvKeys() {
  if (!existsSync(SSH_KEY)) {
    console.log("  ANTHROPIC_API_KEY     skipped (no SSH key)");
    return;
  }
  const result = spawnSync(
    "ssh",
    ["-p", SSH_PORT, "-i", SSH_KEY, "-o", "BatchMode=yes", SSH_HOST, "bash", "-s"],
    {
      encoding: "utf8",
      cwd: ROOT,
      input: `grep -E '^ANTHROPIC_API_KEY=' "$HOME/apps/merchkit/.env" || true\n`,
    },
  );
  if (result.status !== 0) {
    console.log("  ANTHROPIC_API_KEY     skipped (SSH failed)");
    return;
  }
  const line = (result.stdout || "")
    .split("\n")
    .map((row) => row.trim())
    .find((row) => row.startsWith("ANTHROPIC_API_KEY="));
  if (!line) {
    console.log("  ANTHROPIC_API_KEY     (not set on production)");
    return;
  }
  const value = line.slice("ANTHROPIC_API_KEY=".length).trim().replace(/^["']|["']$/g, "");
  if (!value) {
    console.log("  ANTHROPIC_API_KEY     (empty on production)");
    return;
  }
  const localEnv = path.join(ROOT, ".env");
  let text = existsSync(localEnv) ? readFileSync(localEnv, "utf8") : "";
  if (localEnvHasValue(text, "ANTHROPIC_API_KEY")) {
    console.log("  ANTHROPIC_API_KEY     kept local");
    return;
  }
  const assignment = `ANTHROPIC_API_KEY=${value}`;
  if (/^ANTHROPIC_API_KEY=/m.test(text)) {
    text = text.replace(/^ANTHROPIC_API_KEY=.*$/m, assignment);
  } else {
    text = `${text}${text && !text.endsWith("\n") ? "\n" : ""}${assignment}\n`;
  }
  writeFileSync(localEnv, text);
  console.log("  ANTHROPIC_API_KEY     copied from production");
}

async function disableLocalPublish(dest, shop) {
  await dest.shopAccount.updateMany({
    where: shop ? { shop } : {},
    data: { publishEnabled: false, webhookProcessingEnabled: false },
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    usage();
    return;
  }

  process.chdir(ROOT);

  const controlOnly = args.mirror && !args.shopQuery && !args.list;
  if (!args.shopQuery && !args.list && !args.mirror) {
    usage();
    process.exit(1);
  }

  let selected = null;
  let sourcePath = args.from
    ? path.resolve(ROOT, args.from)
    : controlOnly
      ? CONTROL_DB
      : SOURCE_DB;

  if (!args.from) {
    if (!existsSync(SSH_KEY)) fail(`SSH key not found: ${SSH_KEY}`);
    if (args.list || args.shopQuery) {
      const remoteShops = remoteListShops();
      if (!remoteShops.length) fail("No shops found on production.");
      if (args.list) {
        printShopTable(remoteShops);
        return;
      }
      selected = resolveShop(args.shopQuery, remoteShops);
      console.log(`==> ${selected.shop}  ${selected.name}  products=${selected.products}  relationships=${selected.relationships}`);
      downloadProductionSnapshot();
      sourcePath = SOURCE_DB;
    } else {
      downloadControlSnapshot();
      sourcePath = CONTROL_DB;
    }
  } else if (!existsSync(sourcePath)) {
    fail(`Snapshot not found: ${sourcePath}`);
  }

  const source = clientFor(sourcePath);
  try {
    const shops = await listFromClient(source);
    if (args.list) {
      printShopTable(shops);
      return;
    }

    let shop = null;
    if (args.shopQuery) {
      selected = selected ?? resolveShop(args.shopQuery, shops);
      shop = selected.shop;
      if (!shops.some((row) => row.shop === shop)) {
        console.error(`Snapshot does not contain ${shop}. Clients in the file:\n`);
        printShopTable(shops);
        process.exit(1);
      }
      console.log(`==> copying ${shop}  products=${selected.products}  relationships=${selected.relationships}`);
    } else {
      console.log("==> copying Control settings, plans, staff, and store accounts");
    }

    if (!args.dryRun) ensureLocalDb();
    const dest = args.dryRun ? null : clientFor(LOCAL_DB);
    try {
      const account = shop
        ? await source.shopAccount.findUnique({ where: { shop } })
        : null;
      if (args.dryRun) console.log("Would copy:");
      else console.log("Copying into local prisma/dev.sqlite:");
      let localPlanId = null;
      if (args.mirror) {
        const { planIds } = await copyControlBundle(
          source,
          dest,
          args.dryRun,
          args.keepPublish,
        );
        if (account?.planId) localPlanId = planIds.get(account.planId) ?? account.planId;
      } else if (shop) {
        localPlanId = await copyPlans(source, dest, account, args.dryRun);
      }

      if (shop) {
        const models = args.mirror
          ? [...PRODUCT_MODELS, ...(args.withOps ? OPS_MODELS : [])]
          : [...CATALOG_MODELS, ...(args.withOps ? OPS_MODELS : [])];
        for (const model of models) {
          await copyModel(source, dest, model, shop, args.dryRun);
        }
        if (!args.dryRun && localPlanId && account?.planId && localPlanId !== account.planId) {
          await dest.shopAccount.updateMany({
            where: { shop },
            data: { planId: localPlanId },
          });
        }
      }

      if (!args.dryRun && args.mirror) {
        mergeRemoteEnvKeys();
      } else if (args.dryRun && args.mirror) {
        console.log("  ANTHROPIC_API_KEY     (copy if local .env is missing it)");
      }
      if (!args.dryRun && !args.keepPublish) {
        await disableLocalPublish(dest, shop);
        console.log("  publishEnabled       off (local only)");
        console.log("  webhookProcessing    off (local only)");
      }
    } finally {
      if (dest) await dest.$disconnect();
    }

    if (args.dryRun) {
      console.log("Dry run complete. Re-run without --dry-run to write the local database.");
      return;
    }

    console.log(`
Done.${shop ? ` Local copy of ${shop} is in prisma/dev.sqlite.` : " Control data is in prisma/dev.sqlite."}
Session tokens and Shopify app secrets were not copied.
${args.mirror ? "Control settings, plans, staff, and store accounts match production.\n" : ""}
Inspect:
  npm run dev
  open /control  (login owner@merchkit.local / merchkit-control, or a production staff email)
${shop ? `
Re-score without publishing to Shopify:
  npm run db:rebuild-shop -- ${shop}

Do not run a merchant Rebuild against this shop unless you intend to
publish — and even then, local publish is disabled unless you passed
--keep-publish.
` : ""}`);
  } finally {
    await source.$disconnect();
  }
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
