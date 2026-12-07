"use client";

import { useCallback } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { DEFAULT_PAGE_SIZE, normalizePageSize } from "./pagination";

// URL-synced page/pageSize/search/filter state for server-paginated
// tables — pairs with lib/pagination.ts's resolvePageParams on the
// server side (same `page`/`pageSize` param names). Any filter or
// search change resets `page` back to 1 (a stale page number past the
// end of a newly-filtered result set is confusing, not helpful); a page
// or pageSize change on its own does not touch anything else. Works
// inside hub-tabbed pages for free — it only ever edits the specific
// keys it's told to, so `tab` and any other page's params pass through
// untouched.
export function useUrlTableState(defaultPageSize: number = DEFAULT_PAGE_SIZE) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const page = Math.max(1, Math.floor(Number(searchParams.get("page"))) || 1);
  const pageSize = normalizePageSize(searchParams.get("pageSize"), defaultPageSize);
  const search = searchParams.get("q") ?? "";

  const applyParams = useCallback(
    (updates: Record<string, string | null>, resetPage: boolean, quiet = false) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === "") params.delete(key);
        else params.set(key, value);
      }
      if (resetPage) params.delete("page");
      const url = `${pathname}?${params.toString()}`;
      // Loading more rows on scroll must not jump to the top or add a
      // history entry per chunk.
      if (quiet) router.replace(url, { scroll: false });
      else router.push(url);
    },
    [router, pathname, searchParams]
  );

  const getFilter = useCallback(
    (key: string) => searchParams.get(key) ?? "",
    [searchParams]
  );

  return {
    page,
    pageSize,
    search,
    getFilter,
    setPage: (next: number) => applyParams({ page: String(next) }, false),
    // Grows the loaded rows (infinite scroll): stays on page 1, keeps the
    // scroll position, replaces the history entry.
    setPageSize: (next: number) => applyParams({ pageSize: String(next) }, true, true),
    setSearch: (next: string) => applyParams({ q: next }, true),
    setFilter: (key: string, next: string) => applyParams({ [key]: next }, true),
    // Sets several filter keys in ONE router.push — needed whenever two
    // keys must change together atomically (e.g. picking "Now" must also
    // clear a previously-selected day in the same navigation). Calling
    // setFilter twice in a row does NOT work for this: both calls build
    // their URLSearchParams off the same pre-navigation `searchParams`
    // snapshot, so the first update is silently clobbered by the second
    // (the exact bug already hit and reverted once in the Timetable Weekly
    // Grid's campus/room filter — see CLAUDE.md).
    setFilters: (updates: Record<string, string>) => applyParams(updates, true),
  };
}
