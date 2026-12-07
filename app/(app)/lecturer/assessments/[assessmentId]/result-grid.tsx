"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, Loader2, Send, SquarePen, UserPlus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { formatCarriedOverMark, type CarriedOverSource } from "@/lib/carry-over-format";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { TableSearchInput } from "@/components/ui/table-search-input";
import { getActionErrorMessage } from "@/lib/action-error";
import { saveResult, correctResult, addLateResult, publishLateResult } from "./actions";

type AttendanceStatus = "PRESENT" | "ABSENT" | "EXEMPT";
type ResultStatus = "DRAFT" | "PUBLISHED";

export interface GridRow {
  enrollmentId: string;
  studentId: string;
  studentName: string;
  studentNo: string;
  groupName: string | null;
  resultId: string | null;
  // null = no result row exists yet for this student on this assessment.
  resultStatus: ResultStatus | null;
  mark: number | null;
  attendanceStatus: AttendanceStatus;
  updatedAt: string | null;
  isCorrected: boolean;
  // Published marks this student earned for the SAME course in a previous
  // class, before a mid-semester class transfer (walked back through the
  // enrollment chain — lib/carry-over.ts). Display-only: they belong to
  // another lecturer's assessments and can never be edited from here.
  carriedOver?: CarriedOverSource[];
}

const ATTENDANCE_ITEMS = [
  { value: "PRESENT", label: "Present" },
  { value: "ABSENT", label: "Absent" },
  { value: "EXEMPT", label: "Exempt" },
];


// Typing a valid mark saves it on its own after this pause — no need to
// press Enter or leave the box (Enter/Tab/blur still save immediately).
const AUTOSAVE_DELAY_MS = 900;

// Tick colour + celebration emoji by how the mark compares to the max:
// full marks = green, at least half = yellow, under half = red.
function scoreTone(mark: number | null, max: number, attendance: AttendanceStatus) {
  if (attendance !== "PRESENT" || mark === null || max <= 0)
    return { tick: "bg-slate-400 shadow-[0_0_0_4px_rgb(148_163_184/0.18)]", emoji: "📝", label: "Saved" };
  const r = mark / max;
  if (r >= 1) return { tick: "bg-emerald-500 shadow-[0_0_0_4px_rgb(16_185_129/0.18)]", emoji: "🤩", label: "Full marks" };
  if (r >= 0.5) return { tick: "bg-amber-400 shadow-[0_0_0_4px_rgb(251_191_36/0.22)]", emoji: "😊", label: "Good" };
  return { tick: "bg-red-500 shadow-[0_0_0_4px_rgb(239_68_68/0.18)]", emoji: "😟", label: "Low mark" };
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

const AVATAR_TONES = [
  "bg-blue-100 text-blue-700",
  "bg-emerald-100 text-emerald-700",
  "bg-violet-100 text-violet-700",
  "bg-amber-100 text-amber-800",
  "bg-rose-100 text-rose-700",
  "bg-cyan-100 text-cyan-700",
];
function avatarTone(key: string) {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length];
}

export function ResultGrid({
  assessmentId,
  maximumMarks,
  mode,
  readOnly,
  canLateAdd = false,
  initialRows,
  groupId = null,
  onResultRecorded,
}: {
  assessmentId: string;
  maximumMarks: number;
  mode: "INDIVIDUAL" | "GROUP";
  readOnly: boolean;
  // True only once the assessment itself is PUBLISHED (never DRAFT or
  // CLOSED) — gates both "Add result" (a student with no result row yet)
  // and "Publish" (a late-added result that's still DRAFT).
  canLateAdd?: boolean;
  initialRows: GridRow[];
  // Reference only (snapshot model) — set when this grid is scoped to a
  // single group's "Different marks" panel, omitted for the plain
  // individual grid and the ungrouped-students section.
  groupId?: string | null;
  // Notifies the parent's live result-coverage summary the instant a
  // student's FIRST result row is created here (a normal save, or a late
  // add) — called liberally (every successful save, not just the first)
  // since the parent's own state update is idempotent.
  onResultRecorded?: (enrollmentId: string) => void;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(initialRows);
  const [markText, setMarkText] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      initialRows.map((r) => [r.enrollmentId, r.mark === null ? "" : String(r.mark)])
    )
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [justSaved, setJustSaved] = useState<Record<string, boolean>>({});
  const [correcting, setCorrecting] = useState<GridRow | null>(null);
  const [correctionMark, setCorrectionMark] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [correctionSubmitting, setCorrectionSubmitting] = useState(false);
  const [search, setSearch] = useState("");

  const [addingRow, setAddingRow] = useState<GridRow | null>(null);
  const [addMarkText, setAddMarkText] = useState("");
  const [addAttendance, setAddAttendance] = useState<AttendanceStatus>("PRESENT");
  const [addSubmitting, setAddSubmitting] = useState(false);
  const [publishingResultId, setPublishingResultId] = useState<string | null>(null);

  const markRefs = useRef<Array<HTMLInputElement | null>>([]);
  // Latest rows/markText for saves fired from timers (autosave), which
  // would otherwise read a stale render's closure.
  const rowsRef = useRef(rows);
  const markTextRef = useRef(markText);
  useEffect(() => {
    rowsRef.current = rows;
    markTextRef.current = markText;
  });
  const autosaveTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const savedTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  useEffect(() => {
    const autosave = autosaveTimers.current;
    const saved = savedTimers.current;
    return () => {
      autosave.forEach(clearTimeout);
      saved.forEach(clearTimeout);
    };
  }, []);

  function flashSaved(enrollmentId: string) {
    setJustSaved((prev) => ({ ...prev, [enrollmentId]: true }));
    const prevTimer = savedTimers.current.get(enrollmentId);
    if (prevTimer) clearTimeout(prevTimer);
    savedTimers.current.set(
      enrollmentId,
      setTimeout(() => setJustSaved((prev) => ({ ...prev, [enrollmentId]: false })), 2600)
    );
  }

  function scheduleAutosave(index: number, enrollmentId: string, text: string) {
    const existing = autosaveTimers.current.get(enrollmentId);
    if (existing) clearTimeout(existing);
    const trimmed = text.trim();
    const parsed = Number(trimmed);
    if (trimmed === "" || Number.isNaN(parsed) || parsed < 0 || parsed > maximumMarks) return;
    autosaveTimers.current.set(
      enrollmentId,
      setTimeout(() => {
        autosaveTimers.current.delete(enrollmentId);
        saveRow(index);
      }, AUTOSAVE_DELAY_MS)
    );
  }
  const inFlightRef = useRef<Set<string>>(new Set());
  const pendingRef = useRef<Map<string, AttendanceStatus | undefined>>(
    new Map()
  );

  function updateRow(index: number, patch: Partial<GridRow>) {
    setRows((prev) =>
      prev.map((r, i) => (i === index ? { ...r, ...patch } : r))
    );
  }

  // Enter, Tab, and blur can all fire for the same edit in quick succession.
  // Without this guard, a second save starts before the first's fresh
  // updatedAt comes back, and gets spuriously rejected as a stale write.
  async function saveRow(index: number, overrideAttendance?: AttendanceStatus) {
    const enrollmentId = rowsRef.current[index].enrollmentId;
    const pendingTimer = autosaveTimers.current.get(enrollmentId);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      autosaveTimers.current.delete(enrollmentId);
    }
    if (inFlightRef.current.has(enrollmentId)) {
      pendingRef.current.set(enrollmentId, overrideAttendance);
      return;
    }
    inFlightRef.current.add(enrollmentId);
    try {
      await performSave(index, overrideAttendance);
    } finally {
      inFlightRef.current.delete(enrollmentId);
      if (pendingRef.current.has(enrollmentId)) {
        const queuedAttendance = pendingRef.current.get(enrollmentId);
        pendingRef.current.delete(enrollmentId);
        await saveRow(index, queuedAttendance);
      }
    }
  }

  async function performSave(index: number, overrideAttendance?: AttendanceStatus) {
    const row = rowsRef.current[index];
    const attendanceStatus = overrideAttendance ?? row.attendanceStatus;
    setErrors((prev) => ({ ...prev, [row.enrollmentId]: "" }));

    let mark: number | null = null;
    if (attendanceStatus === "PRESENT") {
      const text = (markTextRef.current[row.enrollmentId] ?? "").trim();
      if (text !== "") {
        const parsed = Number(text);
        if (Number.isNaN(parsed)) {
          setErrors((prev) => ({
            ...prev,
            [row.enrollmentId]: "Enter a valid number",
          }));
          return;
        }
        if (parsed < 0 || parsed > maximumMarks) {
          setErrors((prev) => ({
            ...prev,
            [row.enrollmentId]: `Must be 0–${maximumMarks}`,
          }));
          return;
        }
        mark = parsed;
      }
    }

    // Nothing changed since the last save (e.g. tabbing past an untouched
    // row) — don't write, and don't create an empty result row.
    if (
      overrideAttendance === undefined &&
      attendanceStatus === row.attendanceStatus &&
      mark === row.mark &&
      (row.resultId !== null || mark === null)
    ) {
      return;
    }

    setSaving((prev) => ({ ...prev, [row.enrollmentId]: true }));
    try {
      const result = await saveResult(assessmentId, {
        enrollmentId: row.enrollmentId,
        mark,
        attendanceStatus,
        currentUpdatedAt: row.updatedAt,
        groupId,
      });
      updateRow(index, {
        mark,
        attendanceStatus,
        resultId: result.resultId,
        updatedAt: result.updatedAt,
      });
      rowsRef.current = rowsRef.current.map((r, i) =>
        i === index ? { ...r, mark, attendanceStatus, resultId: result.resultId, updatedAt: result.updatedAt } : r
      );
      flashSaved(row.enrollmentId);
      onResultRecorded?.(row.enrollmentId);
    } catch (error) {
      if (error instanceof Error && error.message === "STALE_WRITE") {
        toast.error(
          "This result was changed elsewhere. Refreshing with the latest data…"
        );
        router.refresh();
        return;
      }
      const message =
        error instanceof Error && error.message === "MARK_OUT_OF_RANGE"
          ? `Must be 0–${maximumMarks}`
          : "Could not save. Try again.";
      setErrors((prev) => ({ ...prev, [row.enrollmentId]: message }));
    } finally {
      setSaving((prev) => ({ ...prev, [row.enrollmentId]: false }));
    }
  }

  async function onAttendanceChange(index: number, status: AttendanceStatus) {
    updateRow(index, { attendanceStatus: status });
    if (status !== "PRESENT") {
      setMarkText((prev) => ({ ...prev, [rows[index].enrollmentId]: "" }));
    }
    // Pass the new status explicitly — saveRow must not rely on the `rows`
    // state update above having landed yet (React hasn't re-rendered at this
    // point), or it would save using the stale pre-change attendance status.
    await saveRow(index, status);
  }

  function focusRow(index: number) {
    markRefs.current[index]?.focus();
    markRefs.current[index]?.select();
  }

  function handleKeyDown(
    e: React.KeyboardEvent<HTMLInputElement>,
    index: number
  ) {
    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      const goingBack = e.key === "Tab" && e.shiftKey;
      saveRow(index).then(() => {
        focusRow(goingBack ? index - 1 : index + 1);
      });
    }
  }

  function openCorrection(row: GridRow) {
    setCorrecting(row);
    setCorrectionMark(row.mark === null ? "" : String(row.mark));
    setCorrectionReason("");
  }

  async function submitCorrection() {
    if (!correcting?.resultId) return;
    const parsed = Number(correctionMark);
    if (Number.isNaN(parsed) || parsed < 0 || parsed > maximumMarks) {
      toast.error(`Enter a mark between 0 and ${maximumMarks}.`);
      return;
    }
    if (!correctionReason.trim()) {
      toast.error("A reason is required.");
      return;
    }

    setCorrectionSubmitting(true);
    try {
      await correctResult(assessmentId, correcting.resultId, {
        newMark: parsed,
        reason: correctionReason.trim(),
      });
      toast.success("Result corrected.");
      setCorrecting(null);
      router.refresh();
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setCorrectionSubmitting(false);
    }
  }

  // Add result — a NEW draft row for a student who currently has none, on
  // an already-published assessment. Deliberately only ever offered for a
  // row whose resultId is null (see the action cell below), so there's no
  // way to reach this for a student who already has a result.
  function openAddLate(row: GridRow) {
    setAddingRow(row);
    setAddMarkText("");
    setAddAttendance("PRESENT");
  }

  async function submitAddLate() {
    if (!addingRow) return;

    let mark: number | null = null;
    if (addAttendance === "PRESENT") {
      const text = addMarkText.trim();
      if (text !== "") {
        const parsed = Number(text);
        if (Number.isNaN(parsed) || parsed < 0 || parsed > maximumMarks) {
          toast.error(`Enter a mark between 0 and ${maximumMarks}, or leave it blank.`);
          return;
        }
        mark = parsed;
      }
    }

    setAddSubmitting(true);
    try {
      await addLateResult(assessmentId, {
        enrollmentId: addingRow.enrollmentId,
        mark,
        attendanceStatus: addAttendance,
        groupId,
      });
      toast.success(
        `${addingRow.studentName} added as a draft result — publish it when ready.`
      );
      onResultRecorded?.(addingRow.enrollmentId);
      setAddingRow(null);
      router.refresh();
    } catch (error) {
      toast.error(
        getActionErrorMessage(error, "Could not add this student. Try again.")
      );
    } finally {
      setAddSubmitting(false);
    }
  }

  async function onPublishLate(row: GridRow) {
    if (!row.resultId) return;
    if (
      !window.confirm(
        `Publish ${row.studentName}'s result now? Once published, it becomes visible to the student and can only be changed through the correction flow.`
      )
    ) {
      return;
    }
    setPublishingResultId(row.resultId);
    try {
      await publishLateResult(assessmentId, row.resultId);
      toast.success(`${row.studentName}'s result published.`);
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not publish. Try again."));
    } finally {
      setPublishingResultId(null);
    }
  }

  const normalizedSearch = search.trim().toLowerCase();
  const visibleRows = useMemo(() => {
    const indexed = rows.map((row, index) => ({ row, index }));
    if (!normalizedSearch) return indexed;
    return indexed.filter(
      ({ row }) =>
        row.studentName.toLowerCase().includes(normalizedSearch) ||
        row.studentNo.toLowerCase().includes(normalizedSearch)
    );
  }, [rows, normalizedSearch]);

  const marked = rows.filter((r) => r.resultId !== null && (r.mark !== null || r.attendanceStatus !== "PRESENT")).length;
  const numeric = rows.filter((r) => r.mark !== null).map((r) => r.mark as number);
  const average = numeric.length ? Math.round((numeric.reduce((a, b) => a + b, 0) / numeric.length) * 10) / 10 : null;
  const highest = numeric.length ? Math.max(...numeric) : null;
  const colCount = mode === "GROUP" ? 4 : 3;

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
      <div className="flex flex-col gap-3 border-b border-border p-3 sm:flex-row sm:items-center">
        <TableSearchInput
          value={search}
          onChange={setSearch}
          delay={120}
          placeholder="Search by student name or ID…"
          className="sm:max-w-sm"
        />
        <div className="flex flex-wrap items-center gap-2 text-xs sm:ml-auto">
          <span className="flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 font-medium">
            <Check className="size-3.5 text-emerald-600" />
            {marked}/{rows.length} marked
          </span>
          {average !== null && (
            <span className="rounded-full bg-muted px-2.5 py-1 font-medium">
              Avg <span className="tabular-nums">{average}</span> / {maximumMarks}
            </span>
          )}
          {highest !== null && (
            <span className="rounded-full bg-muted px-2.5 py-1 font-medium">
              Top <span className="tabular-nums">{highest}</span>
            </span>
          )}
          {!readOnly && (
            <span className="hidden items-center gap-1 text-muted-foreground lg:flex">
              <SquarePen className="size-3.5" /> Saves automatically
            </span>
          )}
        </div>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Student</TableHead>
            {mode === "GROUP" && <TableHead>Group</TableHead>}
            <TableHead className="text-right">Mark</TableHead>
            <TableHead className="w-40" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {visibleRows.map(({ row, index }) => {
            // A late-added result still sitting in DRAFT while the
            // assessment overall is PUBLISHED — the only case where a row
            // stays editable even though the rest of the grid is read-only.
            const isLateDraft = canLateAdd && row.resultStatus === "DRAFT";
            const rowEditable = !readOnly || isLateDraft;
            const isSaving = !!saving[row.enrollmentId];
            const saved = !!justSaved[row.enrollmentId];
            const error = errors[row.enrollmentId];
            const markDisabled = !rowEditable || row.attendanceStatus !== "PRESENT";
            const hasSaved =
              row.resultId !== null && (row.mark !== null || row.attendanceStatus !== "PRESENT");
            const tone = scoreTone(row.mark, maximumMarks, row.attendanceStatus);

            return (
              <TableRow
                key={row.enrollmentId}
                className={cn(saved && "bg-emerald-50/70 transition-colors duration-700")}
              >
                <TableCell>
                  <div className="flex items-center gap-3">
                    <div
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                        avatarTone(row.studentNo)
                      )}
                    >
                      {initials(row.studentName)}
                    </div>
                    <div className="min-w-0">
                      <div className="font-medium text-foreground">{row.studentName}</div>
                      <div className="font-mono text-xs text-muted-foreground">{row.studentNo}</div>
                      {row.carriedOver?.map((source) => (
                        <p
                          key={source.enrollmentId}
                          className="mt-1 max-w-xs text-xs font-normal whitespace-normal text-muted-foreground"
                          title="Read-only — earned in the student's previous class"
                        >
                          <span className="font-medium text-foreground/80">
                            Carried over from {source.classLabel} ({source.lecturerName})
                          </span>
                          {" — "}
                          {source.marks.map(formatCarriedOverMark).join(", ")}
                        </p>
                      ))}
                    </div>
                  </div>
                </TableCell>
                {mode === "GROUP" && <TableCell>{row.groupName ?? "—"}</TableCell>}
                <TableCell className="text-right">
                  <div className="flex flex-col items-end gap-1">
                    <div className="flex items-center gap-2">
                      {row.attendanceStatus !== "PRESENT" && (
                        <button
                          type="button"
                          disabled={!rowEditable}
                          onClick={() => onAttendanceChange(index, "PRESENT")}
                          title={rowEditable ? "Mark as present to enter a mark" : undefined}
                          className="flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700 enabled:hover:bg-slate-200"
                        >
                          {row.attendanceStatus === "ABSENT" ? "Absent" : "Exempt"}
                          {rowEditable && <X className="size-3" />}
                        </button>
                      )}
                      {row.isCorrected && <Badge variant="outline">Corrected</Badge>}
                      {isLateDraft && <Badge variant="draft">Draft</Badge>}
                      <div
                        className={cn(
                          "flex h-10 w-32 items-center rounded-xl border bg-card pr-2.5 shadow-xs transition-all",
                          "focus-within:border-primary focus-within:shadow-[0_0_0_4px_color-mix(in_oklab,var(--primary)_14%,transparent)]",
                          error
                            ? "border-red-400 shadow-[0_0_0_3px_rgb(239_68_68/0.12)]"
                            : saved
                              ? "border-emerald-400 shadow-[0_0_0_3px_rgb(16_185_129/0.14)]"
                              : "border-input",
                          markDisabled && "bg-muted/50 opacity-70"
                        )}
                      >
                        <input
                          ref={(el) => {
                            markRefs.current[index] = el;
                          }}
                          type="text"
                          inputMode="decimal"
                          aria-label={`Mark for ${row.studentName}`}
                          placeholder={markDisabled ? "—" : "0"}
                          className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-right text-base font-semibold tabular-nums outline-none placeholder:font-normal placeholder:text-muted-foreground/60 disabled:cursor-not-allowed"
                          disabled={markDisabled}
                          value={markText[row.enrollmentId] ?? ""}
                          onChange={(e) => {
                            const text = e.target.value;
                            setMarkText((prev) => ({ ...prev, [row.enrollmentId]: text }));
                            if (error) setErrors((prev) => ({ ...prev, [row.enrollmentId]: "" }));
                            scheduleAutosave(index, row.enrollmentId, text);
                          }}
                          onKeyDown={(e) => handleKeyDown(e, index)}
                          onFocus={(e) => e.currentTarget.select()}
                          onBlur={() => saveRow(index)}
                        />
                        <span className="text-xs whitespace-nowrap text-muted-foreground">/ {maximumMarks}</span>
                      </div>
                      <span className="flex size-7 shrink-0 items-center justify-center" aria-live="polite">
                        {isSaving ? (
                          <Loader2 className="size-4 animate-spin text-primary" aria-label="Saving" />
                        ) : error ? (
                          <AlertCircle className="size-5 text-destructive" />
                        ) : hasSaved ? (
                          <span className="relative flex size-7">
                            <span
                              title={tone.label}
                              className={cn(
                                "flex size-7 items-center justify-center rounded-full text-white",
                                tone.tick,
                                saved && "sams-saved-tick"
                              )}
                            >
                              <Check className="size-4" strokeWidth={3} aria-label={tone.label} />
                            </span>
                            {saved && (
                              <span
                                aria-hidden
                                className="sams-emoji-float pointer-events-none absolute -top-1 left-1/2 text-xl"
                              >
                                {tone.emoji}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="size-7 rounded-full border-2 border-dashed border-border" title="Not entered yet" />
                        )}
                      </span>
                    </div>
                    {error && (
                      <span className="flex items-center gap-1 text-xs text-destructive">
                        <AlertCircle className="size-3.5" /> {error}
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-2">
                    {readOnly && row.resultStatus === "PUBLISHED" && row.resultId && (
                      <Button variant="outline" size="sm" onClick={() => openCorrection(row)}>
                        <SquarePen className="size-3.5" /> Correct
                      </Button>
                    )}
                    {canLateAdd && row.resultId === null && (
                      <Button variant="outline" size="sm" onClick={() => openAddLate(row)}>
                        <UserPlus className="size-3.5" /> Add result
                      </Button>
                    )}
                    {isLateDraft && (
                      <Button
                        size="sm"
                        onClick={() => onPublishLate(row)}
                        disabled={publishingResultId === row.resultId}
                      >
                        {publishingResultId === row.resultId ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Send className="size-3.5" />
                        )}
                        {publishingResultId === row.resultId ? "Publishing…" : "Publish"}
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={colCount} className="py-10 text-center text-muted-foreground">
                No students are actively enrolled in this course, class, and semester.
              </TableCell>
            </TableRow>
          )}
          {rows.length > 0 && visibleRows.length === 0 && (
            <TableRow>
              <TableCell colSpan={colCount} className="py-10 text-center text-muted-foreground">
                No students match your search.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      <Dialog
        open={!!correcting}
        onOpenChange={(open) => !open && setCorrecting(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Correct result</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              {correcting?.studentName} — current mark:{" "}
              {correcting?.mark ?? "—"}
            </p>
            <div className="flex flex-col gap-1">
              <Label htmlFor="correction-mark">New mark</Label>
              <Input
                id="correction-mark"
                type="number"
                step="0.01"
                min="0"
                max={maximumMarks}
                value={correctionMark}
                onChange={(e) => setCorrectionMark(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="correction-reason">Reason (required)</Label>
              <Input
                id="correction-reason"
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
              />
            </div>
            <Button
              onClick={submitCorrection}
              disabled={correctionSubmitting}
            >
              Save correction
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!addingRow}
        onOpenChange={(open) => !open && setAddingRow(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add student to published results</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              {addingRow?.studentName} ({addingRow?.studentNo}) has no result
              yet for this assessment — e.g. a late enrollment, class
              transfer, or repeater added after this assessment was already
              published. This creates a new DRAFT result for them only;
              every other student&apos;s published mark is untouched. You&apos;ll
              need to publish it separately once you&apos;re ready.
            </p>
            <div className="flex flex-col gap-1">
              <Label htmlFor="add-late-attendance">Attendance</Label>
              <Select
                value={addAttendance}
                onValueChange={(value) => {
                  const status = value as AttendanceStatus;
                  setAddAttendance(status);
                  if (status !== "PRESENT") setAddMarkText("");
                }}
                items={ATTENDANCE_ITEMS}
              >
                <SelectTrigger id="add-late-attendance">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ATTENDANCE_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="add-late-mark">Mark</Label>
              <Input
                id="add-late-mark"
                type="text"
                inputMode="decimal"
                placeholder="Leave blank to enter later"
                disabled={addAttendance !== "PRESENT"}
                value={addMarkText}
                onChange={(e) => setAddMarkText(e.target.value)}
              />
            </div>
            <Button onClick={submitAddLate} disabled={addSubmitting}>
              {addSubmitting ? "Adding…" : "Add as draft"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
