"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, IdCard, Laptop, Loader2, Search, UserPlus } from "lucide-react";
import { toast } from "@/lib/toast";
import { getActionErrorMessage } from "@/lib/action-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { addStudentToCodingClass, allowNewComputer, checkStudentAccess, type AccessCheck } from "../coding-access-actions";

function explain(c: AccessCheck, className: string): string {
  switch (c.status) {
    case "CAN_OPEN":
      return c.requirePhone
        ? "This ID works. If they still can't get in, the last 4 phone digits they type don't match the phone number on file."
        : "This ID works — the student can open the assignment now.";
    case "NO_PHONE":
      return "They're in this class, but this assignment asks for the last 4 phone digits and no phone number is on file. Ask the admin to add it, or turn the phone check off in the assignment.";
    case "INACTIVE":
      return "This student is marked inactive. The admin must reactivate them first.";
    case "NOT_ENROLLED":
      return `This student isn't enrolled in this course in ${className}.`;
    case "DROPPED":
      return `This student was dropped from this course in ${className}.`;
    case "OTHER_CLASS":
      return `They take this course in ${c.otherClass}. They need that class's link, or the admin must transfer them to ${className}.`;
    case "NOT_FOUND":
      return c.similar.length > 0
        ? "Nobody in this class has this ID. Did they mean one of these?"
        : "Nobody in this class has this ID. Check it with the student, or ask the admin whether they're registered in this class.";
  }
}

// "Student can't get in?" — type the ID the student used, see why it fails,
// and (with enrollments.manage) add them to the class right here.
export function StudentAccessCard({ assessmentId, className }: { assessmentId: string; className: string }) {
  const router = useRouter();
  const [studentNo, setStudentNo] = useState("");
  const [result, setResult] = useState<AccessCheck | null>(null);
  const [busy, setBusy] = useState<"check" | "add" | "allow" | null>(null);

  async function check(id: string) {
    if (!id.trim()) return;
    setStudentNo(id);
    setBusy("check");
    try {
      setResult(await checkStudentAccess(assessmentId, id));
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Couldn't check this ID."));
    } finally {
      setBusy(null);
    }
  }

  async function add(c: AccessCheck) {
    const note = c.studentClass ? `\n\nTheir own class: ${c.studentClass}` : "";
    if (!window.confirm(`Add ${c.studentName} (${c.studentNo}) to this course in ${className}?${note}`)) return;
    setBusy("add");
    try {
      const r = await addStudentToCodingClass(assessmentId, c.studentNo);
      if (r.ok) toast.success(`${r.studentName} is in the class — they can open the assignment now.`);
      else
        toast.error(
          r.reason === "SEMESTER_CLOSED"
            ? "This semester is closed, so nobody can be added."
            : "This student's enrollment changed. Check the ID again."
        );
      setResult(await checkStudentAccess(assessmentId, c.studentNo));
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Couldn't add this student."));
    } finally {
      setBusy(null);
    }
  }

  async function allow(c: AccessCheck) {
    if (
      !window.confirm(
        `Let ${c.studentName} (${c.studentNo}) start this assignment on a new computer?\n\nThe next computer that opens it becomes theirs for this assignment.`
      )
    )
      return;
    setBusy("allow");
    try {
      const r = await allowNewComputer(assessmentId, c.studentNo);
      if (r.ok) toast.success(`${r.studentName} can now start on any computer — the first one they open it on becomes theirs.`);
      else
        toast.error(
          r.reason === "DEADLINE"
            ? "The deadline has passed."
            : r.reason === "ALREADY_STARTED"
              ? "They already started — use Reset on their row below to move them to another computer."
              : "This student can't open the assignment. Check the ID again."
        );
      setResult(await checkStudentAccess(assessmentId, c.studentNo));
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Couldn't allow a new computer."));
    } finally {
      setBusy(null);
    }
  }

  const good = result?.status === "CAN_OPEN";
  const needsAdmin = result && !result.canFix && (result.status === "NOT_ENROLLED" || result.status === "DROPPED");

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-xs">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <IdCard className="size-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold">Student can&apos;t get in?</h2>
            <p className="text-xs text-muted-foreground">Type the ID they used to see why, and fix it.</p>
          </div>
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void check(studentNo);
          }}
        >
          <Input
            value={studentNo}
            onChange={(e) => {
              setStudentNo(e.target.value);
              setResult(null);
            }}
            maxLength={40}
            placeholder="Student ID"
            aria-label="Student ID"
            className="w-full font-mono sm:w-48"
          />
          <Button type="submit" disabled={busy !== null || !studentNo.trim()}>
            {busy === "check" ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} Check
          </Button>
        </form>
      </div>

      {result && (
        <div
          role="status"
          className={cn(
            "flex flex-col gap-3 rounded-xl border p-4 text-sm sm:flex-row sm:items-center",
            good ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"
          )}
        >
          {good ? <CheckCircle2 className="size-5 shrink-0" /> : <AlertTriangle className="size-5 shrink-0" />}
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              {result.studentName ?? "ID not found"} <span className="font-mono font-normal">· {result.studentNo}</span>
            </p>
            <p className="mt-0.5">{explain(result, className)}</p>
            {needsAdmin && <p className="mt-0.5">Ask the admin to add them under Students → Enrollments.</p>}
            {good && result.usualDevice && (
              <p className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-white/70 px-2.5 py-1.5 text-xs text-emerald-950">
                <Laptop className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  They must start on the computer from their last coding assignment ({result.usualDevice.assessmentTitle}):{" "}
                  <strong>{result.usualDevice.label}</strong>, last used{" "}
                  {new Date(result.usualDevice.lastSeenAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}.
                  Another computer is refused until you allow it.
                </span>
              </p>
            )}
            {result.similar.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {result.similar.map((s) => (
                  <Button key={s.studentNo} size="sm" variant="outline" disabled={busy !== null} onClick={() => void check(s.studentNo)}>
                    <span className="font-mono">{s.studentNo}</span> {s.studentName}
                  </Button>
                ))}
              </div>
            )}
          </div>
          {good && result.usualDevice && (
            <Button variant="outline" onClick={() => void allow(result)} disabled={busy !== null} className="shrink-0 bg-white">
              {busy === "allow" ? <Loader2 className="size-4 animate-spin" /> : <Laptop className="size-4" />} Allow a new computer
            </Button>
          )}
          {result.canFix && (
            <Button onClick={() => void add(result)} disabled={busy !== null} className="shrink-0">
              {busy === "add" ? <Loader2 className="size-4 animate-spin" /> : <UserPlus className="size-4" />} Add to this class
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
