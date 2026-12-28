"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Download, GraduationCap, Minus, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { getActionErrorMessage } from "@/lib/action-error";
import { QUESTION_TYPE_LABEL, type QuestionType } from "@/lib/quiz";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { overrideQuizAnswer, saveQuizToResults } from "../../../actions";

export interface ResultsData {
  quizId: string;
  quizTitle: string;
  courseName: string;
  playedAt: string;
  finished: boolean;
  totalMarks: number;
  questions: { id: string; type: QuestionType; prompt: string }[];
  players: {
    id: string;
    rank: number;
    name: string;
    emoji: string;
    studentNo: string;
    classLabel: string;
    points: number;
    marks: number;
    answers: Record<string, { id: string; fraction: number; overridden: boolean; text: string }>;
  }[];
  sessionId: string;
  canSave: boolean;
  canPublish: boolean;
  linked: { id: string; classLabel: string; status: string; examPhase: string; results: number }[];
}

function SaveToResultsCard({ data }: { data: ResultsData }) {
  const router = useRouter();
  const [phase, setPhase] = useState<"MIDTERM" | "FINAL">(
    (data.linked[0]?.examPhase as "MIDTERM" | "FINAL" | undefined) ?? "MIDTERM"
  );
  const [publish, setPublish] = useState(data.canPublish);
  const [busy, setBusy] = useState(false);
  const saved = data.linked.length > 0;
  const allPublished = saved && data.linked.every((a) => a.status !== "DRAFT");

  async function save() {
    setBusy(true);
    try {
      const out = await saveQuizToResults({ sessionId: data.sessionId, examPhase: phase, publish: publish && data.canPublish });
      const n = out.classes.length;
      const published = out.classes.filter((c) => c.published).length;
      if (n === 0 && out.skippedPublished > 0) {
        toast.info("These marks are already published. Change a mark with Correct on the assessment page.");
      } else {
        toast.success(
          published > 0
            ? `Published to students' results (${n} ${n === 1 ? "class" : "classes"}).`
            : `Saved as a draft in ${n} ${n === 1 ? "class" : "classes"}. Publish it when you're ready.`
        );
      }
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not add the marks to results."));
    } finally {
      setBusy(false);
    }
  }

  if (!data.canSave) return null;

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-xs">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <GraduationCap className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 className="font-semibold">Students&apos; results</h2>
          <p className="text-sm text-muted-foreground">
            Adds this game to each class as a Quiz assessment out of {data.totalMarks}. Students who played get their
            marks; students who didn&apos;t play are marked absent.
          </p>
        </div>
      </div>

      {saved && (
        <ul className="flex flex-col gap-1.5">
          {data.linked.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 text-sm">
              <span className="font-medium">{a.classLabel}</span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs font-medium",
                  a.status === "DRAFT" ? "bg-amber-100 text-amber-800" : "bg-green-100 text-green-800"
                )}
              >
                {a.status === "DRAFT" ? "Draft — students can't see it" : a.status === "PUBLISHED" ? "Published" : "Closed"}
              </span>
              <span className="text-xs text-muted-foreground">
                {a.results} {a.results === 1 ? "student" : "students"} · {a.examPhase === "FINAL" ? "Final" : "Midterm"}
              </span>
              <Link href={`/lecturer/assessments/${a.id}`} className="ml-auto text-xs font-medium text-primary hover:underline">
                Open assessment
              </Link>
            </li>
          ))}
        </ul>
      )}

      {!data.finished ? (
        <p className="text-sm text-muted-foreground">End the game first, then add its marks here.</p>
      ) : allPublished ? (
        <p className="text-sm text-muted-foreground">
          Published. To change a student&apos;s mark now, open the assessment and use Correct.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-lg border border-border p-0.5 text-sm" role="radiogroup" aria-label="Part">
            {(["MIDTERM", "FINAL"] as const).map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={phase === p}
                onClick={() => setPhase(p)}
                className={cn(
                  "rounded-md px-3 py-1.5 font-medium",
                  phase === p ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {p === "MIDTERM" ? "Midterm" : "Final"}
              </button>
            ))}
          </div>
          {data.canPublish && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                checked={publish}
                onChange={(e) => setPublish(e.target.checked)}
              />
              Publish now so students see it
            </label>
          )}
          <Button onClick={save} disabled={busy} className="ml-auto">
            {busy ? "Saving…" : saved ? "Save again" : "Add to students' results"}
          </Button>
        </div>
      )}
      {saved && !allPublished && data.finished && (
        <p className="text-xs text-muted-foreground">
          Changed an answer below? Press Save again to update the draft marks.
        </p>
      )}
    </section>
  );
}

function csvCell(v: string | number) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ResultsClient({ data }: { data: ResultsData }) {
  const router = useRouter();
  const [saving, setSaving] = useState<string | null>(null);
  const typed = data.questions.filter((q) => q.type === "SHORT_ANSWER" || q.type === "FILL_BLANK");

  async function setCorrect(answerId: string, correct: boolean) {
    setSaving(answerId);
    try {
      await overrideQuizAnswer({ answerId, correct });
      toast.success(correct ? "Marked right." : "Marked wrong.");
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not change the answer."));
    } finally {
      setSaving(null);
    }
  }

  function download() {
    const head = ["Rank", "Student ID", "Name", "Class", `Marks (of ${data.totalMarks})`, "Points", ...data.questions.map((_, i) => `Q${i + 1}`)];
    const rows = data.players.map((p) => [
      p.rank,
      p.studentNo,
      p.name,
      p.classLabel,
      p.marks,
      p.points,
      ...data.questions.map((q) => {
        const a = p.answers[q.id];
        return a ? (a.fraction >= 1 ? "right" : a.fraction > 0 ? `${Math.round(a.fraction * 100)}%` : "wrong") : "no answer";
      }),
    ]);
    const csv = [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${data.quizTitle.replace(/[^\w-]+/g, "_")}_results.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const avg = data.players.length ? data.players.reduce((s, p) => s + p.marks, 0) / data.players.length : 0;

  return (
    <div className="flex flex-col gap-6">
      <Link href={`/lecturer/quizzes/${data.quizId}`} className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to the quiz
      </Link>

      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-xs md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold">{data.quizTitle} — results</h1>
          <p className="text-sm text-muted-foreground">
            {data.courseName} · {new Date(data.playedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
            {!data.finished && " · still running"}
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-md bg-muted px-2 py-1"><b>{data.players.length}</b> students</span>
            <span className="rounded-md bg-muted px-2 py-1"><b>{data.questions.length}</b> questions</span>
            <span className="rounded-md bg-muted px-2 py-1">Average <b>{Math.round(avg * 100) / 100}</b> / {data.totalMarks}</span>
          </div>
        </div>
        <Button variant="outline" onClick={download} disabled={data.players.length === 0}>
          <Download className="size-4" /> Download (Excel/CSV)
        </Button>
      </section>

      <SaveToResultsCard data={data} />

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2.5 text-left font-semibold">#</th>
              <th className="px-3 py-2.5 text-left font-semibold">Student</th>
              <th className="px-3 py-2.5 text-left font-semibold">Class</th>
              <th className="px-3 py-2.5 text-right font-semibold">Marks</th>
              <th className="px-3 py-2.5 text-right font-semibold">Points</th>
              {data.questions.map((q, i) => (
                <th key={q.id} className="px-2 py-2.5 text-center font-semibold" title={q.prompt}>
                  Q{i + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.players.length === 0 && (
              <tr>
                <td colSpan={5 + data.questions.length} className="px-3 py-10 text-center text-muted-foreground">
                  No students joined this game.
                </td>
              </tr>
            )}
            {data.players.map((p) => (
              <tr key={p.id} className="border-t border-border">
                <td className="px-3 py-2 font-semibold tabular-nums">{p.rank}</td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xl">{p.emoji}</span>
                    <div>
                      <div className="font-medium">{p.name}</div>
                      <div className="text-xs text-muted-foreground">{p.studentNo}</div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2 text-muted-foreground">{p.classLabel}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">
                  {p.marks} <span className="font-normal text-muted-foreground">/ {data.totalMarks}</span>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{p.points.toLocaleString()}</td>
                {data.questions.map((q) => {
                  const a = p.answers[q.id];
                  return (
                    <td key={q.id} className="px-2 py-2 text-center" title={a?.text || "No answer"}>
                      {!a ? (
                        <Minus className="mx-auto size-4 text-muted-foreground/50" />
                      ) : a.fraction >= 1 ? (
                        <Check className="mx-auto size-4 text-green-600" />
                      ) : a.fraction > 0 ? (
                        <span className="text-xs font-semibold text-amber-600">{Math.round(a.fraction * 100)}%</span>
                      ) : (
                        <X className="mx-auto size-4 text-red-500" />
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {typed.length > 0 && data.players.length > 0 && (
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="font-semibold">Check typed answers</h2>
            <p className="text-sm text-muted-foreground">
              The system marked these by comparing with your accepted answers. Change any that were marked wrongly.
            </p>
          </div>
          {typed.map((q) => {
            const index = data.questions.findIndex((x) => x.id === q.id);
            const answers = data.players.filter((p) => p.answers[q.id]);
            return (
              <div key={q.id} className="overflow-hidden rounded-xl border border-border bg-card">
                <div className="border-b border-border bg-muted/40 px-4 py-2.5 text-sm">
                  <span className="font-semibold">Q{index + 1}.</span> {q.prompt}{" "}
                  <span className="text-xs text-muted-foreground">· {QUESTION_TYPE_LABEL[q.type]}</span>
                </div>
                {answers.length === 0 ? (
                  <div className="px-4 py-3 text-sm text-muted-foreground">No one answered.</div>
                ) : (
                  answers.map((p) => {
                    const a = p.answers[q.id];
                    const right = a.fraction >= 1;
                    return (
                      <div key={p.id} className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-2 text-sm last:border-b-0">
                        <span className="w-48 truncate font-medium">{p.name}</span>
                        <span className={cn("flex-1 font-mono", right ? "text-green-700" : "text-red-600")}>{a.text || "(empty)"}</span>
                        {a.overridden && <span className="text-xs text-muted-foreground">changed by you</span>}
                        <span
                          className={cn(
                            "flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold",
                            right ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"
                          )}
                        >
                          {right ? <Check className="size-3.5" /> : <X className="size-3.5" />}
                          {right ? "Right" : "Wrong"}
                        </span>
                        <Button size="sm" variant="outline" disabled={saving === a.id} onClick={() => setCorrect(a.id, !right)}>
                          {right ? "Mark wrong" : "Mark right"}
                        </Button>
                      </div>
                    );
                  })
                )}
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
