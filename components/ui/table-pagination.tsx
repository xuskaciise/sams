"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LOAD_STEP } from "@/lib/pagination";

// Infinite scroll in chunks of LOAD_STEP (20) rows. Same props as the old
// prev/next pager so every caller keeps working: "loaded so far" is
// page * pageSize, and loading more calls onPageSizeChange(loaded + 20) —
// for URL-backed tables that re-fetches page 1 with a bigger `take`
// (useUrlTableState.setPageSize keeps the scroll position); for in-memory
// report tables the caller just slices more rows. A sentinel at the bottom
// triggers the next chunk when it scrolls into view; a "Load more" button
// is the fallback (keyboard users, or a short page with no room to scroll).
export function TablePagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}) {
  const loaded = Math.min(total, page * pageSize);
  const hasMore = loaded < total;
  const sentinelRef = useRef<HTMLDivElement>(null);
  // The row count we asked for; cleared once the new rows have arrived.
  const [requested, setRequested] = useState<number | null>(null);
  const loading = requested !== null && pageSize * page < requested && hasMore;

  const [prevSize, setPrevSize] = useState(pageSize);
  if (prevSize !== pageSize) {
    setPrevSize(pageSize);
    if (requested !== null && pageSize >= requested) setRequested(null);
  }

  const loadMore = () => {
    if (!hasMore || loading) return;
    const next = loaded + LOAD_STEP;
    setRequested(next);
    onPageSizeChange(next);
  };
  const loadMoreRef = useRef(loadMore);
  useEffect(() => {
    loadMoreRef.current = loadMore;
  });

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMoreRef.current();
      },
      { rootMargin: "240px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loaded]);

  // A safety net if the request never lands (e.g. a failed navigation).
  useEffect(() => {
    if (requested === null) return;
    const t = setTimeout(() => setRequested(null), 15000);
    return () => clearTimeout(t);
  }, [requested]);

  const pct = total === 0 ? 0 : Math.round((loaded / total) * 100);

  return (
    <div
      data-slot="table-pagination"
      className="relative flex flex-col items-center gap-3 border-t border-border bg-muted/20 px-4 py-3 sm:flex-row sm:justify-between"
    >
      <div className="flex w-full items-center gap-3 sm:w-auto">
        <span className="text-sm whitespace-nowrap text-muted-foreground">
          {total === 0 ? (
            "No results"
          ) : (
            <>
              Showing <span className="font-semibold text-foreground tabular-nums">{loaded}</span> of{" "}
              <span className="font-semibold text-foreground tabular-nums">{total}</span>
            </>
          )}
        </span>
        {total > 0 && (
          <div className="h-1.5 w-full min-w-16 overflow-hidden rounded-full bg-muted sm:w-28">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-500"
              style={{ width: `${pct}%` }}
            />
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        {hasMore ? (
          <Button type="button" variant="outline" size="sm" onClick={loadMore} disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Loading {LOAD_STEP} more…
              </>
            ) : (
              <>Load {Math.min(LOAD_STEP, total - loaded)} more</>
            )}
          </Button>
        ) : (
          total > LOAD_STEP && (
            <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <CheckCircle2 className="size-4 text-emerald-600" />
              All {total} loaded
            </span>
          )
        )}
        {loaded > LOAD_STEP && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title="Back to top"
            onClick={() => {
              if (page > 1) onPageChange(1);
              window.scrollTo({ top: 0, behavior: "smooth" });
              document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            <ArrowUp className="size-4" />
            <span className="sr-only">Back to top</span>
          </Button>
        )}
      </div>
      <div ref={sentinelRef} aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-px" />
    </div>
  );
}
