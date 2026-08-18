import prisma from "../db.server";

const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 5;

export async function assertLoginAllowed(key: string): Promise<void> {
  const row = await prisma.controlLoginThrottle.findUnique({ where: { key } });
  if (row?.lockedUntil && row.lockedUntil > new Date()) {
    throw new Response("Too many sign-in attempts. Try again later.", { status: 429 });
  }
}

export async function recordFailedLogin(key: string): Promise<void> {
  const now = new Date();
  const current = await prisma.controlLoginThrottle.findUnique({ where: { key } });
  const inWindow = current && now.getTime() - current.windowStart.getTime() < WINDOW_MS;
  const failures = inWindow ? (current?.failures ?? 0) + 1 : 1;
  const lockedUntil = failures >= MAX_FAILURES ? new Date(now.getTime() + WINDOW_MS) : null;
  await prisma.controlLoginThrottle.upsert({
    where: { key },
    create: { key, failures, windowStart: now, lockedUntil },
    update: { failures, windowStart: inWindow ? current!.windowStart : now, lockedUntil },
  });
}

export async function clearLoginFailures(key: string): Promise<void> {
  await prisma.controlLoginThrottle.deleteMany({ where: { key } });
}
