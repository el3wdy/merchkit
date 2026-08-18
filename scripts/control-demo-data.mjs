/**
 * Seeds the LOCAL dev sqlite with representative merchant data so the control
 * console's populated states (index tables, badges, filters, detail pages) can
 * be reviewed. Local QA only — never run against a real database.
 *
 * Usage: node scripts/control-demo-data.mjs
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const hoursAgo = (hours) => new Date(Date.now() - hours * 3600_000);

const STORES = [
  {
    shop: "northline-supply.myshopify.com",
    name: "Northline Supply",
    email: "ops@northline.example",
    ownerName: "R. Halvorsen",
    country: "CA",
    currency: "CAD",
    subscriptionStatus: "active",
    serviceStatus: "active",
    planHandle: "growth",
    lastActivityAt: hoursAgo(2),
  },
  {
    shop: "atlas-outfitters.myshopify.com",
    name: "Atlas Outfitters",
    email: "hello@atlasoutfitters.example",
    ownerName: "M. Okonkwo",
    country: "US",
    currency: "USD",
    subscriptionStatus: "trial",
    serviceStatus: "active",
    planHandle: "starter",
    trialEndsAt: new Date(Date.now() + 6 * 86400_000),
    lastActivityAt: hoursAgo(9),
  },
  {
    shop: "harbour-ceramics.myshopify.com",
    name: "Harbour Ceramics",
    email: "studio@harbourceramics.example",
    ownerName: "J. Aalto",
    country: "GB",
    currency: "GBP",
    subscriptionStatus: "past_due",
    serviceStatus: "paused",
    planHandle: "growth",
    lastActivityAt: hoursAgo(72),
  },
  {
    shop: "verde-market.myshopify.com",
    name: "Verde Market",
    email: "team@verdemarket.example",
    ownerName: "L. Rossi",
    country: "IT",
    currency: "EUR",
    subscriptionStatus: "suspended",
    serviceStatus: "suspended",
    planHandle: "starter",
    lastActivityAt: hoursAgo(240),
  },
  {
    shop: "kestrel-audio.myshopify.com",
    name: "Kestrel Audio",
    email: "support@kestrelaudio.example",
    ownerName: "P. Nakamura",
    country: "AU",
    currency: "AUD",
    subscriptionStatus: "active",
    serviceStatus: "maintenance",
    planHandle: "scale",
    lastActivityAt: hoursAgo(18),
  },
  {
    shop: "old-mill-goods.myshopify.com",
    name: "Old Mill Goods",
    email: null,
    ownerName: null,
    country: "US",
    currency: "USD",
    subscriptionStatus: "cancelled",
    serviceStatus: "blocked",
    planHandle: "starter",
    uninstalledAt: hoursAgo(500),
    lastActivityAt: hoursAgo(500),
  },
];

async function main() {
  const plans = await prisma.plan.findMany();
  const planByHandle = Object.fromEntries(plans.map((plan) => [plan.handle, plan]));

  for (const store of STORES) {
    const { planHandle, ...rest } = store;
    const plan = planByHandle[planHandle] ?? plans[0];
    await prisma.shopAccount.upsert({
      where: { shop: store.shop },
      update: {},
      create: {
        ...rest,
        planId: plan?.id ?? null,
        installedAt: hoursAgo(900),
      },
    });
  }

  const [healthy, trial, degraded, suspended, maintenance] = STORES.map((s) => s.shop);

  await prisma.shopSyncState.deleteMany();
  await prisma.shopSyncState.createMany({
    data: [
      { shop: healthy, initialSyncStatus: "complete", webhookHealth: "ok", lastWebhookAt: hoursAgo(1) },
      { shop: trial, initialSyncStatus: "complete", webhookHealth: "ok", lastWebhookAt: hoursAgo(4) },
      { shop: degraded, initialSyncStatus: "complete", webhookHealth: "error", lastWebhookAt: hoursAgo(80) },
      { shop: suspended, initialSyncStatus: "pending", webhookHealth: "unknown", lastWebhookAt: null },
      { shop: maintenance, initialSyncStatus: "complete", webhookHealth: "ok", lastWebhookAt: hoursAgo(20) },
    ],
  });

  await prisma.jobRun.deleteMany();
  await prisma.jobRun.createMany({
    data: [
      {
        shop: healthy,
        featureId: "catalog-sync",
        status: "success",
        message: "Synced 412 products",
        cursor: 412,
        startedAt: hoursAgo(3),
        finishedAt: hoursAgo(2.9),
        log: "Fetched page 1\nFetched page 2\nFetched page 3\nCompleted",
      },
      {
        shop: healthy,
        featureId: "related-products",
        status: "success",
        message: "Rebuilt 412 products",
        cursor: 412,
        startedAt: hoursAgo(2.8),
        finishedAt: hoursAgo(2.5),
        log: "Scoring products\nPublishing metafields\nCompleted",
      },
      {
        shop: degraded,
        featureId: "catalog-sync",
        status: "error",
        message: "Shopify returned 429 Too Many Requests",
        cursor: 118,
        startedAt: hoursAgo(6),
        finishedAt: hoursAgo(5.9),
        log: "Fetched page 1\nFetched page 2\nThrottled, retrying\nThrottled, giving up\nERROR: 429 Too Many Requests",
      },
      {
        shop: maintenance,
        featureId: "related-products",
        status: "running",
        message: "Scoring products",
        cursor: 240,
        startedAt: hoursAgo(0.2),
        log: "Started\nScoring products",
      },
      {
        shop: trial,
        featureId: "catalog-sync",
        status: "paused",
        message: "Stopped by operator",
        cursor: 60,
        startedAt: hoursAgo(12),
        log: "Started\nStopped by operator",
      },
    ],
  });

  await prisma.webhookEvent.deleteMany();
  await prisma.webhookEvent.createMany({
    data: [
      {
        shop: healthy,
        topic: "PRODUCTS_UPDATE",
        webhookId: "wh_1001",
        resourceGid: "gid://shopify/Product/8801",
        payload: JSON.stringify({ id: 8801, title: "Trail jacket", status: "active" }),
        status: "completed",
        receivedAt: hoursAgo(1),
        processedAt: hoursAgo(0.98),
      },
      {
        shop: healthy,
        topic: "COLLECTIONS_UPDATE",
        webhookId: "wh_1002",
        resourceGid: "gid://shopify/Collection/551",
        payload: JSON.stringify({ id: 551, title: "Outerwear" }),
        status: "completed",
        receivedAt: hoursAgo(5),
        processedAt: hoursAgo(4.99),
      },
      {
        shop: degraded,
        topic: "PRODUCTS_UPDATE",
        webhookId: "wh_1003",
        resourceGid: "gid://shopify/Product/9120",
        payload: JSON.stringify({ id: 9120, title: "Glazed bowl" }),
        status: "failed",
        receivedAt: hoursAgo(80),
        error: "Timed out writing metafield after 3 attempts",
        retryCount: 3,
        changedFields: "title,tags",
      },
      {
        shop: degraded,
        topic: "PRODUCTS_DELETE",
        webhookId: "wh_1004",
        payload: JSON.stringify({ id: 9121 }),
        status: "failed",
        receivedAt: hoursAgo(79),
        error: "Store service is paused",
        retryCount: 1,
      },
      {
        shop: maintenance,
        topic: "PRODUCTS_CREATE",
        webhookId: "wh_1005",
        payload: JSON.stringify({ id: 7001, title: "Studio monitor" }),
        status: "processing",
        receivedAt: hoursAgo(0.1),
      },
      {
        shop: trial,
        topic: "APP_UNINSTALLED",
        webhookId: "wh_1006",
        payload: JSON.stringify({ shop_domain: trial }),
        status: "pending",
        receivedAt: hoursAgo(0.05),
      },
    ],
  });

  await prisma.alert.deleteMany();
  await prisma.alert.createMany({
    data: [
      {
        shop: degraded,
        type: "webhook_failures",
        severity: "critical",
        status: "open",
        message: "2 webhook events failed in the last 24 hours",
        createdAt: hoursAgo(4),
      },
      {
        shop: degraded,
        type: "subscription_past_due",
        severity: "warning",
        status: "acknowledged",
        message: "Subscription payment is past due",
        createdAt: hoursAgo(30),
        acknowledgedAt: hoursAgo(20),
        acknowledgedBy: "owner@merchkit.local",
      },
      {
        shop: suspended,
        type: "service_suspended",
        severity: "warning",
        status: "open",
        message: "Store service has been suspended for 10 days",
        createdAt: hoursAgo(48),
      },
      {
        shop: healthy,
        type: "catalog_stale",
        severity: "info",
        status: "resolved",
        message: "Catalog sync recovered",
        createdAt: hoursAgo(90),
        resolvedAt: hoursAgo(88),
      },
    ],
  });

  await prisma.activityEvent.deleteMany();
  await prisma.activityEvent.createMany({
    data: [
      { shop: healthy, type: "rebuild_completed", message: "Relationship rebuild completed", actor: null, payload: "{}", createdAt: hoursAgo(2.5) },
      { shop: trial, type: "install", message: "App installed", actor: null, payload: "{}", createdAt: hoursAgo(200) },
      { shop: degraded, type: "service_changed", message: "Service paused by owner@merchkit.local", actor: "owner@merchkit.local", payload: "{}", createdAt: hoursAgo(70) },
      { shop: suspended, type: "subscription_changed", message: "Subscription suspended", actor: "owner@merchkit.local", payload: "{}", createdAt: hoursAgo(240) },
    ],
  });

  await prisma.productRecord.deleteMany();
  await prisma.productRecord.createMany({
    data: Array.from({ length: 24 }, (_, index) => ({
      shop: index % 3 === 0 ? degraded : healthy,
      gid: `gid://shopify/Product/${9000 + index}`,
      handle: `demo-product-${index}`,
      title: `Demo product ${index}`,
      status: index % 5 === 0 ? "DRAFT" : "ACTIVE",
      snapshot: "{}",
      contentHash: `hash-${index}`,
    })),
  });

  await prisma.relationship.deleteMany();
  // Unique on (shop, sourceGid, targetGid, type) — build distinct pairs.
  const relationships = [];
  const healthyProductNumbers = Array.from({ length: 24 }, (_, index) => index)
    .filter((index) => index % 3 !== 0)
    .slice(0, 12);
  for (let source = 0; source < healthyProductNumbers.length; source += 1) {
    for (let offset = 1; offset <= 3; offset += 1) {
      const target = (source + offset) % healthyProductNumbers.length;
      if (target === source) continue;
      const index = relationships.length;
      relationships.push({
        shop: healthy,
        sourceGid: `gid://shopify/Product/${9000 + healthyProductNumbers[source]}`,
        targetGid: `gid://shopify/Product/${9000 + healthyProductNumbers[target]}`,
        type: offset === 3 ? "cross_sell" : "related",
        status: index % 7 === 0 ? "suggested" : "accepted",
        confidence: 0.5 + (index % 5) / 10,
        origin: index % 6 === 0 ? "manual" : "auto",
        locked: index % 9 === 0,
      });
    }
  }
  await prisma.relationship.createMany({ data: relationships });

  const period = `${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth() + 1).padStart(2, "0")}`;
  await prisma.usageCounter.deleteMany();
  await prisma.usageCounter.createMany({
    data: [
      { shop: healthy, period, key: "ai_enrichment", count: 412, costCents: 824 },
      { shop: healthy, period, key: "rebuilds", count: 3, costCents: 0 },
      { shop: trial, period, key: "ai_enrichment", count: 40, costCents: 80 },
      { shop: maintenance, period, key: "rebuilds", count: 11, costCents: 0 },
    ],
  });

  const staff = await prisma.staffUser.findFirst();
  if (staff) {
    await prisma.auditLog.deleteMany();
    await prisma.auditLog.createMany({
      data: [
        { actorId: staff.id, actor: staff.email, action: "service_changed", shop: degraded, oldValue: "active", newValue: "paused" },
        { actorId: staff.id, actor: staff.email, action: "subscription_changed", shop: suspended, oldValue: "active", newValue: "suspended" },
        { actorId: staff.id, actor: staff.email, action: "plan_assigned", shop: healthy, oldValue: "starter", newValue: "growth" },
      ],
    });

    await prisma.internalNote.deleteMany();
    await prisma.internalNote.createMany({
      data: [
        { shop: degraded, staffId: staff.id, staffName: staff.name, body: "Merchant reported missing related products. Root cause was rate limiting during the nightly sync." },
      ],
    });
  }

  const counts = {
    stores: await prisma.shopAccount.count(),
    jobs: await prisma.jobRun.count(),
    webhooks: await prisma.webhookEvent.count(),
    alerts: await prisma.alert.count(),
    products: await prisma.productRecord.count(),
    relationships: await prisma.relationship.count(),
  };
  console.log("Demo data seeded:", counts);
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
