import prisma from "../db.server";
import type { ControlStaff } from "./auth.server";

export async function writeAudit(input: {
  staff?: ControlStaff;
  actorId?: string;
  actor?: string;
  action: string;
  shop?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
  ip?: string | null;
}): Promise<void> {
  const actorId = input.staff?.id ?? input.actorId ?? "system";
  const actor = input.staff
    ? `${input.staff.name} <${input.staff.email}>`
    : (input.actor ?? actorId);
  await prisma.auditLog.create({
    data: {
      actorId,
      actor,
      action: input.action,
      shop: input.shop ?? null,
      oldValue: input.oldValue == null ? null : JSON.stringify(input.oldValue),
      newValue: input.newValue == null ? null : JSON.stringify(input.newValue),
      reason: input.reason ?? null,
      ip: input.ip ?? null,
    },
  });
}

export async function listAuditLogs(filters: {
  shop?: string;
  action?: string;
  q?: string;
  take?: number;
  skip?: number;
}) {
  const where = {
    ...(filters.shop ? { shop: { contains: filters.shop } } : {}),
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.q ? { actor: { contains: filters.q } } : {}),
  };
  const [total, items] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: filters.take ?? 50,
      skip: filters.skip ?? 0,
    }),
  ]);
  return { total, items };
}
