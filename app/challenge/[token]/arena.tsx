"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Clock,
  Code2,
  School,
  Sparkles,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  Maximize,
  MonitorPlay,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Save,
  Send,
  ShieldAlert,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { CodeEditor } from "@/components/coding/code-editor";
import { FileExplorer } from "@/components/coding/file-explorer";
import { LivePreview } from "@/components/coding/live-preview";
import { ImageViewer } from "@/components/coding/image-viewer";
import { LANGUAGE_META, isFolderEntry, isImageFile, withAssets, type CodingFile } from "@/lib/coding";
import { VIOLATION_DEBOUNCE_MS, VIOLATION_LOCK_AT, VIOLATION_REASONS, formatDuration, type ViolationKind } from "@/lib/challenge";
import { cn } from "@/lib/utils";
import {
  challengeHeartbeat,
  reportChallengeViolation,
  saveChallengeWork,
  submitChallengeWork,
  type ChallengeWorkspace,
  type SeatInfo,
} from "./actions";

export type ArenaExit = "SUBMITTED" | "LOCKED" | "TIME_UP" | "OTHER_COMPUTER";

const SAVE_DELAY = 1500;
const HEARTBEAT_MS = 20_000;
const isText = (name: string) => !isFolderEntry(name) && !isImageFile(name);

// The full-screen challenge editor. Leaving full screen, the tab or the
// window, or pasting code from outside, is reported to the server: the first
// time shows a warning and the editor waits behind a "back to full screen"
// screen; the second time the server locks the seat (the work is saved first).
export function Arena({
  token,
  studentNo,
  sessionKey,
  seat,
  initial,
  onExit,
}: {
  token: string;
  studentNo: string;
  sessionKey: string;
  seat: SeatInfo;
  initial: ChallengeWorkspace;
  onExit: (kind: ArenaExit, note?: string) => void;
}) {
  const id = { token, studentNo, sessionKey };
  const meta = LANGUAGE_META[initial.language];

  const filesRef = useRef<CodingFile[]>(initial.files);
  const [files, setFiles] = useState<CodingFile[]>(initial.files);
  const [active, setActive] = useState(() => initial.files.find((f) => isText(f.name))?.name ?? "");
  // The admin's images: read-only, never sent back with the team's work.
  const [protectedNames] = useState(() => new Set(initial.assetNames.map((n) => n.toLowerCase())));
  const [assets] = useState(() => initial.files.filter((f) => protectedNames.has(f.name.toLowerCase())));
  const ownFiles = useCallback(
    () => filesRef.current.filter((f) => !protectedNames.has(f.name.toLowerCase())),
    [protectedNames]
  );
  // "code" = the editor; "design" = the result of the admin's example code.
  const [view, setView] = useState<"code" | "design">("code");
  const [endsAt, setEndsAt] = useState(initial.endsAt);
  const [now, setNow] = useState(() => Date.now());
  const [violations, setViolations] = useState(initial.violations);
  const [warning, setWarning] = useState<string | null>(initial.warnedForReload ? VIOLATION_REASONS.RELOAD : null);
  const [fullscreen, setFullscreen] = useState(true);
  const [saveState, setSaveState] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [confirm, setConfirm] = useState<null | { kind: "submit" } | { kind: "delete"; names: string[]; label: string }>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showTask, setShowTask] = useState(true);
  const [showPreview, setShowPreview] = useState(meta.run !== "none");
  // Output width in % of the work area (drag the divider), and the
  // full-size "live server" view. It opens inside this page: a new tab would
  // leave full screen and count as a warning.
  const [previewWidth, setPreviewWidth] = useState(42);
  const [dragging, setDragging] = useState(false);
  const [liveOpen, setLiveOpen] = useState(false);
  const workRef = useRef<HTMLDivElement>(null);

  const leaving = useRef(false); // true while WE exit full screen (submit / time up)
  const lastReport = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);
  const savingRef = useRef(false);
  // Bad internet: a failed save is retried by itself (3s, 6s, … up to 30s),
  // and every change is also kept in this browser so nothing is lost.
  const failures = useRef(0);
  const saveRef = useRef<() => Promise<void>>(async () => undefined);
  const [online, setOnline] = useState(true);
  const backupKey = `sams_challenge_backup:${token}:${studentNo.trim().toUpperCase()}`;

  const exit = useCallback(
    async (kind: ArenaExit, note?: string) => {
      leaving.current = true;
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
      onExit(kind, note);
    },
    [onExit]
  );

  const handleFail = useCallback(
    (r: { ok: false; reason: string; state?: string }) => {
      if (r.reason === "NOT_CODING") {
        if (r.state === "LOCKED") void exit("LOCKED");
        else if (r.state === "SUBMITTED") void exit("SUBMITTED");
        else if (r.state === "OTHER_COMPUTER") void exit("OTHER_COMPUTER");
      } else if (r.reason === "TIME_UP") void exit("TIME_UP");
    },
    [exit]
  );

  const save = useCallback(async () => {
    // One save at a time; changes made meanwhile are saved right after.
    if (savingRef.current) {
      dirty.current = true;
      return;
    }
    savingRef.current = true;
    dirty.current = false;
    setSaveState("saving");
    let retryIn = 0;
    try {
      const r = await saveChallengeWork({ ...id, files: ownFiles() });
      if (r.ok) {
        failures.current = 0;
        setOnline(true);
        setEndsAt(r.endsAt);
        setSaveState(dirty.current ? "dirty" : "saved");
      } else {
        setSaveState("error");
        if (r.reason === "BAD_FILES") toast.error("Some files couldn't be saved — check the file names.");
        handleFail(r);
      }
    } catch {
      // No connection: keep the changes and try again later.
      dirty.current = true;
      failures.current += 1;
      retryIn = Math.min(30_000, 3000 * failures.current);
      setSaveState("error");
    } finally {
      savingRef.current = false;
    }
    if (dirty.current) {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => void saveRef.current(), retryIn || SAVE_DELAY);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- id fields are stable for the arena's life
  }, [handleFail, ownFiles]);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  // Keeps a copy of the team's files in this browser (written a moment after
  // typing stops) — restored on the next open if the server's copy is older.
  const keepBackup = useCallback(() => {
    try {
      localStorage.setItem(backupKey, JSON.stringify({ at: Date.now(), files: ownFiles() }));
    } catch {
      /* storage full or blocked: the server copy is still there */
    }
  }, [backupKey, ownFiles]);

  const scheduleSave = useCallback(() => {
    dirty.current = true;
    setSaveState("dirty");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    // While offline, don't hammer the network: the retry timer is running.
    if (failures.current > 0 && !navigator.onLine) return;
    saveTimer.current = setTimeout(() => void saveRef.current(), SAVE_DELAY);
  }, []);

  function commit(next: CodingFile[]) {
    filesRef.current = next;
    setFiles(next);
    keepBackup();
  }

  // Typing only touches a ref; the file list (explorer, output) and the
  // browser copy update once typing pauses, so the editor never waits.
  function onType(value: string) {
    filesRef.current = filesRef.current.map((f) => (f.name === active ? { ...f, content: value } : f));
    if (snapTimer.current) clearTimeout(snapTimer.current);
    snapTimer.current = setTimeout(() => {
      setFiles(filesRef.current);
      keepBackup();
    }, 400);
    scheduleSave();
  }

  // On open: if this browser holds newer work than the server (the internet
  // dropped before it was saved), bring it back and save it.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(backupKey);
      if (!raw) return;
      const backup = JSON.parse(raw) as { at?: number; files?: CodingFile[] };
      const serverAt = initial.lastSavedAt ? Date.parse(initial.lastSavedAt) : 0;
      if (!Array.isArray(backup.files) || !backup.at || backup.at <= serverAt) return;
      if (JSON.stringify(backup.files) === JSON.stringify(ownFiles())) return;
      const restored = [...backup.files, ...assets];
      filesRef.current = restored;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore of the browser copy
      setFiles(restored);
      setActive((a) => (restored.some((f) => f.name === a) ? a : restored.find((f) => isText(f.name))?.name ?? ""));
      toast.info("Your latest changes were restored from this computer.");
      scheduleSave();
    } catch {
      /* a broken copy is ignored */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on open
  }, []);

  // Back online: save straight away.
  useEffect(() => {
    const on = () => {
      setOnline(true);
      failures.current = 0;
      if (dirty.current) void saveRef.current();
    };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  // ── Violations ─────────────────────────────────────────────────────
  const report = useCallback(
    async (kind: ViolationKind) => {
      if (leaving.current || submitting) return;
      const t = Date.now();
      // Pastes are always reported (the organiser sees how many); the server
      // decides whether one is a new warning.
      if (kind !== "PASTE" && t - lastReport.current < VIOLATION_DEBOUNCE_MS) return;
      lastReport.current = t;
      try {
        // The files only matter if this one locks the editor (saved first).
        const mightLock = violations + 1 >= VIOLATION_LOCK_AT;
        const r = await reportChallengeViolation({ ...id, kind, files: mightLock ? ownFiles() : undefined });
        if (!r.ok) return handleFail(r);
        if (!r.counted) return;
        setViolations(r.violations);
        if (r.locked) {
          void exit("LOCKED");
        } else {
          setWarning(VIOLATION_REASONS[kind]);
        }
      } catch {
        /* offline: the next save or heartbeat picks the state up */
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- id fields are stable for the arena's life
    [submitting, exit, handleFail, ownFiles, violations]
  );

  useEffect(() => {
    const onFs = () => {
      const on = !!document.fullscreenElement;
      setFullscreen(on);
      if (!on) void report("FULLSCREEN");
    };
    const onVisibility = () => {
      if (document.hidden) void report("TAB");
    };
    const onBlur = () => {
      // Clicking into the live preview (an iframe) moves focus out of the
      // page without leaving it — that's fine.
      setTimeout(() => {
        if (document.hidden) return;
        if (document.activeElement instanceof HTMLIFrameElement) return;
        if (!document.hasFocus()) void report("WINDOW");
      }, 50);
    };
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const devtools =
        e.key === "F12" ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && ["i", "j", "c", "k"].includes(k)) ||
        ((e.ctrlKey || e.metaKey) && k === "u");
      if (devtools) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (e.key === "Escape") setLiveOpen(false);
      if ((e.ctrlKey || e.metaKey) && k === "s") {
        e.preventDefault();
        void save();
      }
    };
    const onMenu = (e: MouseEvent) => e.preventDefault();
    const onUnload = (e: BeforeUnloadEvent) => {
      if (leaving.current) return;
      e.preventDefault();
    };
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("contextmenu", onMenu);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("contextmenu", onMenu);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [report, save]);

  // Clock, heartbeat (picks up a longer time from the organiser) and time up.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const t = setInterval(async () => {
      const r = await challengeHeartbeat(id).catch(() => null);
      if (!r) return;
      if (r.ok) setEndsAt(r.endsAt);
      else handleFail(r);
    }, HEARTBEAT_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- id fields are stable for the arena's life
  }, [handleFail]);

  const left = new Date(endsAt).getTime() - now;
  const timeUpFired = useRef(false);
  useEffect(() => {
    if (left > 0 || timeUpFired.current) return;
    timeUpFired.current = true;
    void (async () => {
      await save();
      void exit("TIME_UP");
    })();
  }, [left, save, exit]);

  async function backToFullscreen() {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      await (navigator as Navigator & { keyboard?: { lock?: (k: string[]) => Promise<void> } }).keyboard
        ?.lock?.(["Escape"])
        .catch(() => undefined);
      setWarning(null);
    } catch {
      toast.error("Allow full screen to continue.");
    }
  }

  async function submit() {
    setSubmitting(true);
    try {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      const r = await submitChallengeWork({ ...id, files: ownFiles() });
      if (r.ok) {
        try {
          localStorage.removeItem(backupKey);
        } catch {
          /* ignore */
        }
        void exit("SUBMITTED");
      }
      else {
        handleFail(r);
        if (r.reason === "BAD_FILES") toast.error("Some files couldn't be saved — check the file names.");
      }
    } catch {
      toast.error("No connection — your work is still here. Try again.");
    } finally {
      setSubmitting(false);
      setConfirm(null);
    }
  }

  // ── Files ──────────────────────────────────────────────────────────
  function removeEntries(names: string[]) {
    const gone = new Set(names);
    const next = filesRef.current.filter((f) => !gone.has(f.name));
    commit(next);
    if (gone.has(active)) setActive(next.find((f) => isText(f.name))?.name ?? "");
    scheduleSave();
  }

  const file = files.find((f) => f.name === active);
  const warned = violations > 0;
  const blocked = !fullscreen || warning !== null;

  // Drag the divider between the editor and the output. While dragging, an
  // overlay covers the output iframe, which would otherwise swallow the mouse.
  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const area = workRef.current?.getBoundingClientRect();
    if (!area) return;
    setDragging(true);
    const move = (ev: PointerEvent) => {
      const pct = ((area.right - ev.clientX) / area.width) * 100;
      setPreviewWidth(Math.min(80, Math.max(15, pct)));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDragging(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <div className="flex h-dvh flex-col bg-[#1e1e1e] text-slate-100">
      <header className="flex shrink-0 items-center gap-3 border-b border-white/10 bg-[#181818] px-3 py-2 select-none">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/siu_wordmark_white.png" alt="SIU" className="hidden h-6 w-auto sm:block" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{initial.title}</p>
          <p className="truncate text-xs text-slate-400">Team leader: {seat.fullName}</p>
        </div>
        {/* What everyone in the room looks at: whose screen this is, and the time left. */}
        <div className="flex shrink-0 items-center gap-2">
          <span className="flex items-center gap-2 rounded-lg bg-[#294898] px-3 py-1.5 text-base font-bold tracking-wide text-white">
            <School className="size-4" /> {initial.className}
          </span>
          <span
            className={cn(
              "flex items-center gap-2 rounded-lg px-3 py-1.5 font-mono text-xl font-bold tabular-nums",
              left < 5 * 60_000 ? "animate-pulse bg-red-600 text-white" : "bg-white/10 text-white"
            )}
            title="Time left"
          >
            <Clock className="size-4" /> {formatDuration(left)}
          </span>
        </div>
        <span
          className={cn(
            "flex items-center gap-1.5 rounded-md px-2 py-1 text-xs",
            warned ? "bg-amber-500/15 text-amber-300" : "bg-emerald-500/15 text-emerald-300"
          )}
          title="Leaving the challenge twice locks your editor"
        >
          <ShieldAlert className="size-3.5" /> {warned ? "Warning used" : "No warnings"}
        </span>
        <span className="hidden text-xs text-slate-400 md:block">
          {saveState === "saving" ? (
            <Loader2 className="inline size-3 animate-spin" />
          ) : saveState === "saved" ? (
            <>
              <Check className="inline size-3 text-emerald-400" /> Saved
            </>
          ) : saveState === "error" ? (
            <span className="text-amber-300" title="Your work is kept on this computer and saved when the internet is back">
              {online ? "Slow internet — saving again soon" : "Offline — work kept on this computer"}
            </span>
          ) : (
            "Editing…"
          )}
        </span>
        <button
          onClick={() => void save()}
          className="flex items-center gap-1.5 rounded-md border border-white/15 px-2.5 py-1.5 text-xs hover:bg-white/10"
        >
          <Save className="size-3.5" /> Save
        </button>
        <button
          onClick={() => setConfirm({ kind: "submit" })}
          className="flex items-center gap-1.5 rounded-md bg-[#2fa866] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#268a54]"
        >
          <Send className="size-3.5" /> Submit
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        {showTask && (
          <aside className="flex w-72 shrink-0 flex-col border-r border-white/10 bg-[#181818]">
            <div className="max-h-[55%] overflow-y-auto border-b border-white/10 p-4 select-text">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-400">
                <FileText className="size-3.5" /> TASK
              </p>
              <p className="text-sm leading-relaxed whitespace-pre-wrap text-slate-200">{initial.instructions}</p>
              {initial.imageDataUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={initial.imageDataUrl} alt="Expected result" className="mt-3 rounded-md border border-white/10" />
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <FileExplorer
                files={files}
                language={initial.language}
                active={active}
                locked={false}
                protectedNames={protectedNames}
                onOpen={setActive}
                onCreateFile={(path) => {
                  commit([...filesRef.current, { name: path, content: "" }]);
                  setActive(path);
                  scheduleSave();
                }}
                onCreateFolder={(path) => {
                  commit([...filesRef.current, { name: `${path}/`, content: "" }]);
                  scheduleSave();
                }}
                onUpload={() => toast.info("Pictures can't be uploaded in a challenge.")}
                onDeleteFile={(name) => {
                  if (isText(name) && filesRef.current.filter((f) => isText(f.name)).length <= 1)
                    return toast.error("You need at least one code file.");
                  setConfirm({ kind: "delete", names: [name], label: name });
                }}
                onDeleteFolder={(path) => {
                  const inside = filesRef.current
                    .filter((f) => f.name === `${path}/` || f.name.startsWith(`${path}/`))
                    .map((f) => f.name);
                  if (!filesRef.current.some((f) => isText(f.name) && !inside.includes(f.name)))
                    return toast.error("You need at least one code file outside this folder.");
                  setConfirm({ kind: "delete", names: inside, label: `${path}/ and everything in it` });
                }}
              />
            </div>
          </aside>
        )}

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-9 shrink-0 items-center gap-1 border-b border-white/10 bg-[#252526] px-2">
            <button
              onClick={() => setShowTask((v) => !v)}
              className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              aria-label={showTask ? "Hide task and files" : "Show task and files"}
            >
              {showTask ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
            </button>
            <button
              onClick={() => setView("code")}
              className={cn(
                "flex h-full items-center gap-1.5 border-b-2 px-3 text-xs",
                view === "code" ? "border-[#73e89c] text-white" : "border-transparent text-slate-400 hover:text-white"
              )}
            >
              <Code2 className="size-3.5" /> <span className="max-w-48 truncate">{active || "No file open"}</span>
            </button>
            {initial.sample && (
              <button
                onClick={() => setView("design")}
                className={cn(
                  "flex h-full items-center gap-1.5 border-b-2 px-3 text-xs",
                  view === "design" ? "border-[#73e89c] text-white" : "border-transparent text-slate-400 hover:text-white"
                )}
              >
                <Sparkles className="size-3.5 text-amber-300" /> Expected design
              </button>
            )}
            {view === "code" && meta.run === "web" && (
              <button
                onClick={() => setLiveOpen(true)}
                className="ml-auto flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <MonitorPlay className="size-3.5" /> Live server
              </button>
            )}
            {view === "code" && meta.run !== "none" && (
              <button
                onClick={() => setShowPreview((v) => !v)}
                className={cn(meta.run === "web" ? "" : "ml-auto", "flex items-center gap-1 rounded px-2 py-1 text-xs text-slate-400 hover:bg-white/10 hover:text-white")}
              >
                {showPreview ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                {showPreview ? "Hide output" : "Show output"}
              </button>
            )}
          </div>
          {view === "design" && initial.sample ? (
            <div className="flex min-h-0 flex-1 flex-col bg-white">
              <p className="shrink-0 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
                This is what your page should look like. Build it in your own files — copying from here isn&apos;t possible.
              </p>
              <div className="min-h-0 flex-1">
                <LivePreview files={withAssets(initial.sample, assets)} mode={meta.run === "console" ? "console" : "web"} />
              </div>
            </div>
          ) : (
          <div ref={workRef} className="flex min-h-0 flex-1">
            <div className="min-w-0 flex-1">
              {file ? (
                isImageFile(file.name) ? (
                  <ImageViewer name={file.name} dataUrl={file.content} />
                ) : (
                  <CodeEditor
                    key={file.name}
                    path={`challenge/${token}/${file.name}`}
                    value={file.content}
                    onChange={onType}
                    ownClipboardOnly
                    onBlocked={(kind) => {
                      if (kind === "stale") toast.info("Copy that code again from your own file, then paste.");
                      else void report("PASTE");
                    }}
                  />
                )
              ) : (
                <p className="p-6 text-sm text-slate-400">Open or create a file on the left.</p>
              )}
            </div>
            {showPreview && meta.run !== "none" && (
              <>
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Drag to resize the output"
                  onPointerDown={startResize}
                  onDoubleClick={() => setPreviewWidth(42)}
                  className="group flex w-1.5 shrink-0 cursor-col-resize items-center justify-center bg-[#1e1e1e] hover:bg-[#73e89c]/60"
                  title="Drag to resize · double-click to reset"
                >
                  <span className="h-8 w-0.5 rounded bg-white/30 group-hover:bg-white" />
                </div>
                <div className="shrink-0 bg-white" style={{ width: `${previewWidth}%` }}>
                  <LivePreview
                    files={files}
                    mode={meta.run}
                    onOpenTab={meta.run === "web" ? () => setLiveOpen(true) : undefined}
                  />
                </div>
              </>
            )}
          </div>
          )}
        </main>
      </div>

      {dragging && <div className="fixed inset-0 z-40 cursor-col-resize" />}

      {liveOpen && meta.run === "web" && (
        <div className="fixed inset-0 z-40 flex flex-col bg-white">
          <div className="flex h-10 shrink-0 items-center gap-2 bg-[#1e1e1e] px-3 text-xs text-slate-300">
            <MonitorPlay className="size-4 text-[#73e89c]" />
            <span className="font-semibold text-white">Live server</span>
            <span className="text-slate-400">updates while you type</span>
            <button
              onClick={() => setLiveOpen(false)}
              className="ml-auto flex items-center gap-1 rounded bg-white/10 px-2.5 py-1 text-white hover:bg-white/20"
            >
              <X className="size-3.5" /> Back to editor
            </button>
          </div>
          <div className="min-h-0 flex-1">
            <LivePreview files={files} mode="web" />
          </div>
        </div>
      )}

      {blocked && !confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center text-slate-900 shadow-2xl">
            <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-amber-100 text-amber-600">
              <AlertTriangle className="size-7" />
            </span>
            <p className="mt-4 text-lg font-bold">{warning ? "Warning — this was your one chance" : "Go back to full screen"}</p>
            {warning && (
              <p className="mt-1 text-sm font-medium text-amber-700">
                {warning}. The organiser can see this.
              </p>
            )}
            <p className="mt-3 text-sm text-slate-600">
              {violations + 1 >= VIOLATION_LOCK_AT
                ? "If you leave full screen, the tab or the window again, your editor locks and you can't continue."
                : "Stay in full screen until you submit."}
            </p>
            <button
              onClick={backToFullscreen}
              className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#294898] font-semibold text-white hover:bg-[#1d3578]"
            >
              <Maximize className="size-4" /> Back to full screen
            </button>
          </div>
        </div>
      )}

      {confirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-slate-900 shadow-2xl">
            {confirm.kind === "submit" ? (
              <>
                <p className="text-lg font-bold">Submit your work?</p>
                <p className="mt-2 text-sm text-slate-600">After you submit you can&apos;t change your code any more.</p>
              </>
            ) : (
              <>
                <p className="text-lg font-bold">Delete {confirm.label}?</p>
                <p className="mt-2 text-sm text-slate-600">This can&apos;t be undone.</p>
              </>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setConfirm(null)}
                disabled={submitting}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  if (confirm.kind === "submit") void submit();
                  else {
                    removeEntries(confirm.names);
                    setConfirm(null);
                  }
                }}
                disabled={submitting}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white",
                  confirm.kind === "submit" ? "bg-[#2fa866] hover:bg-[#268a54]" : "bg-red-600 hover:bg-red-700"
                )}
              >
                {submitting && <Loader2 className="size-4 animate-spin" />}
                {confirm.kind === "submit" ? "Yes, submit" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
