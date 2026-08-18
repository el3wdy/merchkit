import prisma from "../db.server";

export function currentPeriod(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function bumpUsage(
  shop: string,
  key: string,
  count = 1,
  costCents = 0,
): Promise<void> {
  const period = currentPeriod();
  await prisma.usageCounter.upsert({
    where: { shop_period_key: { shop, period, key } },
    create: { shop, period, key, count, costCents },
    update: {
      count: { increment: count },
      costCents: { increment: costCents },
    },
  });
}

export async function usageForShop(shop: string, period = currentPeriod()) {
  return prisma.usageCounter.findMany({
    where: { shop, period },
    orderBy: { key: "asc" },
  });
}

export async function usageValue(
  shop: string,
  key: string,
  period = currentPeriod(),
): Promise<number> {
  const row = await prisma.usageCounter.findUnique({
    where: { shop_period_key: { shop, period, key } },
  });
  return row?.count ?? 0;
}

export async function platformUsage(period = currentPeriod()) {
  const rows = await prisma.usageCounter.findMany({ where: { period } });
  const totals: Record<string, { count: number; costCents: number }> = {};
  for (const row of rows) {
    const current = totals[row.key] ?? { count: 0, costCents: 0 };
    current.count += row.count;
    current.costCents += row.costCents;
    totals[row.key] = current;
  }
  return totals;
}
