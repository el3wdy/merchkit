import prisma from "../db.server";
import { storeIdMap } from "./accounts";
import { storeHrefForShop } from "./store-urls";
import { labelFor } from "./polaris/status";
import {
  kindsForSearch,
  parseSearchKind,
  type SearchHit,
  type SearchHitKind,
} from "./search-hits";

export type { SearchHit } from "./search-hits";

export async function globalSearch(
  query: string,
  options: {
    kind?: string | null;
    capabilities: readonly string[];
  },
): Promise<SearchHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const kinds = kindsForSearch(parseSearchKind(options.kind), options.capabilities);
  if (kinds.length === 0) return [];

  const groups = await Promise.all(kinds.map((kind) => searchKind(kind, q)));
  return groups.flat();
}

async function searchKind(kind: SearchHitKind, q: string): Promise<SearchHit[]> {
  switch (kind) {
    case "store":
      return searchStores(q);
    case "product":
      return searchProducts(q);
    case "staff":
      return searchStaff(q);
    case "job":
      return searchJobs(q);
    case "webhook":
      return searchWebhooks(q);
    case "alert":
      return searchAlerts(q);
    case "plan":
      return searchPlans(q);
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

async function searchStores(q: string): Promise<SearchHit[]> {
  const stores = await prisma.shopAccount.findMany({
    where: {
      OR: [
        { shop: { contains: q } },
        { name: { contains: q } },
        { email: { contains: q } },
        { shopifyStoreGid: { contains: q } },
        { id: { contains: q } },
      ],
    },
    take: 8,
  });
  const storeIds = await storeIdMap(stores.map((store) => store.shop));
  return stores.map((store) => ({
    kind: "store" as const,
    id: storeIds[store.shop] ?? store.id ?? store.shop,
    title: store.name || store.shop,
    subtitle: store.shop,
    href: storeHrefForShop(storeIds, store.shop),
  }));
}

async function searchProducts(q: string): Promise<SearchHit[]> {
  const products = await prisma.productRecord.findMany({
    where: {
      OR: [
        { gid: { contains: q } },
        { handle: { contains: q } },
        { title: { contains: q } },
      ],
    },
    take: 8,
  });
  const storeIds = await storeIdMap(products.map((product) => product.shop));
  return products.map((product) => ({
    kind: "product" as const,
    id: product.gid,
    title: product.title || product.handle,
    subtitle: `${product.shop} · ${product.gid}`,
    href: storeHrefForShop(storeIds, product.shop, "catalog"),
  }));
}

async function searchJobs(q: string): Promise<SearchHit[]> {
  const jobs = await prisma.jobRun.findMany({
    where: { OR: [{ id: { contains: q } }, { shop: { contains: q } }] },
    take: 5,
    orderBy: { startedAt: "desc" },
  });
  return jobs.map((job) => ({
    kind: "job" as const,
    id: job.id,
    title: `${labelFor(job.featureId)} · ${labelFor(job.status)}`,
    subtitle: job.shop,
    href: `/control/jobs/${encodeURIComponent(job.id)}`,
  }));
}

async function searchWebhooks(q: string): Promise<SearchHit[]> {
  const webhooks = await prisma.webhookEvent.findMany({
    where: {
      OR: [
        { id: { contains: q } },
        { webhookId: { contains: q } },
        { resourceGid: { contains: q } },
      ],
    },
    take: 5,
    orderBy: { receivedAt: "desc" },
  });
  return webhooks.map((event) => ({
    kind: "webhook" as const,
    id: event.id,
    title: event.topic,
    subtitle: event.shop,
    href: `/control/webhooks/${encodeURIComponent(event.id)}`,
  }));
}

async function searchStaff(q: string): Promise<SearchHit[]> {
  const staff = await prisma.staffUser.findMany({
    where: {
      OR: [{ email: { contains: q } }, { name: { contains: q } }],
    },
    take: 5,
  });
  return staff.map((person) => ({
    kind: "staff" as const,
    id: person.id,
    title: person.name,
    subtitle: person.email,
    href: `/control/staff/${encodeURIComponent(person.id)}`,
  }));
}

async function searchAlerts(q: string): Promise<SearchHit[]> {
  const alerts = await prisma.alert.findMany({
    where: {
      OR: [
        { message: { contains: q } },
        { type: { contains: q } },
        { shop: { contains: q } },
      ],
    },
    take: 5,
    orderBy: { createdAt: "desc" },
  });
  return alerts.map((alert) => ({
    kind: "alert" as const,
    id: alert.id,
    title: alert.message,
    subtitle: alert.shop ?? alert.type,
    href: "/control/alerts",
  }));
}

async function searchPlans(q: string): Promise<SearchHit[]> {
  const plans = await prisma.plan.findMany({
    where: {
      OR: [{ name: { contains: q } }, { handle: { contains: q } }],
    },
    take: 5,
  });
  return plans.map((plan) => ({
    kind: "plan" as const,
    id: plan.id,
    title: plan.name,
    subtitle: plan.handle,
    href: `/control/plans/${plan.id}`,
  }));
}
