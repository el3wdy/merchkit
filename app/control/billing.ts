import prisma from "../db.server";
import { formatMoneyAmount } from "../format";

export async function billingAnalytics() {
  const [accounts, plans] = await Promise.all([
    prisma.shopAccount.findMany({
      where: { isInternal: false, isTest: false },
    }),
    prisma.plan.findMany({ orderBy: { sortOrder: "asc" } }),
  ]);
  const planMap = new Map(plans.map((plan) => [plan.id, plan]));
  let mrr = 0;
  let newMrr = 0;
  let churnedMrr = 0;
  const startOfMonth = new Date();
  startOfMonth.setUTCDate(1);
  startOfMonth.setUTCHours(0, 0, 0, 0);

  const byPlan: {
    id: string;
    handle: string;
    name: string;
    stores: number;
    mrr: number;
  }[] = plans.map((plan) => ({
    id: plan.id,
    handle: plan.handle,
    name: plan.name,
    stores: 0,
    mrr: 0,
  }));
  const planIndex = new Map(byPlan.map((row, index) => [row.handle, index]));

  let trials = 0;
  let converted = 0;
  let cancelled = 0;
  let active = 0;

  for (const account of accounts) {
    const plan = account.planId ? planMap.get(account.planId) : null;
    const price = account.customPriceCents ?? plan?.monthlyPriceCents ?? 0;
    if (account.subscriptionStatus === "trial") trials += 1;
    if (account.subscriptionStatus === "cancelled") {
      cancelled += 1;
      churnedMrr += price;
    }
    if (account.subscriptionStatus === "active" || account.subscriptionStatus === "past_due") {
      active += 1;
      mrr += price;
      if (account.installedAt >= startOfMonth) newMrr += price;
      if (plan) {
        const index = planIndex.get(plan.handle);
        if (index != null) {
          byPlan[index].stores += 1;
          byPlan[index].mrr += price;
        }
      }
    }
    if (
      account.subscriptionStatus === "active" &&
      account.installedAt < startOfMonth
    ) {
      converted += 1;
    }
  }

  return {
    mrr,
    arr: mrr * 12,
    newMrr,
    expansionMrr: 0,
    contractionMrr: 0,
    churnedMrr,
    activeSubscriptions: active,
    trials,
    trialConversion: trials + converted === 0 ? 0 : converted / (trials + converted),
    cancelledStores: cancelled,
    byPlan,
  };
}

export function formatMoney(cents: number, currency = "USD"): string {
  return formatMoneyAmount(cents, currency);
}
