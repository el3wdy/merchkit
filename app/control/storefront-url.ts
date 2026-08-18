/**
 * Builds a public product URL from Shopify's primary storefront domain and a
 * catalog handle. The URL is absent rather than guessed when either value is
 * unavailable or malformed.
 */
export function productStorefrontUrl(
  storeUrl: string | null | undefined,
  handle: string | null | undefined,
): string | null {
  const normalizedHandle = handle?.trim();
  if (!storeUrl || !normalizedHandle) return null;

  try {
    const storefront = new URL(storeUrl);
    if (storefront.protocol !== "https:" && storefront.protocol !== "http:") {
      return null;
    }
    return new URL(
      `/products/${encodeURIComponent(normalizedHandle)}`,
      storefront.origin,
    ).toString();
  } catch {
    return null;
  }
}
