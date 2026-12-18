"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Code2, Copy, ExternalLink, MessageCircle, ShieldCheck, Users } from "lucide-react";
import { LANGUAGE_META, isPastDeadline, type CodingLanguageValue } from "@/lib/coding";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/layout/page-header";
import { getActionErrorMessage } from "@/lib/action-error";
import { publishAssessment, publishDraftResults } from "./actions";
import { ResultGrid, type GridRow } from "./result-grid";
import { GroupResultGrid } from "./group-result-grid";
import type { Student, StudentGroup, GroupMember } from "@prisma/client";

type GroupWithMembers = StudentGroup & {
  members: (GroupMember & { student: Student })[];
};

export function AssessmentDetailClient({
  assessmentId,
  title,
  status,
  mode,
  examPhase,
  maximumMarks,
  typeName,
  courseName,
  className,
  semesterName,
  gridRows,
  groups,
  assignmentId,
  coding,
}: {
  assessmentId: string;
  title: string;
  status: "DRAFT" | "PUBLISHED" | "CLOSED";
  mode: "INDIVIDUAL" | "GROUP";
  examPhase: "MIDTERM" | "FINAL";
  maximumMarks: number;
  typeName: string;
  courseName: string;
  className: string;
  semesterName: string;
  gridRows: GridRow[];
  groups: GroupWithMembers[];
  assignmentId: string;
  coding: {
    token: string;
    instructionTitle: string;
    language: CodingLanguageValue;
    deadline: string;
    requirePhone: boolean;
  } | null;
}) {
  const router = useRouter();
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const enteredCount = gridRows.filter(
    (r) => r.mark !== null || r.attendanceStatus !== "PRESENT",
  ).length;

  // Live "X of Y students have a result" coverage summary — draft or
  // published both count, since the question is "does a result row exist
  // at all", not "is it visible to the student". Seeded once from the
  // server-fetched gridRows, then kept live entirely through direct
  // callbacks from the grid(s) below at the exact moment a result is
  // created (saveResult's first save for a student, a group's "same mark"
  // save, or a late-add) — never by waiting on a page reload, and never by
  // re-deriving from props, since a client component's own useState won't
  // pick up a later prop change on its own.
  const [hasResultByEnrollment, setHasResultByEnrollment] = useState<
    Record<string, boolean>
  >(() =>
    Object.fromEntries(
      gridRows.map((r) => [r.enrollmentId, r.resultId !== null]),
    ),
  );
  const resultCount = Object.values(hasResultByEnrollment).filter(
    Boolean,
  ).length;
  const totalStudents = gridRows.length;
  const missingCount = totalStudents - resultCount;

  function markResultRecorded(enrollmentId: string) {
    setHasResultByEnrollment((prev) =>
      prev[enrollmentId] ? prev : { ...prev, [enrollmentId]: true },
    );
  }

  async function onPublish() {
    setPublishing(true);
    try {
      await publishAssessment(assessmentId);
      toast.success("Results published.");
      setPublishOpen(false);
      router.refresh();
    } catch (error) {
      toast.error(
        getActionErrorMessage(error, "Something went wrong. Please try again."),
      );
    } finally {
      setPublishing(false);
    }
  }

  // Marks entered as DRAFT on this (published) assessment before marks
  // started publishing straight away: students still see them as Pending.
  const draftCount = status === "PUBLISHED" ? gridRows.filter((r) => r.resultStatus === "DRAFT").length : 0;
  const [publishingDrafts, setPublishingDrafts] = useState(false);
  async function onPublishDrafts() {
    setPublishingDrafts(true);
    try {
      const { published } = await publishDraftResults(assessmentId);
      toast.success(`${published} mark${published === 1 ? "" : "s"} published — students can see them now.`);
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not publish. Please try again."));
    } finally {
      setPublishingDrafts(false);
    }
  }

  const readOnly = status !== "DRAFT";
  // Late-add (a new result for a student with none yet) only makes sense
  // once the assessment is PUBLISHED — a DRAFT assessment already lets
  // every enrolled student be entered normally, and a CLOSED one is fully
  // immutable (same "closing is one-way" rule as everywhere else).
  const canLateAdd = status === "PUBLISHED";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={title}
        description={`${typeName} · ${courseName} · ${className} · ${semesterName} · Max ${maximumMarks}`}
        action={
          <div className="flex items-center gap-2">
            <Badge variant="outline">
              {examPhase === "FINAL" ? "Final" : "Midterm"}
            </Badge>
            <Badge variant={status === "PUBLISHED" ? "published" : "draft"}>
              {status}
            </Badge>
            {status === "DRAFT" && (
              <Button onClick={() => setPublishOpen(true)}>Publish</Button>
            )}
          </div>
        }
      />

      {draftCount > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center">
          <div className="flex-1 text-sm text-amber-900">
            <p className="font-semibold">
              {draftCount} mark{draftCount === 1 ? " is" : "s are"} still Draft
            </p>
            <p className="text-amber-800">Students see {draftCount === 1 ? "it" : "them"} as “Pending” until published.</p>
          </div>
          <Button onClick={onPublishDrafts} disabled={publishingDrafts}>
            {publishingDrafts ? "Publishing…" : `Publish all ${draftCount}`}
          </Button>
        </div>
      )}

      {coding && <CodingTaskCard assessmentId={assessmentId} coding={coding} rows={gridRows} />}

      {totalStudents > 0 && (
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">
            {resultCount} of {totalStudents}
          </span>{" "}
          students have a result
          {missingCount > 0 && ` — ${missingCount} missing`}
        </p>
      )}

      {mode === "GROUP" ? (
        <GroupResultGrid
          assessmentId={assessmentId}
          assignmentId={assignmentId}
          maximumMarks={maximumMarks}
          readOnly={readOnly}
          canLateAdd={canLateAdd}
          groups={groups}
          gridRows={gridRows}
          onResultRecorded={markResultRecorded}
        />
      ) : (
        <ResultGrid
          assessmentId={assessmentId}
          maximumMarks={maximumMarks}
          mode={mode}
          readOnly={readOnly}
          canLateAdd={canLateAdd}
          initialRows={gridRows}
          onResultRecorded={markResultRecorded}
        />
      )}

      <Dialog open={publishOpen} onOpenChange={setPublishOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publish results?</DialogTitle>
            <DialogDescription>
              {enteredCount} of {gridRows.length} students have a mark or
              attendance status recorded. Once published, results become visible
              to students and can only be changed through the correction flow.
            </DialogDescription>
          </DialogHeader>
          <Button onClick={onPublish} disabled={publishing}>
            {publishing ? "Publishing…" : "Publish results"}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const noopSubscribe = () => () => {};

function CodingTaskCard({
  assessmentId,
  coding,
  rows,
}: {
  assessmentId: string;
  coding: { token: string; instructionTitle: string; language: CodingLanguageValue; deadline: string; requirePhone: boolean };
  rows: GridRow[];
}) {
  const origin = useSyncExternalStore(noopSubscribe, () => window.location.origin, () => "");
  const url = `${origin}/code/${coding.token}`;
  const submitted = rows.filter((r) => r.coding?.status === "SUBMITTED").length;
  const working = rows.filter((r) => r.coding?.status === "IN_PROGRESS").length;
  const notStarted = rows.length - submitted - working;
  const due = new Date(coding.deadline);
  const past = isPastDeadline(due);
  const share = `${coding.instructionTitle}\n\nOpen your coding assignment here and enter your student ID${coding.requirePhone ? " and the last 4 digits of your phone" : ""}:\n${url}\n\nDeadline: ${due.toLocaleString()}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied.");
    } catch {
      toast.error("Couldn't copy — select the link and copy it.");
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-indigo-200 bg-card shadow-xs">
      <div className="h-1 bg-gradient-to-r from-sky-500 via-indigo-500 to-violet-500" />
      <div className="flex flex-col gap-4 p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
            <Code2 className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{coding.instructionTitle}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 font-semibold text-indigo-700">
                {LANGUAGE_META[coding.language].label}
              </span>
              <span className={past ? "font-medium text-red-600" : undefined}>
                <Clock className="mr-0.5 inline size-3" />
                {past ? "Closed " : "Due "}
                {due.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
              </span>
              <span className="flex items-center gap-1">
                <ShieldCheck className="size-3" />
                {coding.requirePhone ? "ID + last 4 phone digits" : "Student ID only"}
              </span>
            </div>
          </div>
          <div className="flex gap-2 text-center text-xs">
            <div className="rounded-lg bg-emerald-50 px-3 py-1.5 text-emerald-700">
              <div className="text-base font-semibold tabular-nums">{submitted}</div>Submitted
            </div>
            <div className="rounded-lg bg-amber-50 px-3 py-1.5 text-amber-700">
              <div className="text-base font-semibold tabular-nums">{working}</div>Working
            </div>
            <div className="rounded-lg bg-slate-100 px-3 py-1.5 text-slate-600">
              <div className="text-base font-semibold tabular-nums">{notStarted}</div>Not started
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 font-mono text-xs">
            <CheckCircle2 className="size-3.5 shrink-0 text-indigo-500" />
            <span className="truncate">{url}</span>
          </div>
          <div className="flex gap-2">
            <Button size="sm" nativeButton={false} render={<Link href={`/lecturer/assessments/${assessmentId}/students`} />}>
              <Users className="size-3.5" /> Students in editor
            </Button>
            <Button variant="outline" size="sm" onClick={copy}>
              <Copy className="size-3.5" /> Copy
            </Button>
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<a href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer" />}
            >
              <MessageCircle className="size-3.5" /> WhatsApp
            </Button>
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<a href={`/code/${coding.token}`} target="_blank" rel="noreferrer" />}
            >
              <ExternalLink className="size-3.5" /> Open
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
