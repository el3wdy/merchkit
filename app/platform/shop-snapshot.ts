import { adminGraphql } from "./graphql";
import type { AdminClient } from "./types";

export type ShopSnapshot = {
  name: string;
  email: string | null;
  myshopifyDomain: string;
  plan: string | null;
  currencyCode: string | null;
  country: string | null;
  storeGid: string | null;
  storeUrl: string | null;
  productCount: number | null;
  collectionCount: number | null;
};

type ShopSnapshotQuery = {
  shop: {
    id?: string | null;
    name: string;
    email?: string | null;
    myshopifyDomain: string;
    currencyCode?: string | null;
    createdAt?: string | null;
    billingAddress?: { country?: string | null; countryCodeV2?: string | null } | null;
    plan?: { displayName?: string | null } | null;
    primaryDomain?: { url?: string | null } | null;
  };
  productsCount?: { count?: number | null } | null;
  collectionsCount?: { count?: number | null } | null;
};

const SNAPSHOT_QUERY = `#graphql
  query MerchkitShopSnapshot {
    shop {
      id
      name
      email
      myshopifyDomain
      currencyCode
      billingAddress {
        country
        countryCodeV2
      }
      plan {
        displayName
      }
      primaryDomain {
        url
      }
    }
    productsCount {
      count
    }
    collectionsCount {
      count
    }
  }
`;

export async function loadShopSnapshot(
  admin: AdminClient,
  shopDomain: string,
): Promise<ShopSnapshot> {
  try {
    const data = await adminGraphql<ShopSnapshotQuery>(admin, SNAPSHOT_QUERY);
    return {
      name: data.shop.name,
      email: data.shop.email ?? null,
      myshopifyDomain: data.shop.myshopifyDomain,
      plan: data.shop.plan?.displayName ?? null,
      currencyCode: data.shop.currencyCode ?? null,
      country:
        data.shop.billingAddress?.countryCodeV2 ??
        data.shop.billingAddress?.country ??
        null,
      storeGid: data.shop.id ?? null,
      storeUrl: data.shop.primaryDomain?.url ?? null,
      productCount: data.productsCount?.count ?? null,
      collectionCount: data.collectionsCount?.count ?? null,
    };
  } catch {
    return {
      name: shopDomain.replace(/\.myshopify\.com$/i, ""),
      email: null,
      myshopifyDomain: shopDomain,
      plan: null,
      currencyCode: null,
      country: null,
      storeGid: null,
      storeUrl: null,
      productCount: null,
      collectionCount: null,
    };
  }
}

export function staffFromSession(session: {
  onlineAccessInfo?: {
    associated_user?: {
      first_name?: string;
      last_name?: string;
      email?: string;
      account_owner?: boolean;
    };
  };
}): {
  name: string | null;
  email: string | null;
  accountOwner: boolean;
} {
  const user = session.onlineAccessInfo?.associated_user;
  if (!user) {
    return { name: null, email: null, accountOwner: false };
  }

  const name = [user.first_name, user.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  return {
    name: name || user.email || null,
    email: user.email ?? null,
    accountOwner: Boolean(user.account_owner),
  };
}
