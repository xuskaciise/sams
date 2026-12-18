"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { getActionErrorMessage } from "@/lib/action-error";
import { addLateResult, saveResult } from "./actions";
import type { CodingReview } from "./coding-review-actions";

const AUTOSAVE_DELAY_MS = 900;

// Mark entry inside the coding Review when it's opened from a page that has
// no marks grid (the student monitor). Same server actions and rules as the
// grid: DRAFT assessment -> saveResult; PUBLISHED -> the first save creates
// the result already PUBLISHED (addLateResult, no autosave: Enter or leaving
// the box), an old late DRAFT row still edits via saveResult; a published
// result is read-only (use Correct in the grid).
export function ReviewMarkBox({
  assessmentId,
  enrollmentId,
  review,
  onSaved,
  onEnter,
}: {
  assessmentId: string;
  enrollmentId: string;
  review: CodingReview;
  onSaved?: () => void;
  onEnter?: () => void;
}) {
  const max = review.maximumMarks;
  const [text, setText] = useState(review.result?.mark == null ? "" : String(review.result.mark));
  const [state, setState] = useState(() => ({
    resultId: review.result?.resultId ?? null,
    status: review.result?.status ?? null,
    mark: review.result?.mark ?? null,
    updatedAt: review.result?.updatedAt ?? null,
  }));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const stateRef = useRef(state);
  const textRef = useRef(text);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    stateRef.current = state;
    textRef.current = text;
  });
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const attendance = review.result?.attendanceStatus ?? "PRESENT";
  const published = review.assessmentStatus === "PUBLISHED";
  const editable =
    attendance === "PRESENT" &&
    (review.assessmentStatus === "DRAFT" || (published && (state.resultId === null || state.status === "DRAFT")));

  async function save() {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (!editable || busy.current) return;
    const raw = textRef.current.trim();
    let mark: number | null = null;
    if (raw !== "") {
      const n = Number(raw);
      if (Number.isNaN(n)) return setError("Enter a valid number");
      if (n < 0 || n > max) return setError(`Must be 0–${max}`);
      mark = n;
    }
    const cur = stateRef.current;
    if (mark === cur.mark && (cur.resultId !== null || mark === null)) return;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const late = published && cur.resultId === null;
      const res = late
        ? await addLateResult(assessmentId, { enrollmentId, mark, attendanceStatus: "PRESENT", groupId: null })
        : await saveResult(assessmentId, {
            enrollmentId,
            mark,
            attendanceStatus: "PRESENT",
            currentUpdatedAt: cur.updatedAt,
            groupId: null,
          });
      const next = {
        resultId: res.resultId,
        status: late ? ("PUBLISHED" as const) : (cur.status ?? ("DRAFT" as const)),
        mark,
        updatedAt: res.updatedAt,
      };
      stateRef.current = next;
      setState(next);
      setSaved(true);
      setTimeout(() => setSaved(false), 2600);
      onSaved?.();
    } catch (e) {
      setError(
        e instanceof Error && e.message === "STALE_WRITE"
          ? "Changed elsewhere — reopen this student."
          : getActionErrorMessage(e, "Could not save. Try again.")
      );
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  const hasSaved = state.resultId !== null && state.mark !== null;
  const ratio = state.mark !== null && max > 0 ? state.mark / max : 0;
  const tick = ratio >= 1 ? "bg-emerald-500" : ratio >= 0.5 ? "bg-amber-400" : "bg-red-500";

  return (
    <div className="flex items-center gap-2.5">
      {error && (
        <span className="flex items-center gap-1 text-xs text-red-300">
          <AlertCircle className="size-3.5" /> {error}
        </span>
      )}
      {attendance !== "PRESENT" && (
        <span className="rounded-md bg-white/10 px-2 py-1 text-xs text-slate-300">
          {attendance === "ABSENT" ? "Absent" : "Exempt"}
        </span>
      )}
      {!editable && attendance === "PRESENT" && (
        <span className="text-xs text-slate-400">
          {review.assessmentStatus === "CLOSED" ? "Semester closed — marks are locked." : "Published — use Correct in the marks grid."}
        </span>
      )}
      {published && state.resultId === null && text.trim() !== "" && !error && (
        <span className="text-xs text-slate-400">Enter = publish</span>
      )}
      {published && state.status === "DRAFT" && (
        <span className="rounded-md bg-amber-500/20 px-2 py-1 text-[11px] font-semibold text-amber-300">Draft</span>
      )}
      <span className="text-xs font-semibold tracking-wide text-slate-400 uppercase">Mark</span>
      <div
        className={cn(
          "flex h-10 w-32 items-center rounded-lg border bg-[#1e1e1e] pr-2.5 transition-all focus-within:border-sky-400",
          error ? "border-red-400" : saved ? "border-emerald-400" : "border-white/15",
          !editable && "opacity-60"
        )}
      >
        <input
          type="text"
          inputMode="decimal"
          autoFocus={editable}
          aria-label={`Mark for ${review.studentName}`}
          placeholder={editable ? "0" : "—"}
          disabled={!editable}
          value={text}
          onChange={(e) => {
            const v = e.target.value;
            setText(v);
            textRef.current = v;
            setError("");
            if (timer.current) clearTimeout(timer.current);
            const n = Number(v.trim());
            // A new mark on a published assessment goes to the student at
            // once, so it waits for Enter instead of autosaving.
            const publishesNow = published && stateRef.current.resultId === null;
            if (!publishesNow && v.trim() !== "" && !Number.isNaN(n) && n >= 0 && n <= max) {
              timer.current = setTimeout(save, AUTOSAVE_DELAY_MS);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save().then(() => onEnter?.());
            }
          }}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={save}
          className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-right text-base font-semibold text-white tabular-nums outline-none placeholder:font-normal placeholder:text-slate-500 disabled:cursor-not-allowed"
        />
        <span className="text-xs whitespace-nowrap text-slate-400">/ {max}</span>
      </div>
      <span className="flex size-7 shrink-0 items-center justify-center" aria-live="polite">
        {saving ? (
          <Loader2 className="size-4 animate-spin text-sky-300" aria-label="Saving" />
        ) : hasSaved ? (
          <span className={cn("flex size-7 items-center justify-center rounded-full text-white", tick, saved && "sams-saved-tick")}>
            <Check className="size-4" strokeWidth={3} aria-label="Saved" />
          </span>
        ) : (
          <span className="size-7 rounded-full border-2 border-dashed border-white/20" title="Not entered yet" />
        )}
      </span>
    </div>
  );
}
