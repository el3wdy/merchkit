import prisma from "../../db.server";
import { parseSnapshot } from "./snapshot";
import { isSelfWritePayload } from "./webhook-payload";

export function isProductUpdateTopic(topic: string): boolean {
  return topic.toUpperCase().replace(/\//g, "_") === "PRODUCTS_UPDATE";
}

export async function isLocalCatalogEcho(
  shop: string,
  topic: string,
  resourceGid: string | null,
  payload: Record<string, unknown>,
): Promise<boolean> {
  if (!resourceGid || !isProductUpdateTopic(topic)) return false;
  const record = await prisma.productRecord.findUnique({
    where: { shop_gid: { shop, gid: resourceGid } },
    select: { snapshot: true },
  });
  if (!record) return false;
  return isSelfWritePayload(payload, parseSnapshot(record.snapshot));
}

export async function completeLocalCatalogEchoes(
  shop: string,
  take = 2000,
): Promise<number> {
  let total = 0;
  for (let pass = 0; pass < 8; pass += 1) {
    const pending = await prisma.webhookEvent.findMany({
      where: { shop, status: { in: ["pending", "retrying", "processing"] } },
      orderBy: { receivedAt: "desc" },
      take,
    });
    const productEvents = pending.filter(
      (event) => event.resourceGid && isProductUpdateTopic(event.topic),
    );
    const gids = [...new Set(productEvents.map((event) => event.resourceGid!))];
    if (!gids.length) break;

    const records = await prisma.productRecord.findMany({
      where: { shop, gid: { in: gids } },
      select: { gid: true, snapshot: true },
    });
    const byGid = new Map(
      records.map((record) => [record.gid, parseSnapshot(record.snapshot)]),
    );

    const echoIds: string[] = [];
    for (const event of productEvents) {
      const local = byGid.get(event.resourceGid!);
      if (!local) continue;
      const payload = JSON.parse(event.payload) as Record<string, unknown>;
      if (isSelfWritePayload(payload, local)) echoIds.push(event.id);
    }
    if (!echoIds.length) break;

    await prisma.webhookEvent.updateMany({
      where: { id: { in: echoIds } },
      data: {
        status: "completed",
        processedAt: new Date(),
        changedFields: "ignored_self_write",
        error: null,
      },
    });
    total += echoIds.length;
    if (echoIds.length < take) break;
  }
  return total;
}
