import prisma from "../db.server";
import type { ShopSettings } from "./types";

const EMPTY_SETTINGS: ShopSettings = { features: {}, setup: {} };

export async function getShopSettings(shop: string): Promise<ShopSettings> {
  const row = await prisma.shopSetting.findUnique({ where: { shop } });
  if (!row) return { ...EMPTY_SETTINGS, features: {} };

  try {
    const parsed = JSON.parse(row.data) as ShopSettings;
    return {
      features: parsed.features ?? {},
      setup: parsed.setup ?? {},
    };
  } catch {
    return { ...EMPTY_SETTINGS, features: {} };
  }
}

export async function saveShopSettings(
  shop: string,
  settings: ShopSettings,
): Promise<void> {
  const data = JSON.stringify(settings);
  await prisma.shopSetting.upsert({
    where: { shop },
    create: { shop, data },
    update: { data },
  });
}

export function isFeatureEnabled(
  settings: ShopSettings,
  featureId: string,
  defaultEnabled = true,
): boolean {
  const feature = settings.features[featureId];
  if (!feature) return defaultEnabled;
  return feature.enabled !== false;
}
