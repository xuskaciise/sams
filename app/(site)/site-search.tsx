"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CornerDownLeft, FileText, KeyRound, Mail, Search, Sparkles, X, type LucideIcon } from "lucide-react";
import { SITE_NAV } from "./site-nav";

// Home hero search: finds pages and sections of the FECT website as you
// type. "Smart" = it forgives small typos, knows a few synonyms (also some
// Somali words), ranks titles above descriptions, and works fully from the
// keyboard (Ctrl/⌘+K to focus, ↑ ↓ to move, Enter to open, Esc to close).
// Everything runs in the browser over the site's own menu data — nothing is
// sent anywhere.

type Entry = {
  title: string;
  text: string;
  href: string;
  section: string;
  icon: LucideIcon;
  keywords?: string;
};

const EXTRA: Entry[] = [
  {
    title: "Sign in to SAMS",
    text: "Marks, results, timetable and coding assignments",
    href: "/login",
    section: "SAMS",
    icon: KeyRound,
    keywords: "login portal student lecturer password account gal",
  },
  {
    title: "Check my results",
    text: "Published marks are in SAMS — sign in to see them",
    href: "/login",
    section: "SAMS",
    icon: FileText,
    keywords: "marks grades results natiijo dhibco exam score",
  },
  {
    title: "The FECT Commerce Expo 2027",
    text: "7 January 2027 — student startups, stalls and partners",
    href: "/e/the-fect-commerce-expo-2027",
    section: "Events",
    icon: Sparkles,
    keywords: "expo commerce business startup bandhig 2027 january",
  },
  {
    title: "How to apply",
    text: "Entry criteria and the documents to bring",
    href: "/about#programmes",
    section: "About Faculty",
    icon: FileText,
    keywords: "apply admission register enrol requirements codsi diiwaan is diiwaangeli fees",
  },
  {
    title: "Contact the faculty",
    text: "fect@siu.edu.so · +252 61 3999945",
    href: "/about#programmes",
    section: "About Faculty",
    icon: Mail,
    keywords: "email phone call contact xiriir telefoon address mogadishu",
  },
];

// Word -> words it should also match. Covers common ways people ask.
const SYNONYMS: Record<string, string[]> = {
  network: ["networking", "cisco", "routing", "switching"],
  coding: ["programming", "code", "python", "web"],
  code: ["programming", "coding", "source"],
  hacking: ["cybersecurity", "security"],
  security: ["cybersecurity"],
  cyber: ["cybersecurity"],
  ml: ["ai", "machine", "learning"],
  artificial: ["ai"],
  football: ["sports"],
  sport: ["sports"],
  thesis: ["theses"],
  project: ["theses", "research"],
  paper: ["papers"],
  data: ["datasets"],
  dean: ["leadership"],
  hod: ["leadership", "head"],
  marks: ["results"],
  grades: ["results"],
  timetable: ["apps", "sams"],
  schedule: ["timetable", "apps"],
  // Somali
  natiijo: ["results"],
  shaybaar: ["labs", "lab"],
  cilmi: ["research"],
  baaris: ["research"],
  ciyaar: ["sports"],
  dhaqan: ["culture"],
  codsi: ["apply", "admission"],
  macallin: ["lecturer", "leadership"],
};

function buildIndex(): Entry[] {
  const out: Entry[] = [];
  for (const item of SITE_NAV) {
    out.push({ title: item.label, text: item.blurb ?? "", href: item.href, section: item.label, icon: item.icon });
    for (const c of item.children ?? []) {
      out.push({ title: c.label, text: c.text, href: c.href, section: item.label, icon: c.icon });
    }
  }
  return [...out, ...EXTRA];
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, " ");
const words = (s: string) => norm(s).split(/\s+/).filter(Boolean);

/** Levenshtein distance, stopping early once it passes `max`. */
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}

/** How well one query word matches a list of words (0 = not at all). */
function wordScore(q: string, list: string[]): number {
  let best = 0;
  for (const w of list) {
    if (w === q) return 3;
    if (w.startsWith(q)) best = Math.max(best, 2.4);
    else if (q.length >= 4 && w.includes(q)) best = Math.max(best, 1.6);
    else if (q.length >= 4 && within(q, w.slice(0, q.length + 1), q.length >= 7 ? 2 : 1)) best = Math.max(best, 1.3);
  }
  return best;
}

function search(index: Entry[], query: string): Entry[] {
  const qs = words(query);
  if (qs.length === 0) return [];
  const scored = index.map((e) => {
    const t = words(e.title);
    const rest = words(`${e.text} ${e.section} ${e.keywords ?? ""}`);
    let total = 0;
    for (const q of qs) {
      const alts = [q, ...(SYNONYMS[q] ?? [])];
      let s = 0;
      for (const a of alts) {
        const weight = a === q ? 1 : 0.85;
        s = Math.max(s, wordScore(a, t) * 2 * weight, wordScore(a, rest) * weight);
      }
      if (s === 0) return { e, total: 0 };
      total += s;
    }
    return { e, total };
  });
  const seen = new Set<string>();
  return scored
    .filter((x) => x.total > 0)
    .sort((a, b) => b.total - a.total)
    .map((x) => x.e)
    .filter((e) => {
      const k = `${e.title}|${e.href}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 7);
}

/** Bold the parts of `text` that start with one of the query words. */
function Highlight({ text, query }: { text: string; query: string }) {
  const qs = words(query).filter((q) => q.length >= 2);
  if (qs.length === 0) return <>{text}</>;
  const re = new RegExp(`(${qs.map((q) => q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  const parts = text.split(re);
  return (
    <>
      {parts.map((p, i) =>
        qs.some((q) => p.toLowerCase() === q) ? (
          <mark key={i} className="rounded bg-[#73e89c]/40 px-0.5 text-inherit">
            {p}
          </mark>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

const SUGGESTIONS = ["Networking lab", "Results", "How to apply", "Commerce Expo", "Python", "Dean"];

export function SiteSearch() {
  const router = useRouter();
  const index = useMemo(() => buildIndex(), []);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();

  const results = useMemo(() => search(index, query), [index, query]);
  const showList = open && query.trim().length > 0;

  // Ctrl/⌘ + K focuses the search from anywhere on the page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, []);

  const go = (e: Entry) => {
    setOpen(false);
    router.push(e.href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      const pick = results[active];
      if (pick) {
        e.preventDefault();
        go(pick);
      }
    } else if (e.key === "Escape") {
      if (query) setQuery("");
      else input.current?.blur();
      setOpen(false);
    }
  };

  return (
    <div ref={box} className="relative mx-auto mt-8 max-w-2xl text-left">
      <div
        className={`flex items-center gap-3 rounded-2xl border bg-white px-4 py-3 shadow-[0_18px_40px_-28px_rgba(29,53,120,0.6)] transition-all ${
          open ? "border-[#294898] ring-4 ring-[#294898]/10" : "border-[#d4dcef] hover:border-[#294898]/40"
        }`}
      >
        <Search className="size-5 shrink-0 text-[#294898]" aria-hidden />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && results[active] ? `${listId}-${active}` : undefined}
          aria-label="Search the FECT website"
          placeholder="Search labs, events, research, results…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="min-w-0 flex-1 bg-transparent text-[15.5px] text-slate-800 placeholder:text-slate-400 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              input.current?.focus();
            }}
            aria-label="Clear search"
            className="grid size-7 place-items-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="size-4" />
          </button>
        ) : (
          <kbd className="hidden rounded-md border border-[#d4dcef] bg-[#f6f8fd] px-1.5 py-0.5 font-sans text-[11px] font-semibold text-slate-500 sm:inline">
            Ctrl K
          </kbd>
        )}
      </div>

      {!query && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <span className="text-[13px] text-slate-500">Try</span>
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setQuery(s);
                setActive(0);
                setOpen(true);
                input.current?.focus();
              }}
              className="rounded-full border border-[#d4dcef] bg-white px-3 py-1 text-[13px] font-medium text-[#1d3578] transition-colors hover:border-[#294898]/50 hover:bg-[#f3f6fc]"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {showList && (
        <div className="absolute inset-x-0 top-full z-40 mt-2 overflow-hidden rounded-2xl border border-[#d4dcef] bg-white shadow-[0_30px_60px_-30px_rgba(29,53,120,0.55)]">
          {results.length === 0 ? (
            <div className="px-5 py-6 text-center">
              <p className="text-sm font-semibold text-[#1d3578]">Nothing matches &ldquo;{query}&rdquo;</p>
              <p className="mt-1 text-[13px] text-slate-500">Try a lab, an event or &ldquo;results&rdquo;.</p>
            </div>
          ) : (
            <ul id={listId} role="listbox" aria-label="Search results" className="max-h-[360px] overflow-y-auto p-2">
              {results.map((r, i) => {
                const Icon = r.icon;
                const on = i === active;
                return (
                  <li
                    key={`${r.title}-${r.href}`}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={on}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(ev) => {
                      ev.preventDefault();
                      go(r);
                    }}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 ${on ? "bg-[#f3f6fc]" : ""}`}
                  >
                    <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${on ? "bg-[#294898] text-white" : "bg-[#e9eef9] text-[#294898]"}`}>
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-[#1d3578]">
                        <Highlight text={r.title} query={query} />
                      </span>
                      <span className="block truncate text-[12.5px] text-slate-500">{r.text}</span>
                    </span>
                    <span className="hidden shrink-0 rounded-full bg-[#f6f8fd] px-2 py-0.5 text-[11px] font-medium text-slate-500 sm:inline">
                      {r.section}
                    </span>
                    {on ? (
                      <CornerDownLeft className="size-4 shrink-0 text-[#294898]" aria-hidden />
                    ) : (
                      <ArrowRight className="size-4 shrink-0 text-slate-300" aria-hidden />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="border-t border-[#eef2fa] bg-[#f8faff] px-4 py-2 text-[11.5px] text-slate-500">
            <kbd className="font-sans font-semibold">↑ ↓</kbd> to move · <kbd className="font-sans font-semibold">Enter</kbd> to open ·{" "}
            <kbd className="font-sans font-semibold">Esc</kbd> to close
          </p>
        </div>
      )}
    </div>
  );
}
