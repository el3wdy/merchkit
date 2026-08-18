import prisma from "../db.server";
import { hasCapability } from "./capabilities";
import type { ControlStaff } from "./auth.server";
import { loadPlatformSettings } from "./config";
import { resolveTimeZone } from "./timezones";

export type ChromeAlert = {
  id: string;
  message: string;
  shop: string | null;
  severity: string;
};

export type ControlChrome = {
  environment: "live" | "dev";
  openAlertCount: number;
  recentAlerts: ChromeAlert[];
  timezone: string;
};

export async function loadControlChrome(
  staff: ControlStaff,
): Promise<ControlChrome> {
  const environment = process.env.NODE_ENV === "production" ? "live" : "dev";
  const settings = await loadPlatformSettings();
  const timezone = resolveTimeZone(settings.timezone);
  if (!hasCapability(staff.capabilities, "can_view_logs")) {
    return { environment, openAlertCount: 0, recentAlerts: [], timezone };
  }

  const [openAlertCount, recentAlerts] = await Promise.all([
    prisma.alert.count({ where: { status: "open" } }),
    prisma.alert.findMany({
      where: { status: "open" },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, message: true, shop: true, severity: true },
    }),
  ]);

  return { environment, openAlertCount, recentAlerts, timezone };
}
