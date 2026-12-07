// Tables load in chunks of LOAD_STEP rows and grow on scroll (see
// components/ui/table-pagination.tsx): the URL's `pageSize` is simply
// "how many rows are loaded so far" (20, 40, 60, …), always on page 1.
export const LOAD_STEP = 20;
export const DEFAULT_PAGE_SIZE = LOAD_STEP;
export const MAX_PAGE_SIZE = 1000;

export interface PageParams {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
}

/** Any whole number 1..MAX_PAGE_SIZE is a valid loaded-row count. */
export function normalizePageSize(value: unknown, fallback: number = DEFAULT_PAGE_SIZE): number {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n >= 1 && n <= MAX_PAGE_SIZE ? n : fallback;
}

// Server-side counterpart to lib/use-url-table-state.ts — parses the
// same `page`/`pageSize` query params it writes. Invalid/out-of-range
// values fall back to sane defaults rather than erroring, since these
// come straight off the URL and a stale/hand-edited link should degrade
// gracefully, not 500.
export function resolvePageParams(
  searchParams: { page?: string; pageSize?: string },
  defaultPageSize: number = DEFAULT_PAGE_SIZE
): PageParams {
  const page = Math.max(1, Math.floor(Number(searchParams.page)) || 1);
  const pageSize = normalizePageSize(searchParams.pageSize, defaultPageSize);
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  from: number;
  to: number;
}

export function buildPageMeta(
  total: number,
  page: number,
  pageSize: number
): PageMeta {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return { page, pageSize, total, totalPages, from, to };
}
