import prisma from "../db.server";
import { enqueueWebhook, isJobRunning } from "./jobs";
import {
  collectionGidFromPayload,
  payloadUpdatedAt,
  productGidFromPayload,
} from "../features/related-products/catalog";

export type IngestedWebhook = {
  id: string;
  duplicate: boolean;
};

export async function acceptCatalogWebhook(input: {
  shop: string;
  topic: string;
  webhookId: string;
  payload: Record<string, unknown>;
  process?: (eventId: string) => Promise<string | void>;
}): Promise<IngestedWebhook> {
  const resourceGid = input.topic.toLowerCase().includes("collection")
    ? collectionGidFromPayload(input.payload)
    : productGidFromPayload(input.payload);
  const ingested = await ingestWebhookEvent({
    shop: input.shop,
    topic: input.topic,
    webhookId: input.webhookId,
    resourceGid,
    payload: input.payload,
    shopifyUpdatedAt: payloadUpdatedAt(input.payload),
  });
  if (ingested.duplicate) return ingested;
  if (input.process) {
    enqueueEventProcessing(input.shop, () => input.process!(ingested.id));
  }
  return ingested;
}

export async function ingestWebhookEvent(input: {
  shop: string;
  topic: string;
  webhookId: string;
  resourceGid: string | null;
  payload: Record<string, unknown>;
  shopifyUpdatedAt: Date | null;
}): Promise<IngestedWebhook> {
  try {
    const row = await prisma.webhookEvent.create({
      data: {
        shop: input.shop,
        topic: input.topic,
        webhookId: input.webhookId,
        resourceGid: input.resourceGid,
        payload: JSON.stringify(input.payload),
        shopifyUpdatedAt: input.shopifyUpdatedAt,
        status: "pending",
      },
    });
    return { id: row.id, duplicate: false };
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "P2002")) {
      throw error;
    }
    const existing = await prisma.webhookEvent.findUnique({
      where: {
        shop_webhookId: { shop: input.shop, webhookId: input.webhookId },
      },
    });
    return { id: existing?.id ?? input.webhookId, duplicate: true };
  }
}

export async function markWebhook(
  id: string,
  status: "processing" | "completed" | "failed" | "retrying",
  extra?: { error?: string; changedFields?: string[] },
): Promise<void> {
  await prisma.webhookEvent.update({
    where: { id },
    data: {
      status,
      processedAt: status === "completed" || status === "failed" ? new Date() : undefined,
      error: extra?.error,
      changedFields: extra?.changedFields ? extra.changedFields.join(",") : undefined,
      retryCount: status === "retrying" ? { increment: 1 } : undefined,
      leaseToken: status === "processing" ? undefined : null,
      leaseExpiresAt: status === "processing" ? undefined : null,
    },
  });
}

export async function listWebhookEvents(
  shop: string,
  take = 50,
  offset = 0,
  status?: string,
): Promise<{ items: Awaited<ReturnType<typeof prisma.webhookEvent.findMany>>; total: number; hasNextPage: boolean }> {
  const where = {
    shop,
    ...(status ? { status } : {}),
  };
  const [total, items] = await Promise.all([
    prisma.webhookEvent.count({ where }),
    prisma.webhookEvent.findMany({
      where,
      orderBy: { receivedAt: "desc" },
      skip: offset,
      take,
    }),
  ]);
  return { items, total, hasNextPage: offset + take < total };
}

export async function clearQueuedWebhooks(shop: string): Promise<number> {
  const result = await prisma.webhookEvent.updateMany({
    where: {
      shop,
      status: { in: ["pending", "retrying", "processing"] },
    },
    data: {
      status: "discarded",
      processedAt: new Date(),
      error: "Discarded by merchant",
      leaseToken: null,
      leaseExpiresAt: null,
    },
  });
  return result.count;
}

export function enqueueEventProcessing(
  shop: string,
  work: () => Promise<string | void>,
): void {
  enqueueWebhook(shop, "webhook-events", async () => work());
}

export async function shouldDelayForRebuild(shop: string): Promise<boolean> {
  return isJobRunning(shop, "related-products");
}
