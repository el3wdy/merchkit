import { useCallback, useMemo } from "react";
import { useNavigation, useSearchParams } from "react-router";

/**
 * Keeps index-page filter state in the URL, which is what makes Shopify Admin
 * views shareable and back-button friendly. Loaders already read these params,
 * so nothing on the server changes.
 */
export function useUrlFilters(defaults: Record<string, string> = {}) {
  const [params, setParams] = useSearchParams();
  const navigation = useNavigation();

  const value = useCallback(
    (key: string) => params.get(key) ?? defaults[key] ?? "",
    [defaults, params],
  );

  /** Set (or clear, when the value is empty) params and reset paging. */
  const setFilters = useCallback(
    (next: Record<string, string | undefined>) => {
      const updated = new URLSearchParams(params);
      for (const [key, raw] of Object.entries(next)) {
        if (raw == null || raw === "") updated.delete(key);
        else updated.set(key, raw);
      }
      if (!("page" in next)) updated.delete("page");
      setParams(updated, { replace: true, preventScrollReset: true });
    },
    [params, setParams],
  );

  const clearAll = useCallback(
    (keep: string[] = []) => {
      const updated = new URLSearchParams();
      for (const key of keep) {
        const existing = params.get(key);
        if (existing) updated.set(key, existing);
      }
      setParams(updated, { replace: true, preventScrollReset: true });
    },
    [params, setParams],
  );

  /** Build an href preserving current params with overrides applied. */
  const hrefWith = useCallback(
    (next: Record<string, string | number | undefined>) => {
      const updated = new URLSearchParams(params);
      for (const [key, raw] of Object.entries(next)) {
        if (raw == null || raw === "") updated.delete(key);
        else updated.set(key, String(raw));
      }
      const query = updated.toString();
      return query ? `?${query}` : "";
    },
    [params],
  );

  const loading = navigation.state === "loading";

  return useMemo(
    () => ({ params, value, setFilters, clearAll, hrefWith, loading }),
    [clearAll, hrefWith, loading, params, setFilters, value],
  );
}
