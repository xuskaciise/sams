"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AlertTriangle,
  ArrowRight,
  Save,
  GraduationCap,
  IdCard,
  BookOpen,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Code2,
  Eye,
  ExternalLink,
  FileCode2,
  Files,
  Loader2,
  Laptop,
  Lock,
  Terminal,
  PanelRightClose,
  PanelRightOpen,
  Send,
  ShieldAlert,
  X,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { CodeEditor, preloadMonaco } from "@/components/coding/code-editor";
import { LivePreview } from "@/components/coding/live-preview";
import { FileIcon } from "@/components/coding/file-icon";
import { FileExplorer } from "@/components/coding/file-explorer";
import { ImageViewer } from "@/components/coding/image-viewer";
import { WelcomeToast } from "@/components/coding/welcome-toast";
import {
  LANGUAGE_META,
  MAX_IMAGE_BYTES,
  PASTE_LOCK_LIMIT,
  baseName,
  fileNameError,
  isFolderEntry,
  isImageFile,
  isPastDeadline,
  isPhoneUserAgent,
  safeUploadName,
  type CodingFile,
} from "@/lib/coding";
import type {
  CodingTaskPublicInfo,
  CodingWorkspace,
} from "@/lib/coding-server";
import { cn } from "@/lib/utils";
import {
  openMyWorkspace,
  pingMyWorkspace,
  reportPasteAttempt,
  saveMyWork,
  submitMyWork,
  type SaveResult,
} from "./actions";
import { useVisibleInterval } from "@/lib/use-visible-interval";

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
  NO_MATCH: "We couldn't find you in this class. Check your student ID — if it's right, give it to your lecturer so they can fix it.",
  NOT_FOUND: "This assignment link doesn't exist.",
  UNAVAILABLE: "This assignment is no longer open.",
  LOCKED: "Too many tries. Please wait a few minutes and try again.",
  INVALID: "Please enter your student ID.",
  OPEN_ELSEWHERE:
    "This student ID is already open on another computer. Continue on that computer, or ask your lecturer to unlock it.",
  DEVICE_IN_USE:
    "This computer was already used to open another student's assignment. Each student must work on their own computer.",
  NOT_USUAL_DEVICE:
    "You must use the same computer you used for your last coding assignment. Open this link on that computer, or ask your lecturer to allow a new one.",
  PHONE: "Coding assignments can't be done on a phone. Please use a laptop or computer.",
};

// Phones/tablets: UA check plus touch + small screen (catches "desktop
// mode" on a phone and iPads that report a Mac).
function detectPhone(): boolean {
  const ua = navigator.userAgent;
  if (isPhoneUserAgent(ua)) return true;
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return true;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches && !window.matchMedia?.("(pointer: fine)").matches;
  return !!coarse && Math.min(window.screen.width, window.screen.height) < 820;
}
const noopSubscribe = () => () => {};
function useIsPhone() {
  return useSyncExternalStore(noopSubscribe, detectPhone, () => false);
}

// The browser's copy of this computer's device key (the server also keeps
// it in an httpOnly cookie).
const DEVICE_STORAGE_KEY = "sams_code_device";
function readDeviceId(): string {
  try {
    return localStorage.getItem(DEVICE_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}
function storeDeviceId(id: string | undefined) {
  if (!id) return;
  try {
    localStorage.setItem(DEVICE_STORAGE_KEY, id);
  } catch {
    // private mode etc. — the cookie still works
  }
}

export function CodingWorkspaceClient({
  token,
  info,
}: {
  token: string;
  info: CodingTaskPublicInfo;
}) {
  const [identity, setIdentity] = useState<{ studentNo: string; last4: string; deviceId: string } | null>(null);
  const [workspace, setWorkspace] = useState<CodingWorkspace | null>(null);
  const isPhone = useIsPhone();
  const [serverSaysPhone, setServerSaysPhone] = useState(false);

  if (isPhone || serverSaysPhone) return <PhoneBlocked info={info} />;

  if (!workspace || !identity) {
    return (
      <Gate
        token={token}
        info={info}
        onPhone={() => setServerSaysPhone(true)}
        onOpen={(id, ws) => {
          setIdentity(id);
          setWorkspace(ws);
        }}
      />
    );
  }
  return (
    <Workspace
      token={token}
      info={info}
      identity={identity}
      initial={workspace}
    />
  );
}

/* ───────────────────────────── Gate ───────────────────────────── */

function Gate({
  token,
  info,
  onPhone,
  onOpen,
}: {
  token: string;
  info: CodingTaskPublicInfo;
  onPhone: () => void;
  onOpen: (
    id: { studentNo: string; last4: string; deviceId: string },
    ws: CodingWorkspace,
  ) => void;
}) {
  const [studentNo, setStudentNo] = useState("");
  const [last4, setLast4] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const deadlineMs = new Date(info.deadline).getTime();
  const [closed, setClosed] = useState(() => isPastDeadline(info.deadline));

  // Download the editor now, while the student is typing their ID.
  useEffect(() => {
    preloadMonaco();
  }, []);
  useEffect(() => {
    if (closed) return;
    const t = setTimeout(
      () => setClosed(true),
      Math.min(Math.max(deadlineMs - Date.now(), 0), 2_147_000_000),
    );
    return () => clearTimeout(t);
  }, [deadlineMs, closed]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!studentNo.trim()) return setError(REASON_TEXT.INVALID);
    if (info.requirePhone && !/^\d{4}$/.test(last4))
      return setError("Enter the last 4 digits of your phone number.");
    setBusy(true);
    setError(null);
    try {
      const res = await openMyWorkspace({
        token,
        studentNo: studentNo.trim(),
        last4: info.requirePhone ? last4 : "",
        deviceId: readDeviceId(),
      });
      storeDeviceId(res.deviceId);
      if (res.ok)
        onOpen(
          {
            studentNo: studentNo.trim(),
            last4: info.requirePhone ? last4 : "",
            deviceId: res.deviceId,
          },
          res.workspace,
        );
      else if (res.reason === "PHONE") onPhone();
      else
        setError(
          res.reason === "LOCKED"
            ? `Too many tries. Try again in ${res.retryInMinutes ?? 15} minute(s).`
            : res.reason === "NOT_USUAL_DEVICE" && res.usualDevice
              ? `You must use the same computer you used for your last coding assignment (${res.usualDevice}). Open this link on that computer, or ask your lecturer to allow a new one.`
              : (REASON_TEXT[res.reason] ?? "Something went wrong."),
        );
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-white px-6 py-10 text-slate-900">
      {/* soft brand backdrop */}
      <div className="pointer-events-none absolute -top-48 -right-40 size-[560px] rounded-full bg-[#73E89C]/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-52 -left-40 size-[600px] rounded-full bg-[#204788]/10 blur-3xl" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(#204788_1px,transparent_1px)] [background-size:22px_22px] opacity-[0.05]" />

      <div className="sams-gate-in relative w-full max-w-[480px]">
        <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_30px_80px_-24px_rgba(32,71,136,0.35)]">
          {/* editor-window title bar */}
          <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/80 px-5 py-3">
            <span className="size-3 rounded-full bg-[#ff5f57]" />
            <span className="size-3 rounded-full bg-[#febc2e]" />
            <span className="size-3 rounded-full bg-[#28c840]" />
            <span className="ml-2 truncate font-mono text-xs text-slate-400">~/coding-assignment</span>
            <span className="ml-auto flex shrink-0 items-center gap-1.5 rounded-full bg-[#204788] px-2.5 py-1 text-[11px] font-semibold text-white">
              <Code2 className="size-3.5" /> {info.languageLabel}
            </span>
          </div>

          <div className="flex flex-col gap-6 px-9 pt-8 pb-8">
            {/* logos */}
            <div className="flex items-center justify-center gap-5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/siu_logo_mark.png" alt="Somali International University" className="size-16 object-contain" />
              <span className="h-10 w-px bg-slate-200" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/fect_logo.png" alt="FECT" className="size-[92px] -my-3 object-contain" />
            </div>

            {/* the assignment */}
            <div className="text-center">
              <span className="inline-block rounded-full bg-[#73E89C]/25 px-3 py-1 text-xs font-semibold text-[#1d7a46]">
                {info.assessmentTitle}
              </span>
              <h1 className="mt-3 text-2xl leading-snug font-bold tracking-tight text-balance text-slate-900">
                {info.instructionTitle}
              </h1>
              <p className="mt-2 text-sm text-slate-500">
                {info.courseName} · <span className="font-medium text-slate-700">{info.classLabel}</span>
              </p>
              <p className="mt-1 flex items-center justify-center gap-1.5 text-xs text-slate-400">
                <GraduationCap className="size-3.5 text-[#204788]" /> {info.lecturerName}
              </p>
            </div>

            <CountdownStrip deadline={deadlineMs} due={formatDeadline(info.deadline)} />

            {info.unavailable ? (
              <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                <Lock className="size-4" /> This assignment is no longer open.
              </div>
            ) : (
              <form onSubmit={submit} className="flex flex-col gap-3">
                <div className="group relative">
                  <IdCard className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-[#204788]" />
                  <input
                    value={studentNo}
                    onChange={(e) => setStudentNo(e.target.value)}
                    placeholder="Your student ID"
                    aria-label="Student ID"
                    autoFocus
                    autoComplete="off"
                    className="h-14 w-full rounded-2xl border border-slate-200 bg-slate-50/60 pl-12 font-mono text-base font-semibold tracking-wide text-slate-900 transition-[border-color,box-shadow,background-color] outline-none placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 hover:border-slate-300 focus:border-[#204788] focus:bg-white focus:ring-4 focus:ring-[#204788]/10"
                  />
                </div>
                {info.requirePhone && (
                  <input
                    value={last4}
                    onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    inputMode="numeric"
                    placeholder="Last 4 digits of your phone"
                    aria-label="Last 4 digits of your phone"
                    className="h-14 w-full rounded-2xl border border-slate-200 bg-slate-50/60 px-4 text-center font-mono text-lg tracking-[0.4em] text-slate-900 outline-none placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-slate-400 focus:border-[#204788] focus:bg-white focus:ring-4 focus:ring-[#204788]/10"
                  />
                )}
                {error && (
                  <div className="flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {error}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="group flex h-14 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#204788] to-[#2d5fae] text-base font-semibold text-white shadow-lg shadow-[#204788]/25 transition-all hover:shadow-xl hover:shadow-[#204788]/30 active:scale-[0.99] disabled:opacity-70"
                >
                  {busy ? <Loader2 className="size-5 animate-spin" /> : <Terminal className="size-5" />}
                  {closed ? "View my work" : "Start coding"}
                  {!busy && <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />}
                </button>
              </form>
            )}

            <div className="flex items-center justify-center gap-4 text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <Cloud className="size-3.5 text-[#2FA866]" /> Autosave
              </span>
              <span className="size-1 rounded-full bg-slate-300" />
              <span className="flex items-center gap-1">
                <Eye className="size-3.5 text-[#204788]" /> Live preview
              </span>
              <span className="size-1 rounded-full bg-slate-300" />
              <span className="flex items-center gap-1">
                <ShieldAlert className="size-3.5 text-red-500" /> Copy &amp; paste off
              </span>
            </div>
            <p className="rounded-lg bg-red-50 px-3 py-2 text-center text-[11px] font-medium text-red-700">
              Pasting is blocked. After {PASTE_LOCK_LIMIT} paste tries your editor locks — only your lecturer can unlock it.
            </p>
          </div>
        </div>

        <p className="mt-5 text-center text-xs text-slate-400">
          Somali International University · Faculty of Engineering &amp; Computer Technology
        </p>
      </div>
    </main>
  );
}

// Compact "time left" strip under the assignment title.
function CountdownStrip({ deadline, due }: { deadline: number; due: string }) {
  const now = useNow();
  const ms = Math.max(0, deadline - now);
  const s = Math.floor(ms / 1000);
  const parts = [
    ["days", Math.floor(s / 86400)],
    ["hrs", Math.floor((s % 86400) / 3600)],
    ["min", Math.floor((s % 3600) / 60)],
    ["sec", s % 60],
  ] as const;
  const urgent = ms > 0 && ms < 3600_000;
  const tone = ms === 0 ? "text-red-500" : urgent ? "text-amber-600" : "text-[#204788]";
  return (
    <div className="rounded-2xl border border-slate-100 bg-slate-50/70 px-4 py-3">
      <div className="mb-2 flex items-center justify-center gap-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
        <Clock className="size-3.5" /> {ms === 0 ? "Closed" : "Time left"} · due {due}
      </div>
      <div className="flex items-start justify-center gap-1.5">
        {parts.map(([label, v], i) => (
          <div key={label} className="flex items-start gap-1.5">
            <div className="flex w-14 flex-col items-center">
              <span className={cn("font-mono text-2xl leading-none font-bold tabular-nums", tone)}>
                {String(v).padStart(2, "0")}
              </span>
              <span className="mt-1 text-[10px] font-medium text-slate-400 uppercase">{label}</span>
            </div>
            {i < parts.length - 1 && <span className={cn("font-mono text-xl leading-none font-bold opacity-30", tone)}>:</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

// A code file (not an image, not an empty-folder entry).
function isTextFile(name: string) {
  return !isFolderEntry(name) && !isImageFile(name);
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
  identity: { studentNo: string; last4: string; deviceId: string };
  initial: CodingWorkspace;
}) {
  const meta = LANGUAGE_META[initial.language];
  // filesRef is the live source of truth (Monaco writes into it on every
  // keystroke without a React render); `files` is a snapshot refreshed a
  // moment after typing pauses, for the explorer and the live preview.
  const filesRef = useRef<CodingFile[]>(initial.files);
  const [files, setFiles] = useState<CodingFile[]>(initial.files);
  // Bumped when a file is deleted, so re-creating the same name starts a
  // fresh Monaco model instead of the old content.
  const [fileGen, setFileGen] = useState<Record<string, number>>({});
  const [openTabs, setOpenTabs] = useState<string[]>(() =>
    initial.files.filter((f) => isTextFile(f.name)).slice(0, 3).map((f) => f.name),
  );
  const [active, setActive] = useState<string>(
    initial.files.find((f) => isTextFile(f.name))?.name ?? "",
  );
  // The lecturer's images (read-only) and the student's images the server
  // already has — those are sent as "" on save so autosave stays small.
  const [protectedNames] = useState(
    () => new Set(initial.assetNames.map((n) => n.toLowerCase())),
  );
  const persistedImages = useRef(
    new Set(initial.files.filter((f) => isImageFile(f.name)).map((f) => f.name)),
  );
  const [sideView, setSideView] = useState<"files" | "task">("task");
  const [showPreview, setShowPreview] = useState(meta.run !== "none");
  const [mobilePane, setMobilePane] = useState<"code" | "preview" | "side">(
    "code",
  );
  const [locked, setLocked] = useState(initial.locked);
  const [status, setStatus] = useState(initial.status);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    initial.lastSavedAt,
  );
  // Paste tries — counted by the SERVER; the PASTE_LOCK_LIMIT-th locks
  // the editor (lockedOut) until the lecturer unlocks it.
  const [pasteAttempts, setPasteAttempts] = useState(initial.pasteAttempts);
  const [lockedOut, setLockedOut] = useState(initial.lockedOut);
  const [pasteWarning, setPasteWarning] = useState<number | null>(null);
  const [cursorStore] = useState(createCursorStore);
  // Where the student is (file + cursor line) — sent with saves and a light
  // ping so the lecturer can follow along live in Review.
  const activeRef = useRef(active);
  const cursorLineRef = useRef(1);
  const presenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [previewWidth, setPreviewWidth] = useState(44); // % of the work area
  const [dragging, setDragging] = useState(false);

  const deadlineMs = new Date(initial.deadline).getTime();
  // One timer flips this at the deadline — no per-second re-render of the
  // whole workspace (the countdown badges tick on their own).
  const [deadlinePassed, setDeadlinePassed] = useState(() =>
    isPastDeadline(initial.deadline),
  );
  useEffect(() => {
    if (deadlinePassed) return;
    const ms = deadlineMs - Date.now();
    const t = setTimeout(
      () => setDeadlinePassed(true),
      Math.min(Math.max(ms, 0), 2_147_000_000),
    );
    return () => clearTimeout(t);
  }, [deadlineMs, deadlinePassed]);
  const isLocked = locked || deadlinePassed;

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const queued = useRef(false);

  function handleSaveError(res: Extract<SaveResult, { ok: false }>) {
    setSaveState("error");
    if (res.reason === "DEADLINE") {
      setLocked(true);
      toast.error(
        "The deadline has passed — your last saved version is what your lecturer will review.",
      );
    } else if (res.reason === "SUBMITTED") {
      setLocked(true);
      setStatus("SUBMITTED");
    } else if (res.reason === "LOCKED_OUT") {
      setLockedOut(true);
    } else if (res.reason === "OTHER_DEVICE") {
      setLocked(true);
      toast.error("This work is open on another computer — changes made here can't be saved.");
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
    const payload = payloadFiles();
    try {
      const res = await saveMyWork({
        token,
        studentNo: identity.studentNo,
        last4: identity.last4,
        deviceId: identity.deviceId,
        files: payload.files,
        activeFile: activeRef.current || undefined,
        cursorLine: cursorLineRef.current,
      });
      if (res.ok) {
        payload.newImages.forEach((n) => persistedImages.current.add(n));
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

  // "Still here" once a minute (only while this tab is visible) — feeds the
  // lecturer's live monitor, and notices if the work was moved to another
  // computer meanwhile.
  function sendPresence() {
    if (presenceTimer.current) clearTimeout(presenceTimer.current);
    presenceTimer.current = setTimeout(() => {
      // A pending autosave will carry the position anyway.
      if (isLocked || timer.current || inFlight.current) return;
      void pingMyWorkspace({
        token,
        studentNo: identity.studentNo,
        last4: identity.last4,
        deviceId: identity.deviceId,
        activeFile: activeRef.current || undefined,
        cursorLine: cursorLineRef.current,
      }).catch(() => {});
    }, 1200);
  }

  useEffect(() => {
    activeRef.current = active;
    sendPresence();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the open file changes
  }, [active]);

  useVisibleInterval(() => {
    if (isLocked) return;
    void pingMyWorkspace({
      token,
      studentNo: identity.studentNo,
      last4: identity.last4,
      deviceId: identity.deviceId,
    })
      .then((r) => {
        if (!r.ok && r.reason === "LOCKED_OUT") {
          setLockedOut(true);
        } else if (!r.ok && r.reason === "OTHER_DEVICE") {
          setLocked(true);
          toast.error("This work is now open on another computer — changes made here can't be saved.");
        }
      })
      .catch(() => {});
  }, 60_000);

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
    filesRef.current = filesRef.current.map((f) =>
      f.name === active ? { ...f, content } : f,
    );
    if (snapTimer.current) clearTimeout(snapTimer.current);
    snapTimer.current = setTimeout(() => setFiles(filesRef.current), 250);
    scheduleSave();
  }

  function commitFiles(next: CodingFile[]) {
    filesRef.current = next;
    setFiles(next);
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

  // What goes to the server: no lecturer assets, and images it already has
  // as "" (it keeps their content).
  function payloadFiles() {
    const newImages: string[] = [];
    const out = filesRef.current
      .filter((f) => !protectedNames.has(f.name.toLowerCase()))
      .map((f) => {
        if (!isFolderEntry(f.name) && isImageFile(f.name)) {
          if (persistedImages.current.has(f.name)) return { name: f.name, content: "" };
          newImages.push(f.name);
        }
        return f;
      });
    return { files: out, newImages };
  }

  function createFile(path: string) {
    if (isLocked) return;
    commitFiles([...filesRef.current, { name: path, content: "" }]);
    openFile(path);
    scheduleSave();
  }

  function createFolder(path: string) {
    if (isLocked) return;
    commitFiles([...filesRef.current, { name: `${path}/`, content: "" }]);
    scheduleSave();
  }

  async function uploadImages(parent: string, list: FileList) {
    if (isLocked) return;
    const picked = Array.from(list);
    const tooBig = picked.filter((f) => f.size > MAX_IMAGE_BYTES);
    if (tooBig.length)
      toast.error(`Too big (max 500KB each): ${tooBig.map((f) => f.name).join(", ")}`);
    const loaded = await Promise.all(
      picked
        .filter((f) => f.size <= MAX_IMAGE_BYTES)
        .map(
          (file) =>
            new Promise<CodingFile | null>((resolve) => {
              const reader = new FileReader();
              reader.onload = () =>
                resolve({ name: safeUploadName(file.name), content: String(reader.result) });
              reader.onerror = () => resolve(null);
              reader.readAsDataURL(file);
            }),
        ),
    );
    let next = filesRef.current;
    const added: string[] = [];
    for (const img of loaded) {
      if (!img) continue;
      const names = next.map((f) => f.name);
      let path = parent ? `${parent}/${img.name}` : img.name;
      for (let i = 2; names.some((n) => n.toLowerCase() === path.toLowerCase()); i++) {
        const renamed = img.name.replace(/(\.[^.]+)$/, `-${i}$1`);
        path = parent ? `${parent}/${renamed}` : renamed;
      }
      const err = fileNameError(path, initial.language, names);
      if (err) {
        toast.error(`${img.name}: ${err}`);
        continue;
      }
      next = [...next, { name: path, content: img.content }];
      added.push(path);
    }
    if (!added.length) return;
    commitFiles(next);
    openFile(added[0]);
    toast.success(
      added.length === 1 ? `Added ${added[0]}` : `Added ${added.length} images`,
    );
    void flushRef.current();
  }

  function removeEntries(names: string[]) {
    const gone = new Set(names);
    commitFiles(filesRef.current.filter((f) => !gone.has(f.name)));
    setFileGen((g) => {
      const n = { ...g };
      for (const name of names) n[name] = (n[name] ?? 0) + 1;
      return n;
    });
    for (const name of names) persistedImages.current.delete(name);
    setOpenTabs((tabs) => {
      const nextTabs = tabs.filter((t) => !gone.has(t));
      if (gone.has(active)) setActive(nextTabs[nextTabs.length - 1] ?? "");
      return nextTabs;
    });
    scheduleSave();
  }

  function deleteFile(name: string) {
    if (protectedNames.has(name.toLowerCase())) return;
    const textFiles = files.filter((f) => isTextFile(f.name));
    if (isTextFile(name) && textFiles.length <= 1)
      return toast.error("You need at least one code file.");
    if (!window.confirm(`Delete ${name}? This can't be undone.`)) return;
    removeEntries([name]);
  }

  function deleteFolder(path: string) {
    const inside = filesRef.current
      .filter((f) => f.name === `${path}/` || f.name.startsWith(`${path}/`))
      .map((f) => f.name);
    if (inside.some((n) => protectedNames.has(n.toLowerCase()))) return;
    const remainingText = filesRef.current.filter(
      (f) => isTextFile(f.name) && !inside.includes(f.name),
    );
    if (remainingText.length === 0)
      return toast.error("You need at least one code file.");
    const count = inside.filter((n) => !isFolderEntry(n)).length;
    if (
      !window.confirm(
        `Delete the folder ${path}${count ? ` and the ${count} file${count === 1 ? "" : "s"} in it` : ""}? This can't be undone.`,
      )
    )
      return;
    removeEntries(inside);
  }

  const lastWarn = useRef(0);
  const lastPaste = useRef(0);
  const reporting = useRef(false);
  async function reportPaste() {
    // One user action can raise more than one blocked event — count it once.
    if (Date.now() - lastPaste.current < 800 || reporting.current) return;
    lastPaste.current = Date.now();
    reporting.current = true;
    try {
      // Keep everything typed so far before a possible lock.
      await flushRef.current();
      const r = await reportPasteAttempt({
        token,
        studentNo: identity.studentNo,
        last4: identity.last4,
        deviceId: identity.deviceId,
      });
      if (r.ok) {
        setPasteAttempts(r.attempts);
        if (r.lockedOut) setLockedOut(true);
        else setPasteWarning(r.attempts);
      }
    } catch {
      setPasteWarning((n) => n ?? pasteAttempts + 1);
    } finally {
      reporting.current = false;
    }
  }

  function onBlocked(kind: "paste" | "copy" | "drop") {
    if (kind === "copy") {
      if (Date.now() - lastWarn.current > 2500) {
        lastWarn.current = Date.now();
        toast.warning("Copying is disabled in this assignment.");
      }
      return;
    }
    void reportPaste();
  }

  async function doSubmit() {
    setSubmitting(true);
    const payload = payloadFiles();
    try {
      const res = await submitMyWork({
        token,
        studentNo: identity.studentNo,
        last4: identity.last4,
        deviceId: identity.deviceId,
        files: payload.files,
        activeFile: activeRef.current || undefined,
        cursorLine: cursorLineRef.current,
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
    // While dragging, a full-screen overlay sits above the preview iframe:
    // without it the iframe swallows the pointer as soon as the mouse moves
    // over it, which is why the browser could grow but never shrink.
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

  const previewMode = meta.run === "none" ? null : meta.run;
  const previewFiles = useMemo(() => files, [files]);

  const sidePanel = (
    <div className="flex h-full flex-col bg-[#252526] text-[#cccccc]">
      <div className="flex border-b border-black/30 text-[11px] font-semibold tracking-wide uppercase">
        <button
          type="button"
          onClick={() => setSideView("task")}
          className={cn(
            "flex-1 px-3 py-2",
            sideView === "task"
              ? "border-b-2 border-sky-400 text-white"
              : "text-slate-400 hover:text-white",
          )}
        >
          Task
        </button>
        <button
          type="button"
          onClick={() => setSideView("files")}
          className={cn(
            "flex-1 px-3 py-2",
            sideView === "files"
              ? "border-b-2 border-sky-400 text-white"
              : "text-slate-400 hover:text-white",
          )}
        >
          Explorer
        </button>
      </div>

      {sideView === "task" ? (
        <div className="flex-1 overflow-auto p-4 text-sm leading-relaxed">
          <h2 className="text-base font-semibold text-white">
            {initial.instructionTitle}
          </h2>
          <div className="mt-1 mb-3 text-xs text-slate-400">
            {meta.label} · due {formatDeadline(initial.deadline)}
          </div>
          <p className="whitespace-pre-wrap text-slate-300">
            {initial.instructions}
          </p>
          {initial.hasSampleOutput && (
            <div className="mt-4 overflow-hidden rounded-lg border border-white/10 bg-[#252526]">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-1.5 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-slate-200">
                  <Eye className="size-3.5 text-sky-400" /> Expected output
                </span>
                <a
                  href={`/code/${token}/output`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 rounded px-1.5 py-0.5 text-sky-400 hover:bg-white/10 hover:text-sky-300"
                >
                  Open <ExternalLink className="size-3" />
                </a>
              </div>
              {/* Rendered at double size and scaled down so the page keeps its desktop layout. */}
              <div className="relative h-56 overflow-hidden bg-white">
                <iframe
                  title="Expected output"
                  src={`/code/${token}/output`}
                  sandbox="allow-scripts"
                  className="absolute top-0 left-0 h-[200%] w-[200%] origin-top-left scale-50 border-0"
                />
              </div>
            </div>
          )}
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
              {meta.label} can&apos;t run inside the browser — write your code
              here and your lecturer will review it.
            </p>
          )}
        </div>
      ) : (
        <FileExplorer
          files={files}
          language={initial.language}
          active={active}
          locked={isLocked}
          protectedNames={protectedNames}
          onOpen={openFile}
          onCreateFile={createFile}
          onCreateFolder={createFolder}
          onUpload={(parent, list) => void uploadImages(parent, list)}
          onDeleteFile={deleteFile}
          onDeleteFolder={deleteFolder}
        />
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
              name === active
                ? "border-t-2 border-t-sky-400 bg-[#1e1e1e] text-white"
                : "bg-[#2d2d2d] text-slate-400 hover:text-slate-200",
            )}
          >
            <FileIcon name={name} />
            <span title={name}>{baseName(name)}</span>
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
        {activeFile && isImageFile(activeFile.name) ? (
          <ImageViewer
            name={activeFile.name}
            dataUrl={activeFile.content}
            note={
              protectedNames.has(activeFile.name.toLowerCase())
                ? "Provided by your lecturer — read-only."
                : undefined
            }
          />
        ) : activeFile ? (
          <CodeEditor
            path={`file:///w/${fileGen[activeFile.name] ?? 0}/${activeFile.name}`}
            value={activeFile.content}
            onChange={updateActive}
            readOnly={isLocked}
            blockClipboard
            onBlocked={onBlocked}
            onCursor={(line, col) => {
              cursorStore.set(line, col);
              cursorLineRef.current = line;
              sendPresence();
            }}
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

  if (lockedOut) return <LockedOutScreen studentName={initial.studentName} />;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#1e1e1e] text-[#cccccc] select-none">
      {/* Title bar */}
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-black/40 bg-[#323233] px-3">
        <div className="flex size-7 items-center justify-center rounded-md bg-gradient-to-br from-sky-500 to-indigo-600">
          <Code2 className="size-4 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-white">
            {initial.instructionTitle}
          </div>
          <div className="truncate text-[11px] text-slate-400">
            {initial.studentName} · {initial.studentNo} · {info.courseName}
          </div>
        </div>

        <DeadlineBadge
          deadline={deadlineMs}
          locked={isLocked}
          submitted={status === "SUBMITTED"}
          title={`Deadline: ${formatDeadline(initial.deadline)}`}
        />

        {meta.run !== "none" && (
          <button
            type="button"
            onClick={() => setShowPreview((s) => !s)}
            className="hidden rounded p-1.5 text-slate-300 hover:bg-white/10 md:block"
            title={showPreview ? "Hide browser" : "Show browser"}
          >
            {showPreview ? (
              <PanelRightClose className="size-4" />
            ) : (
              <PanelRightOpen className="size-4" />
            )}
          </button>
        )}

        {status === "SUBMITTED" ? (
          <span className="flex items-center gap-1.5 rounded-md bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-300">
            <CheckCircle2 className="size-4" /> Submitted
          </span>
        ) : (
          <>
            {/* Save = keep working (never submits). Autosave runs too. */}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void flushRef.current()}
              disabled={isLocked || saveState === "saving"}
              title="Save now (Ctrl+S) — you can keep editing afterwards"
              className="border border-white/15 text-slate-100 hover:bg-white/10 hover:text-white"
            >
              {saveState === "saving" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : saveState === "saved" ? (
                <CheckCircle2 className="size-3.5 text-emerald-400" />
              ) : (
                <Save className="size-3.5" />
              )}
              {saveState === "saving"
                ? "Saving…"
                : saveState === "saved"
                  ? "Saved"
                  : "Save"}
            </Button>
            <Button
              size="sm"
              onClick={() => setSubmitOpen(true)}
              disabled={isLocked}
              className="bg-emerald-600 text-white hover:bg-emerald-500"
            >
              <Send className="size-3.5" /> Submit
            </Button>
          </>
        )}
      </header>

      {/* Mobile pane switcher */}
      <div className="flex shrink-0 border-b border-black/40 bg-[#252526] text-xs md:hidden">
        {(
          [
            ["side", BookOpen, "Task & files"],
            ["code", FileCode2, "Code"],
            ...(meta.run !== "none"
              ? ([["preview", Eye, "Browser"]] as const)
              : []),
          ] as const
        ).map(([key, Icon, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMobilePane(key)}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 py-2",
              mobilePane === key
                ? "border-b-2 border-sky-400 text-white"
                : "text-slate-400",
            )}
          >
            <Icon className="size-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="flex min-h-0 flex-1">
        {/* Activity bar */}
        <nav className="hidden w-12 shrink-0 flex-col items-center gap-1 bg-[#333333] py-2 md:flex">
          <ActivityButton
            active={sideView === "task"}
            onClick={() => setSideView("task")}
            label="Task"
          >
            <BookOpen className="size-5" />
          </ActivityButton>
          <ActivityButton
            active={sideView === "files"}
            onClick={() => setSideView("files")}
            label="Explorer"
          >
            <Files className="size-5" />
          </ActivityButton>
        </nav>

        <aside
          className={cn(
            "w-full shrink-0 border-r border-black/40 md:block md:w-64",
            mobilePane === "side" ? "block" : "hidden",
          )}
        >
          {sidePanel}
        </aside>

        <div
          ref={workRef}
          className={cn(
            "min-w-0 flex-1 md:flex",
            mobilePane === "side" ? "hidden" : "flex",
          )}
        >
          <div
            className={cn(
              "min-w-0 flex-1",
              mobilePane === "preview" ? "hidden md:block" : "block",
            )}
          >
            {editorArea}
          </div>
          {previewMode && showPreview && (
            <>
              <div
                onPointerDown={startResize}
                className="hidden w-1 shrink-0 cursor-col-resize bg-black/40 transition-colors hover:bg-sky-500 md:block"
              />
              <div
                style={{ width: `${previewWidth}%` }}
                className={cn(
                  "shrink-0 max-md:!w-full",
                  mobilePane === "preview" ? "block" : "hidden md:block",
                )}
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
          isLocked
            ? "bg-[#6c6c6c]"
            : saveState === "error"
              ? "bg-[#c4314b]"
              : "bg-[#007acc]",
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
              <CloudOff className="size-3" /> Not saved — retrying on your next
              change
            </>
          ) : (
            <>
              <CheckCircle2 className="size-3" />
              {lastSavedAt
                ? `Saved ${new Date(lastSavedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
                : "Saved"}
            </>
          )}
        </span>
        <span className="hidden items-center gap-1 sm:flex">
          <ShieldAlert className="size-3" /> Copy/paste off
          {pasteAttempts > 0 && (
            <span className="rounded bg-white/20 px-1">
              Paste tries {pasteAttempts}/{PASTE_LOCK_LIMIT}
            </span>
          )}
        </span>
        <CursorPosition store={cursorStore} />
        <span className="hidden sm:inline">{meta.label}</span>
        <span className="font-mono sm:hidden">
          {status === "SUBMITTED" ? (
            "Submitted"
          ) : (
            <Countdown deadline={deadlineMs} />
          )}
        </span>
      </footer>

      {dragging && <div className="fixed inset-0 z-40 cursor-col-resize" />}

      <WelcomeToast
        firstName={initial.studentName.trim().split(/\s+/)[0] || initial.studentName}
        submittedBefore={initial.submittedBefore}
      />

      {pasteWarning !== null && (
        <PasteWarningModal attempts={pasteWarning} onClose={() => setPasteWarning(null)} />
      )}

      {submitOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-xl border border-white/10 bg-[#252526] p-5 text-slate-200 shadow-2xl">
            <div className="flex items-center gap-2 text-base font-semibold text-white">
              <Send className="size-4 text-emerald-400" /> Submit your work?
            </div>
            <p className="mt-2 text-sm text-slate-400">
              You won&apos;t be able to change your code after submitting. Your
              lecturer will review {files.length} file
              {files.length === 1 ? "" : "s"}.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button
                variant="ghost"
                onClick={() => setSubmitOpen(false)}
                className="text-slate-300 hover:bg-white/10"
              >
                Keep working
              </Button>
              <Button
                onClick={doSubmit}
                disabled={submitting}
                className="bg-emerald-600 text-white hover:bg-emerald-500"
              >
                {submitting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Send className="size-4" />
                )}{" "}
                Submit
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
        active
          ? "border-white text-white"
          : "border-transparent text-slate-500 hover:text-white",
      )}
    >
      {children}
    </button>
  );
}

// Ticks once a second on its own, so the editor around it never re-renders
// just because the clock moved.
function Countdown({ deadline }: { deadline: number }) {
  const now = useNow();
  return <>{formatLeft(deadline - now)}</>;
}

function DeadlineBadge({
  deadline,
  locked,
  submitted,
  title,
}: {
  deadline: number;
  locked: boolean;
  submitted: boolean;
  title: string;
}) {
  const now = useNow();
  const left = deadline - now;
  const urgent = !locked && left < 10 * 60 * 1000;
  return (
    <div
      className={cn(
        "hidden items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-xs sm:flex",
        locked
          ? "bg-slate-600/40 text-slate-300"
          : urgent
            ? "animate-pulse bg-red-500/20 text-red-300"
            : "bg-emerald-500/15 text-emerald-300",
      )}
      title={title}
    >
      <Clock className="size-3.5" />{" "}
      {submitted ? "Submitted" : formatLeft(left)}
    </div>
  );
}

// "Ln 12, Col 4" — fed by the editor through a tiny store, so moving the
// cursor re-renders only this label, never the editor around it.
function createCursorStore() {
  let value = "Ln 1, Col 1";
  const listeners = new Set<() => void>();
  return {
    set: (line: number, col: number) => {
      value = `Ln ${line}, Col ${col}`;
      listeners.forEach((l) => l());
    },
    get: () => value,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

function CursorPosition({
  store,
}: {
  store: ReturnType<typeof createCursorStore>;
}) {
  const label = useSyncExternalStore(store.subscribe, store.get, store.get);
  return <span className="ml-auto">{label}</span>;
}

// Popup after a blocked paste: which try this was, and that the
// PASTE_LOCK_LIMIT-th locks the editor.
function PasteWarningModal({ attempts, onClose }: { attempts: number; onClose: () => void }) {
  const left = PASTE_LOCK_LIMIT - attempts;
  const last = left === 1;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        role="alertdialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="sams-gate-in w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#252526] text-slate-200 shadow-2xl"
      >
        <div className={cn("h-1.5", last ? "bg-red-500" : "bg-amber-400")} />
        <div className="flex flex-col items-center gap-4 p-7 text-center">
          <div
            className={cn(
              "flex size-16 items-center justify-center rounded-2xl",
              last ? "bg-red-500/15 text-red-400" : "bg-amber-400/15 text-amber-300"
            )}
          >
            <ShieldAlert className="size-8" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-white">{last ? "Last warning!" : "Pasting is not allowed"}</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              You must type your own code. This was paste try{" "}
              <span className="font-semibold text-white">
                {attempts} of {PASTE_LOCK_LIMIT}
              </span>
              .{" "}
              {last
                ? "One more try and your editor will be locked."
                : `After ${PASTE_LOCK_LIMIT} tries your editor will be locked.`}{" "}
              Only your lecturer can unlock it.
            </p>
          </div>
          <div className="flex gap-2" aria-label={`${attempts} of ${PASTE_LOCK_LIMIT} tries used`}>
            {Array.from({ length: PASTE_LOCK_LIMIT }, (_, i) => (
              <span
                key={i}
                className={cn("h-2 w-10 rounded-full", i < attempts ? (last ? "bg-red-500" : "bg-amber-400") : "bg-white/10")}
              />
            ))}
          </div>
          <Button autoFocus onClick={onClose} className="mt-1 h-11 w-full bg-white text-slate-900 hover:bg-slate-200">
            I understand — I&apos;ll type my own code
          </Button>
        </div>
      </div>
    </div>
  );
}

// Shown instead of the editor once the workspace is locked for pasting.
function LockedOutScreen({ studentName }: { studentName: string }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-white p-6 text-slate-900">
      <div className="sams-gate-in w-full max-w-md overflow-hidden rounded-3xl border border-red-100 bg-white text-center shadow-[0_30px_80px_-24px_rgba(220,38,38,0.35)]">
        <div className="h-1.5 bg-red-500" />
        <div className="flex flex-col items-center gap-4 px-9 py-10">
          <div className="flex size-20 items-center justify-center rounded-3xl bg-red-50 text-red-600">
            <Lock className="size-10" />
          </div>
          <h1 className="text-2xl font-bold">Your editor is locked</h1>
          <p className="text-sm leading-relaxed text-slate-500">
            {studentName}, you tried to paste code {PASTE_LOCK_LIMIT} times, so this assignment has been locked. Your saved
            work is safe. Ask your lecturer to unlock it, then reload this page.
          </p>
          <Button variant="outline" onClick={() => window.location.reload()} className="mt-2 h-11 w-full rounded-xl">
            Check again
          </Button>
        </div>
      </div>
    </main>
  );
}

/* ─────────────────────── Phone / tablet block ─────────────────────── */

function PhoneBlocked({ info }: { info: CodingTaskPublicInfo }) {
  const [copied, setCopied] = useState(false);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-slate-50 to-amber-50 px-5 py-10 text-slate-900">
      <div className="sams-gate-in w-full max-w-sm overflow-hidden rounded-3xl border border-amber-200 bg-white text-center shadow-[0_30px_80px_-24px_rgba(217,119,6,0.35)]">
        <div className="bg-gradient-to-br from-amber-400 to-orange-500 px-6 pt-8 pb-6 text-white">
          <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-white/20 ring-4 ring-white/30">
            <Laptop className="size-9" />
          </div>
          <h1 className="mt-4 text-xl font-bold">Laptop required</h1>
          <p className="mt-1 text-sm text-amber-50">Phones and tablets are not allowed</p>
        </div>
        <div className="flex flex-col gap-4 px-6 py-6">
          <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-left text-sm text-amber-900">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" />
            <span>
              <strong>{info.assessmentTitle}</strong> must be done on a laptop or computer. Bring your laptop and open
              this same link there.
            </span>
          </p>
          <Button
            variant="outline"
            onClick={() => {
              void navigator.clipboard?.writeText(window.location.href).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              });
            }}
          >
            {copied ? <CheckCircle2 className="size-4 text-emerald-600" /> : <Files className="size-4" />}
            {copied ? "Link copied" : "Copy the link"}
          </Button>
          <p className="text-xs text-slate-500">
            {info.courseName} · due {formatDeadline(info.deadline)}
          </p>
        </div>
      </div>
    </main>
  );
}
