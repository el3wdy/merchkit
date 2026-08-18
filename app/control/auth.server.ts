import { createCookieSessionStorage, redirect } from "react-router";
import prisma from "../db.server";
import {
  ALL_CAPABILITIES,
  hasCapability,
  parseCapabilities,
  type Capability,
} from "./capabilities";
import { ensureControlSeed } from "./seed";
import { hashPassword, verifyPassword } from "./password";

export { hashPassword, verifyPassword };

const COOKIE = "merchkit_control";

type ControlSession = {
  staffId: string;
  impersonatingShop?: string;
};

export type ControlStaff = {
  id: string;
  email: string;
  name: string;
  roleId: string;
  roleName: string;
  capabilities: Capability[];
  impersonatingShop: string | null;
};

function secret(): string {
  const configured = process.env.CONTROL_SESSION_SECRET;
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("CONTROL_SESSION_SECRET must be configured in production");
  }
  return "merchkit-control-dev-secret";
}

const storage = createCookieSessionStorage({
  cookie: {
    name: COOKIE,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    secrets: [secret()],
  },
});

export async function readControlSession(
  request: Request,
): Promise<ControlSession | null> {
  const cookie = request.headers.get("Cookie");
  const session = await storage.getSession(cookie);
  const staffId = session.get("staffId");
  if (typeof staffId !== "string" || !staffId) return null;
  const impersonatingShop = session.get("impersonatingShop");
  return {
    staffId,
    impersonatingShop:
      typeof impersonatingShop === "string" && impersonatingShop
        ? impersonatingShop
        : undefined,
  };
}

export async function commitControlSession(
  request: Request,
  data: ControlSession,
): Promise<string> {
  const session = await storage.getSession(request.headers.get("Cookie"));
  session.set("staffId", data.staffId);
  if (data.impersonatingShop) session.set("impersonatingShop", data.impersonatingShop);
  else session.unset("impersonatingShop");
  return storage.commitSession(session, { maxAge: 60 * 60 * 24 * 14 });
}

export async function destroyControlSession(request: Request): Promise<string> {
  const session = await storage.getSession(request.headers.get("Cookie"));
  return storage.destroySession(session);
}

export async function loadStaff(
  request: Request,
): Promise<ControlStaff | null> {
  await ensureControlSeed();
  const session = await readControlSession(request);
  if (!session) return null;
  const staff = await prisma.staffUser.findUnique({
    where: { id: session.staffId },
    include: { role: true },
  });
  if (!staff || !staff.active) return null;
  return {
    id: staff.id,
    email: staff.email,
    name: staff.name,
    roleId: staff.roleId,
    roleName: staff.role.name,
    capabilities: parseCapabilities(staff.role.capabilitiesJson),
    impersonatingShop: session.impersonatingShop ?? null,
  };
}

export async function requireStaff(
  request: Request,
  capability?: Capability,
): Promise<ControlStaff> {
  const staff = await loadStaff(request);
  if (!staff) {
    const next = new URL(request.url).pathname + new URL(request.url).search;
    throw redirect(`/control/login?next=${encodeURIComponent(next)}`);
  }
  if (capability && !hasCapability(staff.capabilities, capability)) {
    throw new Response("Forbidden", { status: 403 });
  }
  return staff;
}

export function clientIp(request: Request): string | null {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    null
  );
}

export { ALL_CAPABILITIES };
