"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Code2,
  Eye,
  FileCode2,
  FilePlus2,
  Files,
  Loader2,
  Lock,
  LogIn,
  PanelRightClose,
  PanelRightOpen,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CodeEditor } from "@/components/coding/code-editor";
import { LivePreview } from "@/components/coding/live-preview";
import { FileIcon } from "@/components/coding/file-icon";
import { LANGUAGE_META, fileNameError, type CodingFile } from "@/lib/coding";
import type { CodingTaskPublicInfo, CodingWorkspace } from "@/lib/coding-server";
import { cn } from "@/lib/utils";
import { openMyWorkspace, saveMyWork, submitMyWork, type SaveResult } from "./actions";

const AUTOSAVE_MS = 1500;

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function formatLeft(ms: number) {
  if (ms <= 0) return "Deadline passed";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}m left`;
  if (h > 0) return `${h}h ${m}m left`;
  return `${m}:${String(sec).padStart(2, "0")} left`;
}

function formatDeadline(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

const REASON_TEXT: Record<string, string> = {
  NO_MATCH: "We couldn't find you in this class. Check your student ID.",
  NOT_FOUND: "This assignment link doesn't exist.",
  UNAVAILABLE: "This assignment is no longer open.",
  LOCKED: "Too many tries. Please wait a few minutes and try again.",
  INVALID: "Please enter your student ID.",
};

export function CodingWorkspaceClient({ token, info }: { token: string; info: CodingTaskPublicInfo }) {
  const [identity, setIdentity] = useState<{ studentNo: string; last4: string } | null>(null);
  const [workspace, setWorkspace] = useState<CodingWorkspace | null>(null);

  if (!workspace || !identity) {
    return (
      <Gate
        token={token}
        info={info}
        onOpen={(id, ws) => {
          setIdentity(id);
          setWorkspace(ws);
        }}
      />
    );
  }
  return <Workspace token={token} info={info} identity={identity} initial={workspace} />;
}

/* ───────────────────────────── Gate ───────────────────────────── */

function Gate({
  token,
  info,
  onOpen,
}: {
  token: string;
  info: CodingTaskPublicInfo;
  onOpen: (id: { studentNo: string; last4: string }, ws: CodingWorkspace) => void;
}) {
  const now = useNow();
  const [studentNo, setStudentNo] = useState("");
  const [last4, setLast4] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = new Date(info.deadline).getTime() - now;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!studentNo.trim()) return setError(REASON_TEXT.INVALID);
    if (info.requirePhone && !/^\d{4}$/.test(last4)) return setError("Enter the last 4 digits of your phone number.");
    setBusy(true);
    setError(null);
    try {
      const res = await openMyWorkspace({ token, studentNo: studentNo.trim(), last4: info.requirePhone ? last4 : "" });
      if (res.ok) onOpen({ studentNo: studentNo.trim(), last4: info.requirePhone ? last4 : "" }, res.workspace);
      else
        setError(
          res.reason === "LOCKED"
            ? `Too many tries. Try again in ${res.retryInMinutes ?? 15} minute(s).`
            : REASON_TEXT[res.reason] ?? "Something went wrong."
        );
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#0d1117] p-4 text-slate-100">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_10%,rgba(56,139,253,0.25),transparent_40%),radial-gradient(circle_at_80%_90%,rgba(115,232,156,0.18),transparent_40%)]" />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.03)_1px,transparent_1px)] bg-[size:32px_32px]" />

      <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#161b22]/90 shadow-2xl backdrop-blur">
        <div className="flex items-center gap-1.5 border-b border-white/10 bg-[#0d1117] px-4 py-2.5">
          <span className="size-3 rounded-full bg-[#ff5f57]" />
          <span className="size-3 rounded-full bg-[#febc2e]" />
          <span className="size-3 rounded-full bg-[#28c840]" />
          <span className="ml-2 font-mono text-xs text-slate-500">~/{info.courseName.toLowerCase().replace(/\s+/g, "-")}</span>
        </div>
        <div className="flex flex-col gap-5 p-6">
          <div className="flex items-start gap-3">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 shadow-lg shadow-indigo-500/30">
              <Code2 className="size-6" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg leading-tight font-semibold">{info.instructionTitle}</h1>
              <p className="mt-1 text-sm text-slate-400">
                {info.assessmentTitle} · {info.courseName}
              </p>
              <p className="text-xs text-slate-500">
                {info.classLabel} · {info.lecturerName}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg border border-white/10 bg-white/5 p-2.5">
              <div className="text-slate-500">Language</div>
              <div className="mt-0.5 font-semibold text-slate-200">{info.languageLabel}</div>
            </div>
            <div className={cn("rounded-lg border p-2.5", left > 0 ? "border-white/10 bg-white/5" : "border-red-500/40 bg-red-500/10")}>
              <div className="flex items-center gap-1 text-slate-500">
                <Clock className="size-3" /> Deadline
              </div>
              <div className="mt-0.5 font-semibold text-slate-200">{formatDeadline(info.deadline)}</div>
              <div className={cn("font-mono", left > 0 ? "text-emerald-400" : "text-red-400")}>{formatLeft(left)}</div>
            </div>
          </div>

          {info.unavailable ? (
            <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
              <Lock className="size-4" /> This assignment is no longer open.
            </div>
          ) : (
            <form onSubmit={submit} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="text-slate-300">Student ID</span>
                <Input
                  value={studentNo}
                  onChange={(e) => setStudentNo(e.target.value)}
                  placeholder="e.g. CMS26001"
                  autoFocus
                  autoComplete="off"
                  className="h-11 border-white/15 bg-[#0d1117] font-mono text-slate-100 placeholder:text-slate-600"
                />
              </label>
              {info.requirePhone && (
                <label className="flex flex-col gap-1.5 text-sm">
                  <span className="text-slate-300">Last 4 digits of your phone</span>
                  <Input
                    value={last4}
                    onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    inputMode="numeric"
                    placeholder="••••"
                    className="h-11 border-white/15 bg-[#0d1117] font-mono tracking-[0.5em] text-slate-100"
                  />
                </label>
              )}
              {error && (
                <div className="flex items-center gap-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
                  <AlertTriangle className="size-4 shrink-0" /> {error}
                </div>
              )}
              <Button type="submit" disabled={busy} className="h-11 bg-gradient-to-r from-sky-500 to-indigo-600 text-white hover:opacity-90">
                {busy ? <Loader2 className="size-4 animate-spin" /> : <LogIn className="size-4" />}
                {left > 0 ? "Open my editor" : "View my work"}
              </Button>
              <p className="flex items-center gap-1.5 text-xs text-slate-500">
                <ShieldAlert className="size-3.5" /> Copy &amp; paste is disabled. Your work saves automatically.
              </p>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}

/* ─────────────────────────── Workspace ─────────────────────────── */

type SaveState = "saved" | "dirty" | "saving" | "error";

function Workspace({
  token,
  info,
  identity,
  initial,
}: {
  token: string;
  info: CodingTaskPublicInfo;
  identity: { studentNo: string; last4: string };
  initial: CodingWorkspace;
}) {
  const meta = LANGUAGE_META[initial.language];
  const now = useNow();
  const [files, setFiles] = useState<CodingFile[]>(initial.files);
  const [openTabs, setOpenTabs] = useState<string[]>(() => initial.files.slice(0, 3).map((f) => f.name));
  const [active, setActive] = useState<string>(initial.files[0]?.name ?? "");
  const [sideView, setSideView] = useState<"files" | "task">("task");
  const [showPreview, setShowPreview] = useState(meta.run !== "none");
  const [mobilePane, setMobilePane] = useState<"code" | "preview" | "side">("code");
  const [locked, setLocked] = useState(initial.locked);
  const [status, setStatus] = useState(initial.status);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(initial.lastSavedAt);
  const [pasteAttempts, setPasteAttempts] = useState(0);
  const [newFileName, setNewFileName] = useState<string | null>(null);
  const [newFileError, setNewFileError] = useState<string | null>(null);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [previewWidth, setPreviewWidth] = useState(44); // % of the work area

  const deadlineMs = new Date(initial.deadline).getTime();
  const left = deadlineMs - now;
  const isLocked = locked || left <= 0;

  const filesRef = useRef(files);
  const pasteRef = useRef(pasteAttempts);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const queued = useRef(false);
  useEffect(() => {
    filesRef.current = files;
    pasteRef.current = pasteAttempts;
  });

  function handleSaveError(res: Extract<SaveResult, { ok: false }>) {
    setSaveState("error");
    if (res.reason === "DEADLINE") {
      setLocked(true);
      toast.error("The deadline has passed — your last saved version is what your lecturer will review.");
    } else if (res.reason === "SUBMITTED") {
      setLocked(true);
      setStatus("SUBMITTED");
    } else if (res.reason === "INVALID") {
      toast.error("Couldn't save: a file is too large or has an invalid name.");
    }
  }

  // Saves the current files. Kept in a ref so timers/effects always call
  // the latest version (it re-runs itself when a change came in mid-save).
  const flushRef = useRef<() => Promise<void>>(async () => {});
  async function flush() {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (inFlight.current) {
      queued.current = true;
      return;
    }
    inFlight.current = true;
    setSaveState("saving");
    try {
      const res = await saveMyWork({
        token,
        studentNo: identity.studentNo,
        last4: identity.last4,
        files: filesRef.current,
        pasteAttempts: pasteRef.current,
      });
      if (res.ok) {
        setLastSavedAt(res.savedAt);
        setSaveState(queued.current ? "dirty" : "saved");
      } else handleSaveError(res);
    } catch {
      setSaveState("error");
    } finally {
      inFlight.current = false;
      if (queued.current) {
        queued.current = false;
        void flushRef.current();
      }
    }
  }
  useEffect(() => {
    flushRef.current = flush;
  });

  function scheduleSave() {
    setSaveState("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flushRef.current(), AUTOSAVE_MS);
  }

  // Save right before the deadline, then lock.
  useEffect(() => {
    if (isLocked) return;
    const ms = deadlineMs - Date.now() - 3000;
    if (ms <= 0) return;
    const t = setTimeout(() => void flushRef.current(), ms);
    return () => clearTimeout(t);
  }, [deadlineMs, isLocked]);

  // Ctrl/Cmd+S saves now; warn before leaving with unsaved changes.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!isLocked) void flushRef.current();
      }
    }
    function onUnload(e: BeforeUnloadEvent) {
      if (saveState === "dirty" || saveState === "saving") e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [isLocked, saveState]);

  const activeFile = files.find((f) => f.name === active);

  function updateActive(content: string) {
    if (isLocked) return;
    setFiles((prev) => prev.map((f) => (f.name === active ? { ...f, content } : f)));
    scheduleSave();
  }

  function openFile(name: string) {
    setActive(name);
    setOpenTabs((tabs) => (tabs.includes(name) ? tabs : [...tabs, name]));
    setMobilePane("code");
  }

  function closeTab(name: string) {
    setOpenTabs((tabs) => {
      const next = tabs.filter((t) => t !== name);
      if (active === name) setActive(next[next.length - 1] ?? "");
      return next;
    });
  }

  function createFile() {
    if (newFileName === null) return;
    const err = fileNameError(newFileName, initial.language, files.map((f) => f.name));
    if (err) return setNewFileError(err);
    const name = newFileName.trim();
    setFiles((prev) => [...prev, { name, content: "" }]);
    setNewFileName(null);
    setNewFileError(null);
    openFile(name);
    scheduleSave();
  }

  function deleteFile(name: string) {
    if (files.length <= 1) return toast.error("You need at least one file.");
    if (!window.confirm(`Delete ${name}? This can't be undone.`)) return;
    setFiles((prev) => prev.filter((f) => f.name !== name));
    closeTab(name);
    scheduleSave();
  }

  const lastWarn = useRef(0);
  const onBlocked = useCallback((kind: "paste" | "copy" | "drop") => {
    setPasteAttempts((n) => n + 1);
    if (Date.now() - lastWarn.current > 2500) {
      lastWarn.current = Date.now();
      toast.warning(
        kind === "copy"
          ? "Copying is disabled in this assignment."
          : "Pasting is disabled — type your own code. Attempts are recorded for your lecturer."
      );
    }
  }, []);

  async function doSubmit() {
    setSubmitting(true);
    try {
      const res = await submitMyWork({
        token,
        studentNo: identity.studentNo,
        last4: identity.last4,
        files: filesRef.current,
        pasteAttempts: pasteRef.current,
      });
      if (res.ok) {
        setLastSavedAt(res.savedAt);
        setSaveState("saved");
        setStatus("SUBMITTED");
        setLocked(true);
        setSubmitOpen(false);
        toast.success("Submitted! Your lecturer can now review your work.");
      } else handleSaveError(res);
    } catch {
      toast.error("Couldn't submit. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  // Drag the divider between editor and preview.
  const workRef = useRef<HTMLDivElement>(null);
  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const area = workRef.current?.getBoundingClientRect();
    if (!area) return;
    const move = (ev: PointerEvent) => {
      const pct = ((area.right - ev.clientX) / area.width) * 100;
      setPreviewWidth(Math.min(75, Math.max(20, pct)));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  const urgent = !isLocked && left < 10 * 60 * 1000;
  const previewMode = meta.run === "none" ? null : meta.run;
  const previewFiles = useMemo(() => files, [files]);

  const sidePanel = (
    <div className="flex h-full flex-col bg-[#252526] text-[#cccccc]">
      <div className="flex border-b border-black/30 text-[11px] font-semibold tracking-wide uppercase">
        <button
          type="button"
          onClick={() => setSideView("task")}
          className={cn("flex-1 px-3 py-2", sideView === "task" ? "border-b-2 border-sky-400 text-white" : "text-slate-400 hover:text-white")}
        >
          Task
        </button>
        <button
          type="button"
          onClick={() => setSideView("files")}
          className={cn("flex-1 px-3 py-2", sideView === "files" ? "border-b-2 border-sky-400 text-white" : "text-slate-400 hover:text-white")}
        >
          Explorer
        </button>
      </div>

      {sideView === "task" ? (
        <div className="flex-1 overflow-auto p-4 text-sm leading-relaxed">
          <h2 className="text-base font-semibold text-white">{initial.instructionTitle}</h2>
          <div className="mt-1 mb-3 text-xs text-slate-400">
            {meta.label} · due {formatDeadline(initial.deadline)}
          </div>
          <p className="whitespace-pre-wrap text-slate-300">{initial.instructions}</p>
          {initial.imageDataUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={initial.imageDataUrl}
              alt="Assignment reference"
              className="mt-4 w-full cursor-zoom-in rounded-lg border border-white/10"
              onClick={() => window.open(initial.imageDataUrl!, "_blank")}
            />
          )}
          {meta.run === "none" && (
            <p className="mt-4 rounded-md border border-white/10 bg-white/5 p-2.5 text-xs text-slate-400">
              {meta.label} can&apos;t run inside the browser — write your code here and your lecturer will review it.
            </p>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-auto py-1 text-[13px]">
          <div className="flex items-center justify-between px-3 py-1 text-[11px] font-semibold text-slate-400 uppercase">
            <span>Files</span>
            {!isLocked && (
              <button
                type="button"
                title="New file"
                onClick={() => {
                  setNewFileName("");
                  setNewFileError(null);
                }}
                className="rounded p-1 hover:bg-white/10 hover:text-white"
              >
                <FilePlus2 className="size-4" />
              </button>
            )}
          </div>
          {newFileName !== null && (
            <div className="px-2 pb-2">
              <input
                autoFocus
                value={newFileName}
                onChange={(e) => {
                  setNewFileName(e.target.value);
                  setNewFileError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") createFile();
                  if (e.key === "Escape") setNewFileName(null);
                }}
                onBlur={() => !newFileName && setNewFileName(null)}
                placeholder={`name.${meta.extensions[0]}`}
                className="w-full rounded border border-sky-500 bg-[#3c3c3c] px-2 py-1 font-mono text-xs text-white outline-none"
              />
              {newFileError && <p className="mt-1 text-[11px] text-red-400">{newFileError}</p>}
            </div>
          )}
          {files.map((f) => (
            <div
              key={f.name}
              className={cn(
                "group flex cursor-pointer items-center gap-2 px-3 py-1",
                f.name === active ? "bg-[#37373d] text-white" : "hover:bg-[#2a2d2e]"
              )}
              onClick={() => openFile(f.name)}
            >
              <FileIcon name={f.name} />
              <span className="flex-1 truncate">{f.name}</span>
              {!isLocked && (
                <button
                  type="button"
                  title={`Delete ${f.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteFile(f.name);
                  }}
                  className="rounded p-0.5 opacity-0 group-hover:opacity-100 hover:bg-white/10"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </div>
          ))}
          <p className="px-3 pt-3 text-[11px] text-slate-500">Allowed: {meta.extensions.map((e) => "." + e).join(" ")}</p>
        </div>
      )}
    </div>
  );

  const editorArea = (
    <div className="flex h-full min-w-0 flex-col bg-[#1e1e1e]">
      <div className="flex h-9 shrink-0 items-stretch overflow-x-auto bg-[#252526]">
        {openTabs.map((name) => (
          <div
            key={name}
            onClick={() => setActive(name)}
            className={cn(
              "group flex cursor-pointer items-center gap-2 border-r border-black/30 px-3 text-[13px] whitespace-nowrap",
              name === active ? "border-t-2 border-t-sky-400 bg-[#1e1e1e] text-white" : "bg-[#2d2d2d] text-slate-400 hover:text-slate-200"
            )}
          >
            <FileIcon name={name} />
            {name}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                closeTab(name);
              }}
              className="rounded p-0.5 opacity-0 group-hover:opacity-100 hover:bg-white/10"
            >
              <X className="size-3" />
            </button>
          </div>
        ))}
      </div>
      <div className="relative min-h-0 flex-1">
        {activeFile ? (
          <CodeEditor
            path={activeFile.name}
            value={activeFile.content}
            onChange={updateActive}
            readOnly={isLocked}
            blockClipboard
            onBlocked={onBlocked}
            onCursor={(line, col) => setCursor({ line, col })}
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-500">
            <Code2 className="size-10 opacity-40" />
            <p className="text-sm">Open a file from the Explorer</p>
          </div>
        )}
        {isLocked && (
          <div className="pointer-events-none absolute top-3 right-6 flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-xs text-slate-300">
            <Lock className="size-3" /> Read-only
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#1e1e1e] text-[#cccccc] select-none">
      {/* Title bar */}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-black/40 bg-[#323233] px-3">
        <div className="flex size-7 items-center justify-center rounded-md bg-gradient-to-br from-sky-500 to-indigo-600">
          <Code2 className="size-4 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-white">{initial.instructionTitle}</div>
          <div className="truncate text-[11px] text-slate-400">
            {initial.studentName} · {initial.studentNo} · {info.courseName}
          </div>
        </div>

        <div
          className={cn(
            "hidden items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-xs sm:flex",
            isLocked ? "bg-slate-600/40 text-slate-300" : urgent ? "animate-pulse bg-red-500/20 text-red-300" : "bg-emerald-500/15 text-emerald-300"
          )}
          title={`Deadline: ${formatDeadline(initial.deadline)}`}
        >
          <Clock className="size-3.5" /> {status === "SUBMITTED" ? "Submitted" : formatLeft(left)}
        </div>

        {meta.run !== "none" && (
          <button
            type="button"
            onClick={() => setShowPreview((s) => !s)}
            className="hidden rounded p-1.5 text-slate-300 hover:bg-white/10 md:block"
            title={showPreview ? "Hide browser" : "Show browser"}
          >
            {showPreview ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}
          </button>
        )}

        {status === "SUBMITTED" ? (
          <span className="flex items-center gap-1.5 rounded-md bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-300">
            <CheckCircle2 className="size-4" /> Submitted
          </span>
        ) : (
          <Button
            size="sm"
            onClick={() => setSubmitOpen(true)}
            disabled={isLocked}
            className="bg-emerald-600 text-white hover:bg-emerald-500"
          >
            <Send className="size-3.5" /> Submit
          </Button>
        )}
      </header>

      {/* Mobile pane switcher */}
      <div className="flex shrink-0 border-b border-black/40 bg-[#252526] text-xs md:hidden">
        {(
          [
            ["side", BookOpen, "Task & files"],
            ["code", FileCode2, "Code"],
            ...(meta.run !== "none" ? ([["preview", Eye, "Browser"]] as const) : []),
          ] as const
        ).map(([key, Icon, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMobilePane(key)}
            className={cn("flex flex-1 items-center justify-center gap-1.5 py-2", mobilePane === key ? "border-b-2 border-sky-400 text-white" : "text-slate-400")}
          >
            <Icon className="size-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="flex min-h-0 flex-1">
        {/* Activity bar */}
        <nav className="hidden w-12 shrink-0 flex-col items-center gap-1 bg-[#333333] py-2 md:flex">
          <ActivityButton active={sideView === "task"} onClick={() => setSideView("task")} label="Task">
            <BookOpen className="size-5" />
          </ActivityButton>
          <ActivityButton active={sideView === "files"} onClick={() => setSideView("files")} label="Explorer">
            <Files className="size-5" />
          </ActivityButton>
        </nav>

        <aside className={cn("w-full shrink-0 border-r border-black/40 md:block md:w-64", mobilePane === "side" ? "block" : "hidden")}>
          {sidePanel}
        </aside>

        <div ref={workRef} className={cn("min-w-0 flex-1 md:flex", mobilePane === "side" ? "hidden" : "flex")}>
          <div className={cn("min-w-0 flex-1", mobilePane === "preview" ? "hidden md:block" : "block")}>{editorArea}</div>
          {previewMode && showPreview && (
            <>
              <div
                onPointerDown={startResize}
                className="hidden w-1 shrink-0 cursor-col-resize bg-black/40 transition-colors hover:bg-sky-500 md:block"
              />
              <div
                style={{ width: `${previewWidth}%` }}
                className={cn("shrink-0 max-md:!w-full", mobilePane === "preview" ? "block" : "hidden md:block")}
              >
                <LivePreview files={previewFiles} mode={previewMode} />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Status bar */}
      <footer
        className={cn(
          "flex h-6 shrink-0 items-center gap-3 px-3 text-[11px] text-white",
          isLocked ? "bg-[#6c6c6c]" : saveState === "error" ? "bg-[#c4314b]" : "bg-[#007acc]"
        )}
      >
        <span className="flex items-center gap-1">
          {saveState === "saving" ? (
            <>
              <Loader2 className="size-3 animate-spin" /> Saving…
            </>
          ) : saveState === "dirty" ? (
            <>
              <Cloud className="size-3" /> Unsaved changes
            </>
          ) : saveState === "error" ? (
            <>
              <CloudOff className="size-3" /> Not saved — retrying on your next change
            </>
          ) : (
            <>
              <CheckCircle2 className="size-3" />
              {lastSavedAt ? `Saved ${new Date(lastSavedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Saved"}
            </>
          )}
        </span>
        <span className="hidden items-center gap-1 sm:flex">
          <ShieldAlert className="size-3" /> Copy/paste off
          {pasteAttempts > 0 && <span className="rounded bg-white/20 px-1">{pasteAttempts} blocked</span>}
        </span>
        <span className="ml-auto">
          Ln {cursor.line}, Col {cursor.col}
        </span>
        <span className="hidden sm:inline">{meta.label}</span>
        <span className="font-mono sm:hidden">{status === "SUBMITTED" ? "Submitted" : formatLeft(left)}</span>
      </footer>

      {submitOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-xl border border-white/10 bg-[#252526] p-5 text-slate-200 shadow-2xl">
            <div className="flex items-center gap-2 text-base font-semibold text-white">
              <Send className="size-4 text-emerald-400" /> Submit your work?
            </div>
            <p className="mt-2 text-sm text-slate-400">
              You won&apos;t be able to change your code after submitting. Your lecturer will review {files.length} file
              {files.length === 1 ? "" : "s"}.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setSubmitOpen(false)} className="text-slate-300 hover:bg-white/10">
                Keep working
              </Button>
              <Button onClick={doSubmit} disabled={submitting} className="bg-emerald-600 text-white hover:bg-emerald-500">
                {submitting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Submit
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ActivityButton({
  active,
  onClick,
  label,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      onClick={onClick}
      className={cn(
        "flex size-11 items-center justify-center border-l-2",
        active ? "border-white text-white" : "border-transparent text-slate-500 hover:text-white"
      )}
    >
      {children}
    </button>
  );
}
