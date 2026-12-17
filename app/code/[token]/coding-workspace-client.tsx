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
  Lock,
  MonitorPlay,
  Terminal,
  PanelRightClose,
  PanelRightOpen,
  Send,
  ShieldAlert,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { CodeEditor, preloadMonaco } from "@/components/coding/code-editor";
import { LivePreview } from "@/components/coding/live-preview";
import "@/components/coding/live-server";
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
};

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

// Who is signed in on THIS TAB, so a refresh goes straight back to the
// editor. sessionStorage: gone when the tab closes, and cleared by "Switch
// student" — the next student on the computer never lands in this work.
interface Identity {
  studentNo: string;
  last4: string;
  deviceId: string;
}
const sessionKey = (token: string) => `sams_code_student:${token}`;
function readSession(token: string): string | null {
  try {
    return sessionStorage.getItem(sessionKey(token));
  } catch {
    return null;
  }
}
function writeSession(token: string, id: Identity | null) {
  try {
    if (id) sessionStorage.setItem(sessionKey(token), JSON.stringify(id));
    else sessionStorage.removeItem(sessionKey(token));
  } catch {
    // storage blocked — a refresh just asks for the ID again
  }
}
function parseSession(raw: string): Identity | null {
  try {
    const v = JSON.parse(raw) as Partial<Identity>;
    if (typeof v.studentNo !== "string" || !v.studentNo) return null;
    return { studentNo: v.studentNo, last4: String(v.last4 ?? ""), deviceId: String(v.deviceId ?? "") };
  } catch {
    return null;
  }
}
const noSubscribe = () => () => {};

export function CodingWorkspaceClient({
  token,
  info,
}: {
  token: string;
  info: CodingTaskPublicInfo;
}) {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [workspace, setWorkspace] = useState<CodingWorkspace | null>(null);
  const [restored, setRestored] = useState(false);
  // Set when going back in after a refresh didn't work: show the ID screen.
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const saved = useSyncExternalStore(noSubscribe, () => readSession(token), () => null);

  if (!workspace || !identity) {
    const savedId = saved && restoreError === null ? parseSession(saved) : null;
    if (savedId) {
      return (
        <Restoring
          token={token}
          identity={savedId}
          onOpen={(id, ws) => {
            writeSession(token, id);
            setRestored(true);
            setIdentity(id);
            setWorkspace(ws);
          }}
          onFail={setRestoreError}
        />
      );
    }
    return (
      <Gate
        token={token}
        info={info}
        initialStudentNo={saved ? (parseSession(saved)?.studentNo ?? "") : ""}
        initialError={restoreError}
        onOpen={(id, ws) => {
          writeSession(token, id);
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
      restored={restored}
    />
  );
}

// After a refresh: re-opens the same student's work (the server checks the
// ID again, exactly like typing it).
function Restoring({
  token,
  identity,
  onOpen,
  onFail,
}: {
  token: string;
  identity: Identity;
  onOpen: (id: Identity, ws: CodingWorkspace) => void;
  onFail: (message: string) => void;
}) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    preloadMonaco();
    openMyWorkspace({ token, ...identity, deviceId: identity.deviceId || readDeviceId() })
      .then((res) => {
        storeDeviceId(res.deviceId);
        if (res.ok) return onOpen({ ...identity, deviceId: res.deviceId }, res.workspace);
        onFail(
          res.reason === "LOCKED"
            ? `Too many tries. Try again in ${res.retryInMinutes ?? 15} minute(s).`
            : (REASON_TEXT[res.reason] ?? "Something went wrong."),
        );
      })
      .catch(() => onFail("Couldn't re-open your work. Check your connection and try again."));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page load
  }, []);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#1e1e1e] text-slate-400">
      <Loader2 className="size-7 animate-spin text-sky-400" />
      <p className="text-sm">Opening your work…</p>
    </main>
  );
}

/* ───────────────────────────── Gate ───────────────────────────── */

function Gate({
  token,
  info,
  initialStudentNo,
  initialError,
  onOpen,
}: {
  token: string;
  info: CodingTaskPublicInfo;
  initialStudentNo: string;
  initialError: string | null;
  onOpen: (
    id: { studentNo: string; last4: string; deviceId: string },
    ws: CodingWorkspace,
  ) => void;
}) {
  const [studentNo, setStudentNo] = useState(initialStudentNo);
  const [last4, setLast4] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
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
      else
        setError(
          res.reason === "LOCKED"
            ? `Too many tries. Try again in ${res.retryInMinutes ?? 15} minute(s).`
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
                <ShieldAlert className="size-3.5 text-red-500" /> Outside paste off
              </span>
            </div>
            <p className="rounded-lg bg-red-50 px-3 py-2 text-center text-[11px] font-medium text-red-700">
              You can copy and paste your own code inside the editor. Pasting from anywhere else is blocked — after {PASTE_LOCK_LIMIT} tries your editor locks and only your lecturer can unlock it.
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
  restored = false,
}: {
  token: string;
  info: CodingTaskPublicInfo;
  identity: { studentNo: string; last4: string; deviceId: string };
  initial: CodingWorkspace;
  restored?: boolean; // back after a refresh — no welcome card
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
  const [mobilePane, setMobilePane] = useState<"code" | "side">(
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
  const lastSaveFailed = useRef(false);
  const leaving = useRef(false);
  const [switching, setSwitching] = useState(false);

  // Let the "Open live server" tab read the current files.
  useEffect(() => {
    window.__samsLiveServer = { files, language: initial.language };
  }, [files, initial.language]);
  useEffect(() => () => void delete window.__samsLiveServer, []);

  function openLiveServer() {
    // Include what was typed in the last moment before the click.
    window.__samsLiveServer = { files: filesRef.current, language: initial.language };
    // A fixed name: clicking again brings the same tab back.
    const tab = window.open(`/code/${token}/live`, `sams-live-${token}`);
    if (tab) tab.focus();
    else toast.error("Your browser blocked the new tab — allow pop-ups for this site and try again.");
  }

  // Same computer, next student: save this student's work, then back to the
  // ID screen. A full reload, so nothing of this student stays in the page.
  async function switchStudent() {
    if (switching) return;
    const done = status === "SUBMITTED" || isLocked;
    if (!done && !window.confirm("Save this work and let another student enter their ID?")) return;
    setSwitching(true);
    if (!done) {
      while (inFlight.current) await new Promise((r) => setTimeout(r, 100));
      await flushRef.current();
      if (
        lastSaveFailed.current &&
        !window.confirm("Your last changes could NOT be saved. Leave anyway and lose them?")
      ) {
        setSwitching(false);
        return;
      }
    }
    leaving.current = true;
    writeSession(token, null);
    window.location.reload();
  }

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
      toast.error("Couldn't save — please reload the page.");
    } else if (res.reason === "INVALID") {
      toast.error("Couldn't save: a file is too large or has an invalid name.");
    }
  }

  // Saves the current files. Kept in a ref so timers/effects always call
  // the latest version (it re-runs itself when a change came in mid-save).
  const flushRef = useRef<() => Promise<void>>(async () => {});
  // What the lecturer's warnings need to know since the last save: characters
  // from the editor's own help, and time spent outside the editor.
  const assisted = useRef(0);
  const away = useRef({ count: 0, seconds: 0 });
  function takeActivity() {
    const sent = { assisted: assisted.current, awayCount: away.current.count, awaySeconds: away.current.seconds };
    return {
      sent,
      done() {
        assisted.current -= sent.assisted;
        away.current.count -= sent.awayCount;
        away.current.seconds -= sent.awaySeconds;
      },
    };
  }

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
    lastSaveFailed.current = true; // until the server says otherwise
    setSaveState("saving");
    const payload = payloadFiles();
    const activity = takeActivity();
    try {
      const res = await saveMyWork({
        ...activity.sent,
        token,
        studentNo: identity.studentNo,
        last4: identity.last4,
        deviceId: identity.deviceId,
        files: payload.files,
        activeFile: activeRef.current || undefined,
        cursorLine: cursorLineRef.current,
      });
      if (res.ok) {
        lastSaveFailed.current = false;
        activity.done();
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
          toast.error("Couldn't save — please reload the page.");
        }
      })
      .catch(() => {});
  }, 60_000);

  // Time spent in another tab, window or app. The student's own live-server
  // tab and the "choose an image" window don't count.
  useEffect(() => {
    if (isLocked) return;
    let since: number | null = null;
    let choosingFile = false;
    const leave = () => {
      if (since !== null) return;
      since = Date.now();
      window.__samsLiveMs = 0;
    };
    const back = () => {
      if (since === null || document.hidden) return;
      const seconds = Math.round((Date.now() - since - (window.__samsLiveMs ?? 0)) / 1000);
      since = null;
      const wasFile = choosingFile;
      choosingFile = false;
      if (wasFile || seconds < 3) return;
      away.current.count++;
      away.current.seconds += seconds;
      toast.warning("You left the editor. Your lecturer can see how often and for how long.");
      void flushRef.current();
    };
    const onVisibility = () => (document.hidden ? leave() : back());
    // Clicking into the preview also blurs the page, but it still has focus.
    const onBlur = () => setTimeout(() => !document.hasFocus() && leave(), 0);
    const onClick = (e: MouseEvent) => {
      if (e.target instanceof HTMLInputElement && e.target.type === "file") choosingFile = true;
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", back);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", back);
      document.removeEventListener("click", onClick, true);
    };
  }, [isLocked]);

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
      if (leaving.current) return;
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

  function onBlocked(kind: "paste" | "drop" | "stale") {
    // Copied in another tab, or before a refresh: nothing is pasted, but it
    // isn't a paste try either.
    if (kind === "stale") {
      if (Date.now() - lastWarn.current > 2500) {
        lastWarn.current = Date.now();
        toast.warning("That was copied in another tab or before a refresh. Copy it again here.");
      }
      return;
    }
    void reportPaste();
  }

  async function doSubmit() {
    setSubmitting(true);
    const payload = payloadFiles();
    const activity = takeActivity();
    try {
      const res = await submitMyWork({
        ...activity.sent,
        token,
        studentNo: identity.studentNo,
        last4: identity.last4,
        deviceId: identity.deviceId,
        files: payload.files,
        activeFile: activeRef.current || undefined,
        cursorLine: cursorLineRef.current,
      });
      if (res.ok) {
        activity.done();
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
            ownClipboardOnly
            onBlocked={onBlocked}
            onAssisted={(n) => {
              assisted.current += n;
            }}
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

  if (lockedOut)
    return (
      <LockedOutScreen
        studentName={initial.studentName}
        onSwitch={() => {
          leaving.current = true;
          writeSession(token, null);
          window.location.reload();
        }}
      />
    );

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

        <button
          type="button"
          onClick={() => void switchStudent()}
          disabled={switching}
          className={cn(
            "flex shrink-0 items-center gap-1.5 rounded-md p-1.5 text-xs font-medium disabled:opacity-60 lg:px-2.5",
            status === "SUBMITTED"
              ? "bg-sky-600 px-2.5 text-white hover:bg-sky-500"
              : "text-slate-300 hover:bg-white/10",
          )}
          title="Let another student use this computer with their own ID"
          aria-label={status === "SUBMITTED" ? "Next student" : "Switch student"}
        >
          {switching ? <Loader2 className="size-4 animate-spin" /> : <UserRound className="size-4" />}
          <span className="hidden lg:inline">{status === "SUBMITTED" ? "Next student" : "Switch student"}</span>
        </button>

        {/* Normally this button sits on the output's own bar. */}
        {meta.run !== "none" && !showPreview && (
          <button
            type="button"
            onClick={openLiveServer}
            className="flex shrink-0 items-center gap-1.5 rounded-md border border-sky-400/40 bg-sky-500/15 p-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 hover:text-sky-200 md:px-2.5"
            title="Open your output in its own browser tab — it updates while you type"
            aria-label="Open live server"
          >
            <MonitorPlay className="size-4" />
            <span className="hidden md:inline">Open live server</span>
          </button>
        )}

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
            ["code", FileCode2, meta.run !== "none" ? "Code & output" : "Code"],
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
            // Phones: code on top, output below. Laptops: side by side.
            "min-w-0 flex-1 flex-col md:flex md:flex-row",
            mobilePane === "side" ? "hidden" : "flex",
          )}
        >
          <div className="min-h-0 min-w-0 flex-1">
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
                className="flex h-[42%] shrink-0 flex-col border-t-4 border-black/40 max-md:!w-full md:h-auto md:border-t-0"
              >
                <div className="flex shrink-0 items-center gap-1.5 bg-[#252526] px-3 py-1 text-[11px] font-medium text-slate-300 md:hidden">
                  <Eye className="size-3.5" /> Output
                </div>
                <div className="min-h-0 flex-1">
                <LivePreview files={previewFiles} mode={previewMode} onOpenTab={openLiveServer} />
                </div>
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
          <ShieldAlert className="size-3" /> Outside paste off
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

      {!restored && (
        <WelcomeToast
          firstName={initial.studentName.trim().split(/\s+/)[0] || initial.studentName}
          previous={initial.previousWork}
          marksHidden={initial.marksHidden}
        />
      )}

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
            <h2 className="text-xl font-bold text-white">{last ? "Last warning!" : "Pasting from outside is not allowed"}</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-400">
              Code that wasn&apos;t typed here was removed. You can only paste code you copied inside this editor — pasting
              from your keyboard&apos;s clipboard or using an auto-typing tool counts too. This was try{" "}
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
function LockedOutScreen({ studentName, onSwitch }: { studentName: string; onSwitch: () => void }) {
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
            {studentName}, you tried to paste code from outside {PASTE_LOCK_LIMIT} times, so this assignment has been locked. Your saved
            work is safe. Ask your lecturer to unlock it, then reload this page.
          </p>
          <Button variant="outline" onClick={() => window.location.reload()} className="mt-2 h-11 w-full rounded-xl">
            Check again
          </Button>
          <Button variant="ghost" onClick={onSwitch} className="h-10 w-full rounded-xl text-slate-500">
            <UserRound className="size-4" /> Another student
          </Button>
        </div>
      </div>
    </main>
  );
}
