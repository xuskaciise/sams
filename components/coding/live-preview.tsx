"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Ban, ChevronLeft, ChevronRight, ExternalLink, Globe, Lock, RotateCw, Terminal, Trash2 } from "lucide-react";
import { buildConsolePreview, buildWebPreview, resolvePreviewLink, type CodingFile } from "@/lib/coding";
import { cn } from "@/lib/utils";

interface ConsoleLine {
  id: number;
  level: "log" | "info" | "warn" | "error";
  text: string;
}

// The "live server": a sandboxed iframe (scripts allowed, but no
// same-origin access, so student code can't touch this page) that reloads
// shortly after every change, plus a console panel fed by postMessage.
export function LivePreview({
  files,
  mode,
  live = true,
  onOpenTab,
}: {
  files: CodingFile[];
  mode: "web" | "console";
  live?: boolean;
  // Opens the output in its own browser tab (student editor only).
  onOpenTab?: () => void;
}) {
  const htmlPages = useMemo(() => files.filter((f) => f.name.endsWith(".html")).map((f) => f.name), [files]);
  const [page, setPage] = useState<string>(() => (htmlPages.includes("index.html") ? "index.html" : htmlPages[0] ?? ""));
  const activePage = htmlPages.includes(page) ? page : htmlPages.includes("index.html") ? "index.html" : htmlPages[0] ?? "";
  const [doc, setDoc] = useState(() => (mode === "web" ? buildWebPreview(files, activePage) : buildConsolePreview(files)));
  const [reloadKey, setReloadKey] = useState(0);
  const [lines, setLines] = useState<ConsoleLine[]>([]);
  const [consoleOpen, setConsoleOpen] = useState(mode === "console");
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const lineId = useRef(0);

  // Debounced live reload.
  useEffect(() => {
    if (!live) return;
    const t = setTimeout(() => {
      setDoc(mode === "web" ? buildWebPreview(files, activePage) : buildConsolePreview(files));
      setLines([]);
    }, 350);
    return () => clearTimeout(t);
  }, [files, activePage, mode, live]);

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.source !== iframeRef.current?.contentWindow) return;
      const data = e.data as { __samsConsole?: boolean; __samsNavigate?: boolean; level?: string; text?: string; href?: string };
      if (data?.__samsConsole) {
        const level = (["log", "info", "warn", "error"].includes(data.level ?? "") ? data.level : "log") as ConsoleLine["level"];
        setLines((prev) => [...prev.slice(-199), { id: ++lineId.current, level, text: String(data.text ?? "") }]);
        if (level === "error") setConsoleOpen(true);
      } else if (data?.__samsNavigate && data.href) {
        // Behave like a real browser: project pages open here, outside
        // websites open in a new tab.
        const link = resolvePreviewLink(data.href, htmlPages);
        if (link?.kind === "page") setPage(link.page);
        else if (link?.kind === "external") window.open(link.url, "_blank", "noopener,noreferrer");
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [htmlPages]);

  function reload() {
    setDoc(mode === "web" ? buildWebPreview(files, activePage) : buildConsolePreview(files));
    setLines([]);
    setReloadKey((k) => k + 1);
  }

  const errorCount = lines.filter((l) => l.level === "error").length;
  const idx = htmlPages.indexOf(activePage);

  return (
    <div className="flex h-full flex-col bg-[#f3f3f3]">
      {/* Browser chrome */}
      <div className="@container flex items-center gap-1.5 border-b border-[#d4d4d4] bg-[#ececec] px-2 py-1.5">
        <div className="mr-1 flex gap-1.5">
          <span className="size-3 rounded-full bg-[#ff5f57]" />
          <span className="size-3 rounded-full bg-[#febc2e]" />
          <span className="size-3 rounded-full bg-[#28c840]" />
        </div>
        {mode === "web" && (
          <>
            <button
              type="button"
              className="rounded p-1 text-slate-500 hover:bg-black/5 disabled:opacity-30"
              disabled={idx <= 0}
              onClick={() => setPage(htmlPages[idx - 1])}
              title="Previous page"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              className="rounded p-1 text-slate-500 hover:bg-black/5 disabled:opacity-30"
              disabled={idx < 0 || idx >= htmlPages.length - 1}
              onClick={() => setPage(htmlPages[idx + 1])}
              title="Next page"
            >
              <ChevronRight className="size-4" />
            </button>
          </>
        )}
        <button type="button" className="rounded p-1 text-slate-500 hover:bg-black/5" onClick={reload} title="Reload">
          <RotateCw className="size-4" />
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs text-slate-600 shadow-inner">
          <Lock className="size-3 text-emerald-600" />
          <span className="text-slate-400">localhost:5500/</span>
          {mode === "web" && htmlPages.length > 1 ? (
            <select
              value={activePage}
              onChange={(e) => setPage(e.target.value)}
              className="min-w-0 flex-1 bg-transparent font-medium text-slate-700 outline-none"
            >
              {htmlPages.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          ) : (
            <span className="truncate font-medium text-slate-700">{mode === "web" ? activePage || "—" : "console"}</span>
          )}
        </div>
        {onOpenTab ? (
          <button
            type="button"
            onClick={onOpenTab}
            title="Open your output in its own browser tab — it updates while you type"
            aria-label="Open live server"
            className="flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-500"
          >
            <span className="size-1.5 animate-pulse rounded-full bg-emerald-200" />
            <span className="@max-sm:hidden">Live server</span>
            <ExternalLink className="size-3" />
          </button>
        ) : (
          <span className="flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
            <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" /> LIVE
          </span>
        )}
      </div>

      <iframe
        key={reloadKey}
        ref={iframeRef}
        title="Live preview"
        srcDoc={doc}
        sandbox="allow-scripts allow-modals allow-forms"
        className={cn("w-full flex-1 border-0 bg-white", consoleOpen && "min-h-0")}
      />

      {/* Console */}
      <div className="border-t border-[#2b2b2b] bg-[#1e1e1e] text-[#cccccc]">
        <button
          type="button"
          onClick={() => setConsoleOpen((o) => !o)}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-[11px] font-semibold tracking-wide uppercase hover:bg-white/5"
        >
          <Terminal className="size-3.5" /> Console
          {errorCount > 0 && (
            <span className="flex items-center gap-1 rounded bg-red-500/20 px-1.5 text-red-300 normal-case">
              <Ban className="size-3" /> {errorCount}
            </span>
          )}
          <span className="ml-auto text-[10px] font-normal normal-case text-slate-500">{lines.length} lines</span>
          {lines.length > 0 && (
            <span
              role="button"
              tabIndex={0}
              title="Clear console"
              onClick={(e) => {
                e.stopPropagation();
                setLines([]);
              }}
              onKeyDown={() => setLines([])}
              className="rounded p-0.5 hover:bg-white/10"
            >
              <Trash2 className="size-3" />
            </span>
          )}
        </button>
        {consoleOpen && (
          <div className="h-36 overflow-auto px-3 pb-2 font-mono text-xs">
            {lines.length === 0 ? (
              <div className="flex items-center gap-1.5 py-1 text-slate-500">
                <Globe className="size-3" /> No output yet — use console.log() to print here.
              </div>
            ) : (
              lines.map((l) => (
                <div
                  key={l.id}
                  className={cn(
                    "border-b border-white/5 py-0.5 whitespace-pre-wrap",
                    l.level === "error" && "text-red-400",
                    l.level === "warn" && "text-amber-300",
                    l.level === "info" && "text-sky-300"
                  )}
                >
                  {l.text}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
