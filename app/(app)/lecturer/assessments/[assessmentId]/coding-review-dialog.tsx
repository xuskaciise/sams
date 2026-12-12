"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Crosshair,
  Laptop,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  RotateCcw,
  ShieldAlert,
  Unlock,
  X,
} from "lucide-react";
import { useVisibleInterval } from "@/lib/use-visible-interval";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { CodeEditor } from "@/components/coding/code-editor";
import { LivePreview } from "@/components/coding/live-preview";
import { FileIcon } from "@/components/coding/file-icon";
import { ImageViewer } from "@/components/coding/image-viewer";
import { LANGUAGE_META } from "@/lib/coding";
import { REOPEN_DEADLINE_MESSAGE, getActionErrorMessage } from "@/lib/action-error";
import { isImageFile, isPastDeadline } from "@/lib/coding";
import { cn } from "@/lib/utils";
import {
  getCodingReview,
  reopenCodingSubmission,
  resetCodingDevice,
  unlockPasteLock,
  type CodingReview,
} from "./coding-review-actions";
import { ReviewMarkBox } from "./review-mark-box";

function when(iso: string | null) {
  return iso
    ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : "—";
}

// Full-screen, read-only review of one student's coding work — opened from
// the "Review" button next to their mark box.
export function CodingReviewDialog({
  assessmentId,
  enrollmentId,
  onClose,
  onReopened,
  markSlot,
  onPrev,
  onNext,
  position,
  fullPreview: fullPreviewProp,
  onFullPreviewChange: onFullPreviewChangeProp,
  onMarkSaved,
}: {
  assessmentId: string;
  enrollmentId: string;
  onClose: () => void;
  onReopened?: () => void;
  /** Mark entry for this student, rendered in the bottom bar so the lecturer
   * can grade without closing the review. */
  markSlot?: ReactNode;
  onPrev?: () => void;
  onNext?: () => void;
  /** e.g. "3 of 25" */
  position?: string;
  /** Browser preview fills the whole review (files/editor hidden). */
  fullPreview?: boolean;
  onFullPreviewChange?: (full: boolean) => void;
  /** Called after the built-in mark box (used when no markSlot) saves. */
  onMarkSaved?: () => void;
}) {
  // Full-size browser: controlled by the parent when it wants the choice to
  // survive Prev/Next, otherwise kept here.
  const [ownFull, setOwnFull] = useState(false);
  const fullPreview = fullPreviewProp ?? ownFull;
  const onFullPreviewChange = onFullPreviewChangeProp ?? setOwnFull;
  const [data, setData] = useState<CodingReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState("");
  const [reopening, setReopening] = useState(false);
  // Unique per load so Monaco never reuses a model from another student
  // (or an older load of this one).
  const [loadId, setLoadId] = useState("");
  // Live view: poll while the student is working; follow their open file
  // and cursor line; flash files that just changed.
  const [follow, setFollow] = useState(true);
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const [polledAt, setPolledAt] = useState(0);
  const polling = useRef(false);
  const dataRef = useRef<CodingReview | null>(null);
  const followRef = useRef(follow);
  useEffect(() => {
    dataRef.current = data;
    followRef.current = follow;
  });

  useEffect(() => {
    let cancelled = false;
    getCodingReview(assessmentId, enrollmentId)
      .then((r) => {
        if (cancelled) return;
        setData(r);
        setActive(r.activeFile && r.files.some((f) => f.name === r.activeFile) ? r.activeFile : (r.files[0]?.name ?? ""));
        setLoadId(`${enrollmentId}-${Date.now()}`);
        setPolledAt(Date.now());
      })
      .catch((e) => !cancelled && setError(getActionErrorMessage(e, "Couldn't load this student's work.")));
    return () => {
      cancelled = true;
    };
  }, [assessmentId, enrollmentId]);

  // Esc leaves the full-size browser first, then closes the review.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (fullPreview) onFullPreviewChange(false);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, fullPreview, onFullPreviewChange]);

  useVisibleInterval(() => {
    const prev = dataRef.current;
    if (!prev || prev.status !== "IN_PROGRESS" || polling.current) return;
    polling.current = true;
    getCodingReview(assessmentId, enrollmentId)
      .then((r) => {
        const before = new Map(prev.files.map((f) => [f.name, f.content]));
        const diff = r.files.filter((f) => before.get(f.name) !== f.content).map((f) => f.name);
        if (diff.length) {
          setChanged(new Set(diff));
          setTimeout(() => setChanged(new Set()), 2500);
        }
        setData(r);
        setPolledAt(Date.now());
        setActive((cur) => {
          if (followRef.current && r.activeFile && r.files.some((f) => f.name === r.activeFile)) return r.activeFile;
          return r.files.some((f) => f.name === cur) ? cur : (r.files[0]?.name ?? "");
        });
      })
      .catch(() => {})
      .finally(() => {
        polling.current = false;
      });
  }, 2000);

  const [unlocking, setUnlocking] = useState(false);
  async function unlockDevice() {
    if (
      !window.confirm(
        "Reset this student's computers? Their work stays safe — the next computer that opens this student ID will be allowed in."
      )
    )
      return;
    setUnlocking(true);
    try {
      await resetCodingDevice(assessmentId, enrollmentId);
      setData((d) => (d ? { ...d, deviceBound: false, otherDeviceAttempts: 0 } : d));
      toast.success("Reset — the student can open their ID on a new computer now.");
      onReopened?.();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Couldn't unlock."));
    } finally {
      setUnlocking(false);
    }
  }

  const [unlockingPaste, setUnlockingPaste] = useState(false);
  async function unlockPaste() {
    if (!window.confirm("Unlock this student's editor? Their paste count goes back to 0 and they get a fresh set of warnings.")) return;
    setUnlockingPaste(true);
    try {
      await unlockPasteLock(assessmentId, enrollmentId);
      setData((d) => (d ? { ...d, lockedOut: false, pasteAttempts: 0 } : d));
      toast.success("Unlocked — the student can reload the page and keep working.");
      onReopened?.();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Couldn't unlock."));
    } finally {
      setUnlockingPaste(false);
    }
  }

  async function reopen() {
    if (data && isPastDeadline(data.deadline)) {
      toast.error(REOPEN_DEADLINE_MESSAGE);
      return;
    }
    if (!window.confirm("Open this work again? The student can edit and submit it again until the deadline. Their code stays as it is.")) return;
    setReopening(true);
    try {
      await reopenCodingSubmission(assessmentId, enrollmentId);
      setData((d) => (d ? { ...d, status: "IN_PROGRESS", submittedAt: null } : d));
      toast.success("Opened again — the student can reload the page and keep working.");
      onReopened?.();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Couldn't reopen."));
    } finally {
      setReopening(false);
    }
  }

  const meta = data ? LANGUAGE_META[data.language] : null;
  const isLive =
    !!data && data.status === "IN_PROGRESS" && !!data.lastSeenAt && polledAt - new Date(data.lastSeenAt).getTime() < 150_000;
  const file = data?.files.find((f) => f.name === active);
  const canPreview = !!meta && meta.run !== "none";
  const showFull = fullPreview && canPreview;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#1e1e1e] text-[#cccccc]">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-black/40 bg-[#323233] px-3">
        <div className="flex size-7 items-center justify-center rounded-md bg-gradient-to-br from-sky-500 to-indigo-600">
          <Code2 className="size-4 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-white">
            {data ? `${data.studentName} · ${data.studentNo}` : "Loading…"}
          </div>
          <div className="truncate text-[11px] text-slate-400">
            {data ? `${data.instructionTitle} · ${meta?.label}` : ""}
          </div>
        </div>
        {isLive && (
          <span className="flex items-center gap-1.5 rounded-md bg-red-500/90 px-2.5 py-1 text-xs font-bold tracking-wide text-white">
            <span className="size-2 animate-pulse rounded-full bg-white" /> LIVE
          </span>
        )}
        {data?.status === "IN_PROGRESS" && (
          <button
            type="button"
            onClick={() => setFollow((f) => !f)}
            aria-pressed={follow}
            title="Jump to the file and line the student is working on"
            className={cn(
              "hidden items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold sm:flex",
              follow ? "bg-emerald-500/20 text-emerald-300" : "bg-white/5 text-slate-400 hover:text-slate-200"
            )}
          >
            <Crosshair className="size-3.5" /> {follow ? "Following student" : "Follow student"}
          </button>
        )}
        {data && (
          <span
            className={cn(
              "hidden items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold sm:flex",
              data.status === "SUBMITTED"
                ? "bg-emerald-500/20 text-emerald-300"
                : data.status === "IN_PROGRESS"
                  ? "bg-amber-500/20 text-amber-300"
                  : "bg-slate-500/20 text-slate-300"
            )}
          >
            {data.status === "SUBMITTED" ? <CheckCircle2 className="size-3.5" /> : <Clock className="size-3.5" />}
            {data.status === "SUBMITTED" ? `Submitted ${when(data.submittedAt)}` : data.status === "IN_PROGRESS" ? "Not submitted yet" : "Not started"}
          </span>
        )}
        {data && data.pasteAttempts > 0 && (
          <span
            className="hidden items-center gap-1 rounded-md bg-red-500/20 px-2.5 py-1 text-xs font-semibold text-red-300 sm:flex"
            title="Times the student tried to copy or paste (blocked)"
          >
            <ShieldAlert className="size-3.5" /> {data.pasteAttempts} paste/copy tries
          </span>
        )}
        {data && data.otherDeviceAttempts > 0 && (
          <span
            className="hidden items-center gap-1 rounded-md bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-300 sm:flex"
            title="Times this student ID was tried on a different computer (blocked)"
          >
            <Laptop className="size-3.5" /> {data.otherDeviceAttempts} tries from another computer
          </span>
        )}
        {data?.lockedOut && (
          <Button
            size="sm"
            onClick={unlockPaste}
            disabled={unlockingPaste}
            title="Locked after too many paste tries"
            className="bg-red-600 text-white hover:bg-red-700"
          >
            {unlockingPaste ? <Loader2 className="size-3.5 animate-spin" /> : <Lock className="size-3.5" />} Locked — unlock editor
          </Button>
        )}
        {data?.deviceBound && (
          <Button
            size="sm"
            variant="ghost"
            onClick={unlockDevice}
            disabled={unlocking}
            title={`Locked to ${data.deviceCount} of ${data.maxDevices} allowed computer(s)`}
            className="text-slate-200 hover:bg-white/10"
          >
            {unlocking ? <Loader2 className="size-3.5 animate-spin" /> : <Unlock className="size-3.5" />} Reset computers
          </Button>
        )}
        {data?.status === "SUBMITTED" && (
          <Button size="sm" variant="ghost" onClick={reopen} disabled={reopening} className="text-slate-200 hover:bg-white/10">
            {reopening ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />} Open again
          </Button>
        )}
        {canPreview && data && data.files.length > 0 && (
          <Button
            size="sm"
            onClick={() => onFullPreviewChange(!fullPreview)}
            title={fullPreview ? "Show the code again (Esc)" : "Make the browser fill the screen"}
            className={cn(
              "text-white",
              fullPreview ? "bg-slate-600 hover:bg-slate-500" : "bg-sky-600 hover:bg-sky-500"
            )}
          >
            {fullPreview ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
            {fullPreview ? "Show code" : "Full browser"}
          </Button>
        )}
        <button type="button" onClick={onClose} className="rounded p-1.5 text-slate-300 hover:bg-white/10" title="Close (Esc)">
          <X className="size-5" />
        </button>
      </header>

      {error ? (
        <div className="flex flex-1 items-center justify-center text-sm text-red-300">{error}</div>
      ) : !data ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-400">
          <Loader2 className="size-4 animate-spin" /> Loading work…
        </div>
      ) : data.files.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-slate-400">
          <Code2 className="size-10 opacity-40" />
          <p className="text-sm">This student hasn&apos;t opened the assignment yet.</p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <aside
            className={cn(
              "flex shrink-0 flex-col border-b border-black/40 bg-[#252526] md:w-56 md:border-r md:border-b-0",
              showFull && "hidden md:hidden"
            )}
          >
            <div className="px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
              Files ({data.files.length})
            </div>
            <div className="flex overflow-x-auto md:flex-col md:overflow-y-auto">
              {data.files.map((f) => (
                <button
                  type="button"
                  key={f.name}
                  onClick={() => setActive(f.name)}
                  className={cn(
                    "flex items-center gap-2 px-3 py-1.5 text-left text-[13px] whitespace-nowrap",
                    f.name === active ? "bg-[#37373d] text-white" : "hover:bg-[#2a2d2e]"
                  )}
                >
                  <FileIcon name={f.name} />
                  <span className="flex-1 truncate">{f.name}</span>
                  {data.status === "IN_PROGRESS" && data.activeFile === f.name && (
                    <span title="The student has this file open" className="size-2 shrink-0 animate-pulse rounded-full bg-emerald-400" />
                  )}
                  {changed.has(f.name) && (
                    <span className="shrink-0 rounded bg-amber-400/20 px-1 text-[9px] font-bold text-amber-300 uppercase">edit</span>
                  )}
                  <span className="text-[10px] text-slate-500">
                    {isImageFile(f.name) ? "img" : `${f.content.split("\n").length}L`}
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-auto hidden border-t border-black/30 p-3 text-[11px] leading-relaxed text-slate-500 md:block">
              Started {when(data.startedAt)}
              <br />
              Last saved {when(data.lastSavedAt)}
              <br />
              Enter the mark in the bar below.
            </div>
          </aside>
          <div className={cn("min-h-[40vh] min-w-0 flex-1", showFull && "hidden md:hidden")}>
            {file && isImageFile(file.name) ? (
              <ImageViewer name={file.name} dataUrl={file.content} />
            ) : file && (
              <CodeEditor
                path={`file:///review/${loadId}/${file.name}`}
                value={file.content}
                readOnly
                live
                highlightLine={data.status === "IN_PROGRESS" && data.activeFile === file.name ? data.cursorLine : null}
              />
            )}
          </div>
          {meta && meta.run !== "none" && (
            <div
              className={cn(
                "shrink-0 border-black/40",
                showFull ? "min-h-0 flex-1" : "h-[45vh] border-t md:h-auto md:w-[42%] md:border-t-0 md:border-l"
              )}
            >
              <LivePreview files={data.files} mode={meta.run} />
            </div>
          )}
        </div>
      )}

      {data && (
        <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t border-black/40 bg-[#252526] px-3 py-2">
          {(onPrev || onNext) && (
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={onPrev}
                disabled={!onPrev}
                title="Previous student"
                className="text-slate-200 hover:bg-white/10"
              >
                <ChevronLeft className="size-4" /> Prev
              </Button>
              {position && <span className="px-1 text-xs text-slate-400 tabular-nums">{position}</span>}
              <Button
                size="sm"
                variant="ghost"
                onClick={onNext}
                disabled={!onNext}
                title="Next student"
                className="text-slate-200 hover:bg-white/10"
              >
                Next <ChevronRight className="size-4" />
              </Button>
            </div>
          )}
          <div className="ml-auto">
            {markSlot ?? (
              <ReviewMarkBox
                key={enrollmentId}
                assessmentId={assessmentId}
                enrollmentId={enrollmentId}
                review={data}
                onSaved={onMarkSaved}
                onEnter={onNext}
              />
            )}
          </div>
        </footer>
      )}
    </div>
  );
}
