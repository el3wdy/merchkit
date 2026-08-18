import prisma from "../db.server";

export async function recordActivity(input: {
  shop: string;
  type: string;
  message: string;
  payload?: unknown;
  actor?: string | null;
}): Promise<void> {
  await prisma.activityEvent.create({
    data: {
      shop: input.shop,
      type: input.type,
      message: input.message,
      payload: JSON.stringify(input.payload ?? {}),
      actor: input.actor ?? null,
    },
  });
  await prisma.shopAccount.updateMany({
    where: { shop: input.shop },
    data: { lastActivityAt: new Date() },
  });
}

export async function listActivity(
  shop: string,
  type?: string,
  take = 50,
) {
  return prisma.activityEvent.findMany({
    where: { shop, ...(type ? { type } : {}) },
    orderBy: { createdAt: "desc" },
    take,
  });
}