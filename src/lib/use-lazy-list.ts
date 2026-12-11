import { useEffect, useState } from "react";

/**
 * Small on-demand list (`/api/crm?scope=...`). Re-fetches when the url changes or `refreshKey` changes (the page passes `data`, which is replaced after
 * every mutation), and returns null until the first response for the current url arrives.
 */
export function useLazyList<T>(url: string | null, field: string, refreshKey: unknown): T[] | null {
  const [state, setState] = useState<{ url: string; rows: T[] } | null>(null);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    fetch(url, { cache: "no-store" })
      .then(res => res.json())
      .then(json => { if (!cancelled && Array.isArray(json[field])) setState({ url, rows: json[field] as T[] }); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [url, field, refreshKey]);
  return url && state?.url === url ? state.rows : null;
}
