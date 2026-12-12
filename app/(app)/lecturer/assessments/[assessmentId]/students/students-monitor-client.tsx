"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Code2,
  ExternalLink,
  FileClock,
  Laptop,
  Loader2,
  Minus,
  MonitorSmartphone,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  UserX,
  Users,
  Lock,
  X,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { TableSearchInput } from "@/components/ui/table-search-input";
import { REOPEN_DEADLINE_MESSAGE, getActionErrorMessage } from "@/lib/action-error";
import { MAX_DEVICES_LIMIT, isPastDeadline } from "@/lib/coding";
import { useVisibleInterval } from "@/lib/use-visible-interval";
import { cn } from "@/lib/utils";
import { CodingReviewDialog } from "../coding-review-dialog";
import { removeCodingDevice, reopenCodingSubmission, resetCodingDevice, setCodingMaxDevices, unlockPasteLock } from "../coding-review-actions";

import { StudentAccessCard } from "./student-access-card";

export interface MonitorRow {
  enrollmentId: string;
  studentName: string;
  studentNo: string;
  status: "NOT_STARTED" | "IN_PROGRESS" | "SUBMITTED";
  online: boolean;
  lastSeenAt: string | null;
  startedAt: string | null;
  lastSavedAt: string | null;
  submittedAt: string | null;
  fileCount: number;
  pasteAttempts: number;
  otherDeviceAttempts: number;
  lockedOut: boolean;
  maxDevices: number;
  devices: { id: string; label: string; firstSeenAt: string; lastSeenAt: string }[];
  mark: number | null;
  attendance: "PRESENT" | "ABSENT" | "EXEMPT" | null;
}

type Filter = "all" | "online" | "working" | "submitted" | "not_started" | "flagged";

function ago(iso: string | null, nowMs: number) {
  if (!iso) return "—";
  const s = Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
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

export function StudentsMonitorClient({
  assessmentId,
  title,
  instructionTitle,
  languageLabel,
  deadline,
  token,
  courseName,
  className,
  maximumMarks,
  nowMs,
  rows,
}: {
  assessmentId: string;
  title: string;
  instructionTitle: string;
  languageLabel: string;
  deadline: string;
  token: string;
  courseName: string;
  className: string;
  maximumMarks: number;
  nowMs: number;
  rows: MonitorRow[];
}) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Live: re-fetch every 30s while this tab is visible.
  useVisibleInterval(() => startRefresh(() => router.refresh()), 30_000);

  const counts = useMemo(
    () => ({
      all: rows.length,
      online: rows.filter((r) => r.online).length,
      working: rows.filter((r) => r.status === "IN_PROGRESS").length,
      submitted: rows.filter((r) => r.status === "SUBMITTED").length,
      not_started: rows.filter((r) => r.status === "NOT_STARTED").length,
      flagged: rows.filter((r) => r.lockedOut || r.otherDeviceAttempts > 0 || r.pasteAttempts > 0).length,
    }),
    [rows]
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (filter === "online") return r.online;
        if (filter === "working") return r.status === "IN_PROGRESS";
        if (filter === "submitted") return r.status === "SUBMITTED";
        if (filter === "not_started") return r.status === "NOT_STARTED";
        if (filter === "flagged") return r.lockedOut || r.otherDeviceAttempts > 0 || r.pasteAttempts > 0;
        return true;
      })
      .filter((r) => !q || r.studentName.toLowerCase().includes(q) || r.studentNo.toLowerCase().includes(q))
      .sort((a, b) => Number(b.online) - Number(a.online) || a.studentName.localeCompare(b.studentName));
  }, [rows, filter, query]);
  // Review walks the students currently shown (same filter/search).
  const reviewPos = reviewing ? visible.findIndex((r) => r.enrollmentId === reviewing) : -1;
  const [reviewFull, setReviewFull] = useState(false);

  async function run(key: string, fn: () => Promise<unknown>, success: string) {
    setBusy(key);
    try {
      await fn();
      toast.success(success);
      startRefresh(() => router.refresh());
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Something went wrong. Please try again."));
    } finally {
      setBusy(null);
    }
  }

  function resetAll(r: MonitorRow) {
    if (
      !window.confirm(
        `Reset ${r.studentName}'s computers?\n\nTheir work stays safe. The next computer that opens their ID (up to ${r.maxDevices}) will be allowed in.`
      )
    )
      return;
    void run(`reset:${r.enrollmentId}`, () => resetCodingDevice(assessmentId, r.enrollmentId), `${r.studentName} can now open their ID on a new computer.`);
  }

  function openAgain(r: MonitorRow) {
    if (isPastDeadline(deadline)) {
      toast.error(REOPEN_DEADLINE_MESSAGE);
      return;
    }
    if (!window.confirm(`Open ${r.studentName}'s submitted work again?\n\nThey can edit and submit it again until the deadline. Their code stays as it is.`)) return;
    void run(
      `reopen:${r.enrollmentId}`,
      () => reopenCodingSubmission(assessmentId, r.enrollmentId),
      `Opened again — ${r.studentName} can reload the page and keep working.`
    );
  }

  function unlockPaste(r: MonitorRow) {
    if (!window.confirm(`Unlock ${r.studentName}'s editor?\n\nTheir paste count goes back to 0 and they get a fresh set of warnings.`)) return;
    void run(`paste:${r.enrollmentId}`, () => unlockPasteLock(assessmentId, r.enrollmentId), `${r.studentName}'s editor is unlocked.`);
  }

  function removeOne(r: MonitorRow, deviceId: string, label: string) {
    if (!window.confirm(`Remove "${label}" from ${r.studentName}'s computers?`)) return;
    void run(`dev:${deviceId}`, () => removeCodingDevice(assessmentId, r.enrollmentId, deviceId), "Computer removed.");
  }

  function setMax(r: MonitorRow, n: number) {
    void run(
      `max:${r.enrollmentId}`,
      () => setCodingMaxDevices(assessmentId, r.enrollmentId, n),
      `${r.studentName} may now use ${n} computer${n === 1 ? "" : "s"}.`
    );
  }

  const deadlineDate = new Date(deadline);
  const closed = deadlineDate.getTime() <= nowMs;

  const FILTERS: { key: Filter; label: string; icon: React.ElementType; tone: string }[] = [
    { key: "online", label: "In editor now", icon: MonitorSmartphone, tone: "text-emerald-600" },
    { key: "working", label: "Working", icon: FileClock, tone: "text-amber-600" },
    { key: "submitted", label: "Submitted", icon: CheckCircle2, tone: "text-sky-600" },
    { key: "not_started", label: "Not started", icon: UserX, tone: "text-slate-500" },
    { key: "flagged", label: "Warnings", icon: ShieldAlert, tone: "text-red-600" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={`/lecturer/assessments/${assessmentId}`}
        className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-primary"
      >
        <ArrowLeft className="size-4" /> Back to marks
      </Link>

      {/* Header */}
      <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
        <div className="h-1 bg-gradient-to-r from-sky-500 via-indigo-500 to-violet-500" />
        <div className="flex flex-col gap-5 p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700">
              <Users className="size-7" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-semibold tracking-tight">Students in the code editor</h1>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {title} · {instructionTitle}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span className="flex items-center gap-1 rounded-md bg-indigo-100 px-1.5 py-0.5 font-semibold text-indigo-700">
                  <Code2 className="size-3" /> {languageLabel}
                </span>
                <span>
                  {courseName} · {className}
                </span>
                <span className={cn("flex items-center gap-1", closed && "font-medium text-red-600")}>
                  <Clock className="size-3" />
                  {closed ? "Closed " : "Due "}
                  {deadlineDate.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                </span>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="outline" onClick={() => startRefresh(() => router.refresh())} disabled={refreshing}>
                <RefreshCw className={cn("size-4", refreshing && "animate-spin")} /> Refresh
              </Button>
              <Button variant="outline" nativeButton={false} render={<a href={`/code/${token}`} target="_blank" rel="noreferrer" />}>
                <ExternalLink className="size-4" /> Student page
              </Button>
            </div>
          </div>

          {/* Stat filters */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatButton active={filter === "all"} onClick={() => setFilter("all")} icon={Users} label="All students" value={counts.all} tone="text-foreground" />
            {FILTERS.map((f) => (
              <StatButton
                key={f.key}
                active={filter === f.key}
                onClick={() => setFilter(f.key)}
                icon={f.icon}
                label={f.label}
                value={counts[f.key]}
                tone={f.tone}
                pulse={f.key === "online" && counts.online > 0}
              />
            ))}
          </div>
        </div>
      </section>

      <StudentAccessCard assessmentId={assessmentId} className={className} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full sm:max-w-xs">
          <TableSearchInput value={query} onChange={setQuery} placeholder="Search name or student ID" />
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" /> Updates every 30 seconds
        </p>
      </div>

      {/* Students */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
        <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1.1fr)_minmax(0,1.8fr)_minmax(0,0.9fr)_auto] gap-4 border-b border-border bg-muted/40 px-5 py-2.5 text-xs font-semibold text-muted-foreground lg:grid">
          <span>Student</span>
          <span>Status</span>
          <span>Computers</span>
          <span>Mark</span>
          <span className="w-28" />
        </div>
        {visible.length === 0 ? (
          <div className="px-6 py-14 text-center text-sm text-muted-foreground">
            {rows.length === 0 ? "No students are actively enrolled in this class." : "No students match."}
          </div>
        ) : (
          visible.map((r) => (
            <div
              key={r.enrollmentId}
              className={cn(
                "grid gap-4 border-b border-border/70 px-5 py-4 transition-colors last:border-0 hover:bg-primary/[0.02] lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1.1fr)_minmax(0,1.8fr)_minmax(0,0.9fr)_auto] lg:items-center",
                r.online && "bg-emerald-50/40"
              )}
            >
              {/* Student */}
              <div className="flex min-w-0 items-center gap-3">
                <div className="relative">
                  <div className="flex size-10 items-center justify-center rounded-full bg-indigo-100 text-xs font-semibold text-indigo-700">
                    {initials(r.studentName)}
                  </div>
                  {r.online && (
                    <span className="absolute -right-0.5 -bottom-0.5 flex size-3.5 items-center justify-center rounded-full bg-white">
                      <span className="size-2.5 animate-pulse rounded-full bg-emerald-500" />
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate font-medium">{r.studentName}</div>
                  <div className="font-mono text-xs text-muted-foreground">{r.studentNo}</div>
                </div>
              </div>

              {/* Status */}
              <div className="flex flex-col gap-1 text-xs">
                <StatusPill r={r} />
                <span className="text-muted-foreground">
                  {r.online
                    ? "In the editor now"
                    : r.status === "SUBMITTED"
                      ? `Submitted ${ago(r.submittedAt, nowMs)}`
                      : r.lastSeenAt
                        ? `Last seen ${ago(r.lastSeenAt, nowMs)}`
                        : "Hasn't opened it yet"}
                  {r.status !== "NOT_STARTED" && ` · ${r.fileCount} file${r.fileCount === 1 ? "" : "s"}`}
                </span>
                {r.lockedOut && (
                  <button
                    type="button"
                    onClick={() => unlockPaste(r)}
                    disabled={busy === `paste:${r.enrollmentId}`}
                    className="flex w-fit items-center gap-1 rounded-md bg-red-600 px-2 py-1 font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                    title="Locked after too many paste tries — click to unlock"
                  >
                    <Lock className="size-3" /> Locked (paste) · Unlock
                  </button>
                )}
                {(r.pasteAttempts > 0 || r.otherDeviceAttempts > 0) && (
                  <span className="flex flex-wrap gap-1">
                    {r.pasteAttempts > 0 && (
                      <span className="rounded bg-red-50 px-1.5 py-0.5 font-medium text-red-700" title="Blocked copy/paste tries">
                        {r.pasteAttempts} paste tries
                      </span>
                    )}
                    {r.otherDeviceAttempts > 0 && (
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800" title="Tries to open this ID on another computer (blocked)">
                        {r.otherDeviceAttempts}× other computer
                      </span>
                    )}
                  </span>
                )}
              </div>

              {/* Computers */}
              <div className="flex flex-col gap-2">
                {r.status === "NOT_STARTED" ? (
                  <span className="text-xs text-muted-foreground">—</span>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex items-center gap-1 text-xs font-medium">
                        <Laptop className="size-3.5 text-muted-foreground" />
                        {r.devices.length} / {r.maxDevices} computer{r.maxDevices === 1 ? "" : "s"}
                      </span>
                      <div className="flex items-center rounded-lg border border-border">
                        <button
                          type="button"
                          title="Allow one computer fewer"
                          disabled={busy !== null || r.maxDevices <= 1}
                          onClick={() => setMax(r, r.maxDevices - 1)}
                          className="flex size-7 items-center justify-center rounded-l-lg text-muted-foreground hover:bg-muted disabled:opacity-30"
                        >
                          <Minus className="size-3.5" />
                        </button>
                        <span className="w-6 text-center text-xs font-semibold tabular-nums">
                          {busy === `max:${r.enrollmentId}` ? <Loader2 className="mx-auto size-3 animate-spin" /> : r.maxDevices}
                        </span>
                        <button
                          type="button"
                          title="Allow one more computer"
                          disabled={busy !== null || r.maxDevices >= MAX_DEVICES_LIMIT}
                          onClick={() => setMax(r, r.maxDevices + 1)}
                          className="flex size-7 items-center justify-center rounded-r-lg text-muted-foreground hover:bg-muted disabled:opacity-30"
                        >
                          <Plus className="size-3.5" />
                        </button>
                      </div>
                      {r.devices.length > 0 && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => resetAll(r)}
                          disabled={busy !== null}
                          className="h-7 border-amber-200 text-amber-800 hover:bg-amber-50"
                        >
                          {busy === `reset:${r.enrollmentId}` ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="size-3.5" />
                          )}
                          Reset
                        </Button>
                      )}
                    </div>
                    {r.devices.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {r.devices.map((d, i) => (
                          <span
                            key={d.id}
                            title={`First used ${new Date(d.firstSeenAt).toLocaleString()} · last seen ${new Date(d.lastSeenAt).toLocaleString()}`}
                            className="group flex items-center gap-1 rounded-md border border-border bg-muted/40 py-0.5 pr-1 pl-2 text-[11px]"
                          >
                            <span className="font-medium">#{i + 1}</span> {d.label}
                            <span className="text-muted-foreground">· {ago(d.lastSeenAt, nowMs)}</span>
                            <button
                              type="button"
                              title="Remove this computer"
                              disabled={busy !== null}
                              onClick={() => removeOne(r, d.id, d.label)}
                              className="rounded p-0.5 text-muted-foreground hover:bg-red-100 hover:text-red-600"
                            >
                              {busy === `dev:${d.id}` ? <Loader2 className="size-3 animate-spin" /> : <X className="size-3" />}
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Mark */}
              <div className="text-sm">
                {r.attendance && r.attendance !== "PRESENT" ? (
                  <span className="text-xs text-muted-foreground">{r.attendance === "ABSENT" ? "Absent" : "Exempt"}</span>
                ) : r.mark !== null ? (
                  <span className="font-semibold tabular-nums">
                    {r.mark}
                    <span className="font-normal text-muted-foreground"> / {maximumMarks}</span>
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">Not marked</span>
                )}
              </div>

              {/* Actions */}
              <div className="flex w-28 flex-col gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={r.status === "NOT_STARTED"}
                  onClick={() => setReviewing(r.enrollmentId)}
                  className="w-full border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                >
                  <Code2 className="size-3.5" /> Review
                </Button>
                {r.status === "SUBMITTED" && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy !== null}
                    onClick={() => openAgain(r)}
                    title="Let this student edit and submit again"
                    className="w-full border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                  >
                    {busy === `reopen:${r.enrollmentId}` ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="size-3.5" />
                    )}
                    Open again
                  </Button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {reviewing && (
        <CodingReviewDialog
          key={reviewing}
          assessmentId={assessmentId}
          enrollmentId={reviewing}
          onClose={() => setReviewing(null)}
          onReopened={() => startRefresh(() => router.refresh())}
          onMarkSaved={() => startRefresh(() => router.refresh())}
          onPrev={reviewPos > 0 ? () => setReviewing(visible[reviewPos - 1].enrollmentId) : undefined}
          onNext={
            reviewPos >= 0 && reviewPos < visible.length - 1
              ? () => setReviewing(visible[reviewPos + 1].enrollmentId)
              : undefined
          }
          position={reviewPos >= 0 ? `${reviewPos + 1} of ${visible.length}` : undefined}
          fullPreview={reviewFull}
          onFullPreviewChange={setReviewFull}
        />
      )}
    </div>
  );
}

function StatusPill({ r }: { r: MonitorRow }) {
  if (r.online)
    return (
      <span className="flex w-fit items-center gap-1.5 rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
        <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" /> Coding now
      </span>
    );
  const map = {
    NOT_STARTED: ["Not started", "bg-slate-100 text-slate-600"],
    IN_PROGRESS: ["Working", "bg-amber-100 text-amber-800"],
    SUBMITTED: ["Submitted", "bg-sky-100 text-sky-800"],
  } as const;
  const [label, cls] = map[r.status];
  return <span className={cn("w-fit rounded-full px-2 py-0.5 font-semibold", cls)}>{label}</span>;
}

function StatButton({
  active,
  onClick,
  icon: Icon,
  label,
  value,
  tone,
  pulse,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ElementType;
  label: string;
  value: number;
  tone: string;
  pulse?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex items-center gap-3 rounded-xl border p-3 text-left transition-all",
        active
          ? "border-primary bg-primary/[0.06] shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_14%,transparent)]"
          : "border-border bg-background/60 hover:border-foreground/25"
      )}
    >
      <div className={cn("relative flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted", tone)}>
        <Icon className="size-4.5" />
        {pulse && <span className="absolute -top-0.5 -right-0.5 size-2.5 animate-ping rounded-full bg-emerald-500" />}
      </div>
      <div className="min-w-0">
        <div className="text-xl leading-none font-semibold tabular-nums">{value}</div>
        <div className="mt-1 truncate text-xs text-muted-foreground">{label}</div>
      </div>
    </button>
  );
}
