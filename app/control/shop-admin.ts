import { unauthenticated } from "../shopify.server";
import { durableAdmin } from "../platform/durable-admin";

export { durableAdmin };

export async function shopAdmin(shop: string) {
  const context = await unauthenticated.admin(shop);
  return { ...context, admin: durableAdmin(shop) };
}
