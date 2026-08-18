import type { AdminClient } from "./types";

/**
 * Reloads the offline session on every Admin GraphQL call so long-running
 * jobs refresh expiring access tokens instead of failing with 401.
 *
 * shopify.server is imported lazily to avoid a boot-time cycle with the
 * job watchdog that registers this client.
 */
export function durableAdmin(shop: string): AdminClient {
  return {
    graphql: async (query, options) => {
      const { unauthenticated } = await import("../shopify.server");
      const { admin } = await unauthenticated.admin(shop);
      return admin.graphql(query, options);
    },
  };
}
