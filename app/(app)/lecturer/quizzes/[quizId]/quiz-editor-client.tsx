"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BarChart3,
  Check,
  CheckCircle2,
  CirclePlay,
  Clock3,
  GitCompareArrows,
  ListChecks,
  Pencil,
  PenLine,
  Plus,
  Radio,
  Settings2,
  ToggleLeft,
  Trash2,
  TextCursorInput,
  X,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { getActionErrorMessage } from "@/lib/action-error";
import {
  BLANK,
  DEFAULT_TIME_LIMIT,
  MAX_CHOICES,
  MAX_PAIRS,
  QUESTION_TYPES,
  QUESTION_TYPE_LABEL,
  TIME_LIMITS,
  formatTimeLimit,
  questionInputSchema,
  type QuestionInput,
  type QuestionType,
} from "@/lib/quiz";
import { cn } from "@/lib/utils";
import { ChoiceShape, toneFor } from "@/components/quiz/quiz-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  deleteQuiz,
  deleteQuizQuestion,
  moveQuizQuestion,
  saveQuizQuestion,
  startQuizSession,
  updateQuiz,
} from "../actions";

const TYPE_ICON: Record<QuestionType, React.ElementType> = {
  MULTIPLE_CHOICE: ListChecks,
  TRUE_FALSE: ToggleLeft,
  SHORT_ANSWER: PenLine,
  FILL_BLANK: TextCursorInput,
  MATCHING: GitCompareArrows,
};

const TYPE_HINT: Record<QuestionType, string> = {
  MULTIPLE_CHOICE: "Students pick one of 2–6 choices.",
  TRUE_FALSE: "Students answer True or False.",
  SHORT_ANSWER: "Students type a short answer. Add every wording you accept.",
  FILL_BLANK: `Students type the missing word. Put ${BLANK} where the blank goes.`,
  MATCHING: "Students match each item on the left with one on the right.",
};

function blankQuestion(type: QuestionType, keep?: { prompt: string; timeLimitSec: number }): QuestionInput {
  const common = { prompt: keep?.prompt ?? "", timeLimitSec: keep?.timeLimitSec ?? DEFAULT_TIME_LIMIT };
  switch (type) {
    case "MULTIPLE_CHOICE":
      return { type, ...common, choices: ["", "", "", ""], correct: 0 };
    case "TRUE_FALSE":
      return { type, ...common, correct: true };
    case "SHORT_ANSWER":
      return { type, ...common, accepted: [""] };
    case "FILL_BLANK":
      return { type, ...common, accepted: [""] };
    case "MATCHING":
      return {
        type,
        ...common,
        pairs: [
          { left: "", right: "" },
          { left: "", right: "" },
          { left: "", right: "" },
        ],
      };
  }
}

interface Props {
  quiz: { id: string; title: string; totalMarks: number; courseKey: string; courseLabel: string };
  perQuestion: number;
  questions: { id: string; input: QuestionInput }[];
  running: { sessionId: string; pin: string } | null;
  sessions: { id: string; createdAt: string; players: number; finished: boolean }[];
}

export function QuizEditorClient({ quiz, perQuestion, questions, running, sessions }: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState<{ id: string | null; input: QuestionInput } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const locked = !!running;

  async function start() {
    setBusy(true);
    try {
      const { sessionId } = await startQuizSession(quiz.id);
      router.push(`/lecturer/quizzes/${quiz.id}/play/${sessionId}`);
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not start the quiz."));
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this question?")) return;
    try {
      await deleteQuizQuestion({ quizId: quiz.id, questionId: id });
      toast.deleted("Question deleted.");
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not delete the question."));
    }
  }

  async function move(id: string, direction: "up" | "down") {
    try {
      await moveQuizQuestion({ quizId: quiz.id, questionId: id, direction });
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not move the question."));
    }
  }

  async function removeQuiz() {
    if (!window.confirm(`Delete the quiz "${quiz.title}"? Past results are kept but no one can play it again.`)) return;
    try {
      await deleteQuiz(quiz.id);
      toast.deleted("Quiz deleted.");
      router.push("/lecturer/quizzes");
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not delete the quiz."));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={`/lecturer/quizzes?course=${encodeURIComponent(quiz.courseKey)}`}
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> All quizzes
      </Link>

      {/* Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-xs md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold">{quiz.title}</h1>
          <p className="text-sm text-muted-foreground">{quiz.courseLabel}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-md bg-muted px-2 py-1">
              <b>{questions.length}</b> question{questions.length === 1 ? "" : "s"}
            </span>
            <span className="rounded-md bg-muted px-2 py-1">
              <b>{quiz.totalMarks}</b> marks in total
            </span>
            {questions.length > 0 && (
              <span className="rounded-md bg-primary/10 px-2 py-1 text-primary">
                <b>{perQuestion}</b> marks per question
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setSettingsOpen(true)} disabled={locked}>
            <Settings2 className="size-4" /> Settings
          </Button>
          <Button variant="outline" onClick={removeQuiz} className="text-red-600 hover:text-red-700">
            <Trash2 className="size-4" />
          </Button>
          {running ? (
            <Button nativeButton={false} render={<Link href={`/lecturer/quizzes/${quiz.id}/play/${running.sessionId}`} />}>
              <Radio className="size-4" /> Back to game · PIN {running.pin}
            </Button>
          ) : (
            <Button onClick={start} disabled={busy || questions.length === 0}>
              <CirclePlay className="size-4" /> {busy ? "Starting…" : "Start quiz"}
            </Button>
          )}
        </div>
      </section>

      {locked && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          This quiz is being played right now, so questions can&apos;t be changed. End the game to edit them.
        </div>
      )}

      {/* Questions */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Questions</h2>
          <AddQuestionMenu disabled={locked} onPick={(t) => setEditing({ id: null, input: blankQuestion(t) })} />
        </div>

        {questions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center text-sm text-muted-foreground">
            No questions yet. Add your first one — pick the kind of question above.
          </div>
        ) : (
          <ol className="flex flex-col gap-2.5">
            {questions.map((q, i) => {
              const Icon = TYPE_ICON[q.input.type];
              return (
                <li key={q.id} className="flex gap-3 rounded-xl border border-border bg-card p-3.5 shadow-xs">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted font-semibold tabular-nums">
                    {i + 1}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 font-medium text-primary">
                        <Icon className="size-3.5" /> {QUESTION_TYPE_LABEL[q.input.type]}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock3 className="size-3.5" /> {formatTimeLimit(q.input.timeLimitSec)}
                      </span>
                      <span>{perQuestion} marks</span>
                    </div>
                    <p className="text-sm font-medium break-words">{q.input.prompt}</p>
                    <AnswerPreview q={q.input} />
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-start">
                    <Button size="icon-sm" variant="ghost" disabled={locked || i === 0} onClick={() => move(q.id, "up")} aria-label="Move up">
                      <ArrowUp className="size-4" />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      disabled={locked || i === questions.length - 1}
                      onClick={() => move(q.id, "down")}
                      aria-label="Move down"
                    >
                      <ArrowDown className="size-4" />
                    </Button>
                    <Button size="icon-sm" variant="ghost" disabled={locked} onClick={() => setEditing({ id: q.id, input: q.input })} aria-label="Edit">
                      <Pencil className="size-4" />
                    </Button>
                    <Button size="icon-sm" variant="ghost" disabled={locked} onClick={() => remove(q.id)} aria-label="Delete" className="text-red-600">
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Past games */}
      {sessions.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-semibold">Past games</h2>
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            {sessions.map((s) => (
              <Link
                key={s.id}
                href={`/lecturer/quizzes/${quiz.id}/results/${s.id}`}
                className="flex items-center gap-3 border-b border-border px-4 py-3 text-sm last:border-b-0 hover:bg-muted/50"
              >
                <BarChart3 className="size-4 text-muted-foreground" />
                <span className="flex-1">
                  {new Date(s.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                </span>
                <span className="text-muted-foreground">
                  {s.players} student{s.players === 1 ? "" : "s"}
                </span>
                <span className="font-medium text-primary">Results</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {editing && (
        <QuestionDialog
          key={editing.id ?? "new"}
          quizId={quiz.id}
          questionId={editing.id}
          initial={editing.input}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}

      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} quiz={quiz} />
    </div>
  );
}

function AddQuestionMenu({ disabled, onPick }: { disabled: boolean; onPick: (t: QuestionType) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Button onClick={() => setOpen((o) => !o)} disabled={disabled} aria-expanded={open}>
        <Plus className="size-4" /> Add question
      </Button>
      {open && (
        <>
          <button type="button" aria-label="Close" className="fixed inset-0 z-10 cursor-default" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-20 mt-2 w-72 overflow-hidden rounded-xl border border-border bg-popover p-1.5 shadow-lg">
            {QUESTION_TYPES.map((t) => {
              const Icon = TYPE_ICON[t];
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onPick(t);
                  }}
                  className="flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-muted"
                >
                  <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    <span className="block text-sm font-medium">{QUESTION_TYPE_LABEL[t]}</span>
                    <span className="block text-xs text-muted-foreground">{TYPE_HINT[t]}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function AnswerPreview({ q }: { q: QuestionInput }) {
  const cls = "mt-1.5 text-xs text-muted-foreground";
  switch (q.type) {
    case "MULTIPLE_CHOICE":
      return (
        <ul className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
          {q.choices.map((c, i) => (
            <li
              key={i}
              className={cn(
                "flex items-center gap-1 rounded-md px-2 py-0.5 font-medium text-white",
                toneFor("MULTIPLE_CHOICE", i).bg,
                i !== q.correct && "opacity-60"
              )}
            >
              <ChoiceShape shape={toneFor("MULTIPLE_CHOICE", i).shape} className="size-3" />
              {c}
              {i === q.correct && <Check className="size-3" />}
            </li>
          ))}
        </ul>
      );
    case "TRUE_FALSE":
      return <p className={cls}>Answer: <b className="text-green-700">{q.correct ? "True" : "False"}</b></p>;
    case "SHORT_ANSWER":
    case "FILL_BLANK":
      return <p className={cls}>Accepted: <b className="text-green-700">{q.accepted.join(" / ")}</b></p>;
    case "MATCHING":
      return (
        <p className={cls}>
          {q.pairs.map((p, i) => (
            <span key={i} className="mr-3 inline-block">
              {p.left} → <b className="text-foreground">{p.right}</b>
            </span>
          ))}
        </p>
      );
  }
}

function QuestionDialog({
  quizId,
  questionId,
  initial,
  onClose,
  onSaved,
}: {
  quizId: string;
  questionId: string | null;
  initial: QuestionInput;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [q, setQ] = useState<QuestionInput>(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function patch(p: Partial<QuestionInput>) {
    setQ((prev) => ({ ...prev, ...p }) as QuestionInput);
    setError(null);
  }

  async function save() {
    const parsed = questionInputSchema.safeParse(q);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the question.");
      return;
    }
    setSaving(true);
    try {
      await saveQuizQuestion({ quizId, questionId, question: parsed.data });
      toast.success(questionId ? "Question saved." : "Question added.");
      onSaved();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not save the question."));
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{questionId ? "Edit question" : "New question"}</DialogTitle>
          <DialogDescription>{TYPE_HINT[q.type]}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-1.5">
          {QUESTION_TYPES.map((t) => {
            const Icon = TYPE_ICON[t];
            return (
              <button
                key={t}
                type="button"
                onClick={() => t !== q.type && setQ(blankQuestion(t, q))}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                  t === q.type ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted"
                )}
              >
                <Icon className="size-3.5" /> {QUESTION_TYPE_LABEL[t]}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="q-prompt">{q.type === "FILL_BLANK" ? "Sentence" : "Question"}</Label>
            {q.type === "FILL_BLANK" && !q.prompt.includes(BLANK) && (
              <button type="button" className="text-xs font-medium text-primary" onClick={() => patch({ prompt: `${q.prompt}${q.prompt && !q.prompt.endsWith(" ") ? " " : ""}${BLANK}` })}>
                Insert blank
              </button>
            )}
          </div>
          <Textarea
            id="q-prompt"
            value={q.prompt}
            onChange={(e) => patch({ prompt: e.target.value })}
            rows={3}
            maxLength={1000}
            placeholder={q.type === "FILL_BLANK" ? `The ${BLANK} layer of the OSI model routes packets.` : "Type the question"}
          />
        </div>

        {q.type === "MULTIPLE_CHOICE" && (
          <div className="flex flex-col gap-2">
            <Label>Choices — each gets its own colour; tick the correct one</Label>
            {q.choices.map((c, i) => (
              <div key={i} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => patch({ correct: i })}
                  aria-label={`Mark choice ${i + 1} correct`}
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                    q.correct === i ? "border-green-600 bg-green-600 text-white" : "border-border text-transparent hover:border-green-400"
                  )}
                >
                  <Check className="size-4" />
                </button>
                <span
                  title={toneFor("MULTIPLE_CHOICE", i).name}
                  className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg text-white", toneFor("MULTIPLE_CHOICE", i).bg)}
                >
                  <ChoiceShape shape={toneFor("MULTIPLE_CHOICE", i).shape} className="size-5" />
                </span>
                <Input
                  value={c}
                  maxLength={300}
                  placeholder={`Choice ${i + 1}`}
                  onChange={(e) => patch({ choices: q.choices.map((x, j) => (j === i ? e.target.value : x)) })}
                />
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  disabled={q.choices.length <= 2}
                  aria-label="Remove choice"
                  onClick={() =>
                    patch({
                      choices: q.choices.filter((_, j) => j !== i),
                      correct: q.correct === i ? 0 : q.correct > i ? q.correct - 1 : q.correct,
                    })
                  }
                >
                  <X className="size-4" />
                </Button>
              </div>
            ))}
            {q.choices.length < MAX_CHOICES && (
              <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => patch({ choices: [...q.choices, ""] })}>
                <Plus className="size-4" /> Add choice
              </Button>
            )}
          </div>
        )}

        {q.type === "TRUE_FALSE" && (
          <div className="flex flex-col gap-2">
            <Label>Correct answer</Label>
            <div className="grid grid-cols-2 gap-2">
              {[true, false].map((v) => (
                <button
                  key={String(v)}
                  type="button"
                  onClick={() => patch({ correct: v })}
                  className={cn(
                    "flex items-center justify-center gap-2 rounded-xl border-2 py-3 font-semibold transition-colors",
                    q.correct === v ? "border-green-600 bg-green-50 text-green-800" : "border-border hover:bg-muted"
                  )}
                >
                  {q.correct === v && <CheckCircle2 className="size-4" />}
                  {v ? "True" : "False"}
                </button>
              ))}
            </div>
          </div>
        )}

        {(q.type === "SHORT_ANSWER" || q.type === "FILL_BLANK") && (
          <div className="flex flex-col gap-2">
            <Label>Correct answer{q.accepted.length > 1 ? "s" : ""}</Label>
            {q.accepted.map((a, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  value={a}
                  maxLength={200}
                  placeholder={i === 0 ? "Correct answer" : "Another accepted wording"}
                  onChange={(e) => patch({ accepted: q.accepted.map((x, j) => (j === i ? e.target.value : x)) })}
                />
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  disabled={q.accepted.length <= 1}
                  aria-label="Remove"
                  onClick={() => patch({ accepted: q.accepted.filter((_, j) => j !== i) })}
                >
                  <X className="size-4" />
                </Button>
              </div>
            ))}
            {q.accepted.length < 10 && (
              <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => patch({ accepted: [...q.accepted, ""] })}>
                <Plus className="size-4" /> Accept another wording
              </Button>
            )}
            <p className="text-xs text-muted-foreground">
              Capital letters, extra spaces and a full stop at the end don&apos;t matter. You can still mark an answer right by hand after the game.
            </p>
          </div>
        )}

        {q.type === "MATCHING" && (
          <div className="flex flex-col gap-2">
            <Label>Pairs — students see the right side shuffled</Label>
            {q.pairs.map((p, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  value={p.left}
                  maxLength={200}
                  placeholder={`Item ${i + 1}`}
                  onChange={(e) => patch({ pairs: q.pairs.map((x, j) => (j === i ? { ...x, left: e.target.value } : x)) })}
                />
                <GitCompareArrows className="size-4 shrink-0 text-muted-foreground" />
                <Input
                  value={p.right}
                  maxLength={200}
                  placeholder="Its match"
                  onChange={(e) => patch({ pairs: q.pairs.map((x, j) => (j === i ? { ...x, right: e.target.value } : x)) })}
                />
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  disabled={q.pairs.length <= 2}
                  aria-label="Remove pair"
                  onClick={() => patch({ pairs: q.pairs.filter((_, j) => j !== i) })}
                >
                  <X className="size-4" />
                </Button>
              </div>
            ))}
            {q.pairs.length < MAX_PAIRS && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-fit"
                onClick={() => patch({ pairs: [...q.pairs, { left: "", right: "" }] })}
              >
                <Plus className="size-4" /> Add pair
              </Button>
            )}
            <p className="text-xs text-muted-foreground">Each correct pair earns its share of the question&apos;s marks.</p>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <Label>Time to answer</Label>
          <Select
            value={String(q.timeLimitSec)}
            onValueChange={(v) => v && patch({ timeLimitSec: Number(v) })}
            items={TIME_LIMITS.map((t) => ({ value: String(t), label: formatTimeLimit(t) }))}
          >
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIME_LIMITS.map((t) => (
                <SelectItem key={t} value={String(t)}>
                  {formatTimeLimit(t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" onClick={save} disabled={saving}>
            {saving ? "Saving…" : questionId ? "Save question" : "Add question"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SettingsDialog({
  open,
  onOpenChange,
  quiz,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  quiz: { id: string; title: string; totalMarks: number };
}) {
  const router = useRouter();
  const [title, setTitle] = useState(quiz.title);
  const [marks, setMarks] = useState(String(quiz.totalMarks));
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await updateQuiz({ quizId: quiz.id, title, totalMarks: Number(marks) });
      toast.success("Quiz saved.");
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      toast.error(getActionErrorMessage(err, "Could not save the quiz."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Quiz settings</DialogTitle>
            <DialogDescription>Changing the total marks only affects games played from now on.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="s-title">Title</Label>
            <Input id="s-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="s-marks">Total marks</Label>
            <Input id="s-marks" type="number" min={0.5} max={1000} step={0.5} value={marks} onChange={(e) => setMarks(e.target.value)} className="w-32" required />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
