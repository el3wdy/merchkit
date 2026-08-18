export function storeHref(
  id: string,
  tab?: string,
  extra?: Record<string, string>,
): string {
  const params = new URLSearchParams();
  if (tab) params.set("tab", tab);
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      params.set(key, value);
    }
  }
  const query = params.toString();
  return query ? `/control/stores/${id}?${query}` : `/control/stores/${id}`;
}

export function storeHrefForShop(
  ids: Record<string, string>,
  shop: string | null | undefined,
  tab?: string,
  extra?: Record<string, string>,
): string {
  if (!shop) return "/control/stores";
  const id = ids[shop];
  if (!id) return "/control/stores";
  return storeHref(id, tab, extra);
}
