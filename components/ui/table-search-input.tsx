"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

// Debounced so a server-paginated table (URL change -> Server Component
// re-fetch) doesn't re-fetch on every keystroke. Keeps its own local
// value so typing feels instant; only calls onChange once typing pauses.
// Extras: a focus glow, a spinner while the debounce is pending, a clear
// button, Esc to clear, and "/" from anywhere on the page to jump in
// (only the first search box on a page claims the shortcut).
export function TableSearchInput({
  value,
  onChange,
  placeholder = "Search…",
  className,
  delay = 350,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  delay?: number;
}) {
  const [local, setLocal] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);

  // Keep in sync if the URL/value changes from outside this input (e.g. a
  // filter reset or browser back/forward). Adjusted during render rather
  // than in an effect, per React's "adjusting state when a prop changes"
  // pattern — avoids an extra render pass from setState-in-effect.
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setLocal(value);
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      if (local !== value) onChange(local);
    }, delay);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
      const first = document.querySelector<HTMLInputElement>("[data-slot=table-search] input");
      if (first !== inputRef.current) return;
      e.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pending = local !== value;

  const clear = () => {
    setLocal("");
    onChange("");
    inputRef.current?.focus();
  };

  return (
    <div
      data-slot="table-search"
      className={cn(
        "group relative flex h-10 w-full items-center rounded-xl border border-input bg-card shadow-xs transition-all",
        "focus-within:border-primary focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_14%,transparent)]",
        "hover:border-foreground/25",
        className
      )}
    >
      <Search className="pointer-events-none ml-3 size-4 shrink-0 text-muted-foreground transition-colors group-focus-within:text-primary" />
      <input
        ref={inputRef}
        type="search"
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && local) {
            e.preventDefault();
            clear();
          }
          if (e.key === "Enter" && pending) onChange(local);
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
      />
      <div className="mr-2 flex shrink-0 items-center gap-1">
        {pending && <Loader2 className="size-4 animate-spin text-primary" />}
        {local ? (
          <button
            type="button"
            onClick={clear}
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label="Clear search"
          >
            <X className="size-3.5" />
          </button>
        ) : (
          <kbd className="hidden h-5 min-w-5 items-center justify-center rounded border border-border bg-muted px-1 font-sans text-[11px] font-medium text-muted-foreground group-focus-within:hidden sm:flex">
            /
          </kbd>
        )}
      </div>
    </div>
  );
}
