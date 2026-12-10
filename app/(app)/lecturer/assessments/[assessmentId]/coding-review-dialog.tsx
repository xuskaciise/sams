"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Code2, Laptop, Loader2, RotateCcw, ShieldAlert, Unlock, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { CodeEditor } from "@/components/coding/code-editor";
import { LivePreview } from "@/components/coding/live-preview";
import { FileIcon } from "@/components/coding/file-icon";
import { LANGUAGE_META } from "@/lib/coding";
import { getActionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { getCodingReview, reopenCodingSubmission, resetCodingDevice, type CodingReview } from "./coding-review-actions";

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
}: {
  assessmentId: string;
  enrollmentId: string;
  onClose: () => void;
  onReopened?: () => void;
}) {
  const [data, setData] = useState<CodingReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState("");
  const [reopening, setReopening] = useState(false);
  // Unique per load so Monaco never reuses a model from another student
  // (or an older load of this one).
  const [loadId, setLoadId] = useState("");

  useEffect(() => {
    let cancelled = false;
    getCodingReview(assessmentId, enrollmentId)
      .then((r) => {
        if (cancelled) return;
        setData(r);
        setActive(r.files[0]?.name ?? "");
        setLoadId(`${enrollmentId}-${Date.now()}`);
      })
      .catch((e) => !cancelled && setError(getActionErrorMessage(e, "Couldn't load this student's work.")));
    return () => {
      cancelled = true;
    };
  }, [assessmentId, enrollmentId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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

  async function reopen() {
    if (!window.confirm("Let this student edit and submit again? (Only until the deadline.)")) return;
    setReopening(true);
    try {
      await reopenCodingSubmission(assessmentId, enrollmentId);
      setData((d) => (d ? { ...d, status: "IN_PROGRESS", submittedAt: null } : d));
      toast.success("The student can edit their work again.");
      onReopened?.();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Couldn't reopen."));
    } finally {
      setReopening(false);
    }
  }

  const meta = data ? LANGUAGE_META[data.language] : null;
  const file = data?.files.find((f) => f.name === active);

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
            {reopening ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />} Allow changes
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
          <aside className="flex shrink-0 flex-col border-b border-black/40 bg-[#252526] md:w-56 md:border-r md:border-b-0">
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
                  <span className="text-[10px] text-slate-500">{f.content.split("\n").length}L</span>
                </button>
              ))}
            </div>
            <div className="mt-auto hidden border-t border-black/30 p-3 text-[11px] leading-relaxed text-slate-500 md:block">
              Started {when(data.startedAt)}
              <br />
              Last saved {when(data.lastSavedAt)}
              <br />
              Enter the mark in the grid after closing.
            </div>
          </aside>
          <div className="min-h-[40vh] min-w-0 flex-1">
            {file && <CodeEditor path={`file:///review/${loadId}/${file.name}`} value={file.content} readOnly />}
          </div>
          {meta && meta.run !== "none" && (
            <div className="h-[45vh] shrink-0 border-t border-black/40 md:h-auto md:w-[42%] md:border-t-0 md:border-l">
              <LivePreview files={data.files} mode={meta.run} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
