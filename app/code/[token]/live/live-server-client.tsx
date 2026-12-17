"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MonitorPlay } from "lucide-react";
import { countLiveTabTime, readLiveServerSource, type LiveServerSource } from "@/components/coding/live-server";
import { LANGUAGE_META, buildStandaloneOutput, buildWebPreview, pageTitle, resolvePreviewLink } from "@/lib/coding";

const POLL_MS = 400;

function pageFromHash() {
  try {
    return decodeURIComponent(window.location.hash.slice(1));
  } catch {
    return "";
  }
}

export function LiveServerClient() {
  const [source, setSource] = useState<LiveServerSource | null>(null);
  const [checked, setChecked] = useState(false);
  // The open project page lives in the URL hash, so Back/Forward work.
  const [page, setPage] = useState("");
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    function read() {
      // Editor closed or reloading: keep showing the last version.
      countLiveTabTime(POLL_MS);
      const next = readLiveServerSource();
      if (next) setSource(next);
      setChecked(true);
    }
    const onHash = () => setPage(pageFromHash());
    const first = setTimeout(() => {
      read();
      onHash();
    }, 0);
    const t = setInterval(read, POLL_MS);
    window.addEventListener("hashchange", onHash);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      window.removeEventListener("hashchange", onHash);
    };
  }, []);

  const htmlPages = useMemo(
    () => (source?.files ?? []).filter((f) => f.name.endsWith(".html")).map((f) => f.name),
    [source],
  );
  const activePage = htmlPages.includes(page)
    ? page
    : htmlPages.includes("index.html")
      ? "index.html"
      : (htmlPages[0] ?? "");
  const doc = useMemo(() => {
    if (!source) return "";
    return LANGUAGE_META[source.language].run === "console"
      ? buildStandaloneOutput(source.files, source.language, "Live server")
      : buildWebPreview(source.files, activePage);
  }, [source, activePage]);

  useEffect(() => {
    if (doc) document.title = pageTitle(doc) || activePage || "Live server";
  }, [doc, activePage]);

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (e.source !== iframeRef.current?.contentWindow) return;
      const data = e.data as { __samsNavigate?: boolean; href?: string };
      if (!data?.__samsNavigate || !data.href) return;
      const link = resolvePreviewLink(data.href, htmlPages);
      if (link?.kind === "page") window.location.hash = encodeURIComponent(link.page);
      else if (link?.kind === "external") window.open(link.url, "_blank", "noopener,noreferrer");
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [htmlPages]);

  if (!source) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-white p-6 text-center text-slate-500">
        <MonitorPlay className="size-10 text-slate-300" />
        {checked && (
          <p className="max-w-sm text-sm">
            Nothing to show yet. Open your assignment, then click <b>Open live server</b> at the top of the editor.
          </p>
        )}
      </main>
    );
  }
  // Same sandbox as the preview inside the editor: the student's scripts
  // run, but can't reach this site's cookies, pages or the editor tab.
  // A new iframe per version: changing srcDoc in place would add a browser
  // history entry on every edit and break the Back button.
  return (
    <iframe
      key={doc}
      ref={iframeRef}
      title="Live server"
      srcDoc={doc}
      sandbox="allow-scripts allow-modals allow-forms"
      className="fixed inset-0 h-full w-full border-0 bg-white"
    />
  );
}
