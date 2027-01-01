"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CirclePlay, Clock3, ListChecks, Plus, Radio, Trash2, Trophy, Zap } from "lucide-react";
import { toast } from "@/lib/toast";
import { getActionErrorMessage } from "@/lib/action-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createQuiz, deleteQuiz, startQuizSession } from "./actions";
import type { QuizCourseOption, QuizListItem } from "./queries";

const ALL = "all";

export function QuizzesClient({
  courses,
  quizzes,
  initialCourse,
}: {
  courses: QuizCourseOption[];
  quizzes: QuizListItem[];
  initialCourse: string | null;
}) {
  const router = useRouter();
  const valid = initialCourse && courses.some((c) => c.key === initialCourse) ? initialCourse : null;
  const [filter, setFilter] = useState<string>(valid ?? ALL);
  const [open, setOpen] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  async function remove(quizId: string, title: string, running: boolean) {
    const msg = running
      ? `Delete "${title}"? The game that is open now will end, and students can't join it any more.`
      : `Delete "${title}"? Its questions and past games will no longer be listed. Marks already added to students' results stay.`;
    if (!window.confirm(msg)) return;
    setDeleting(quizId);
    try {
      await deleteQuiz(quizId);
      toast.success("Quiz deleted.");
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not delete the quiz."));
    } finally {
      setDeleting(null);
    }
  }

  const courseByKey = useMemo(() => new Map(courses.map((c) => [c.key, c])), [courses]);
  const shown = quizzes.filter((q) => filter === ALL || q.courseKey === filter);

  async function start(quizId: string) {
    setStarting(quizId);
    try {
      const { sessionId } = await startQuizSession(quizId);
      router.push(`/lecturer/quizzes/${quizId}/play/${sessionId}`);
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not start the quiz."));
      setStarting(null);
    }
  }

  if (courses.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
        You don&apos;t teach any course yet, so there is nothing to make a quiz for.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Select
          value={filter}
          onValueChange={(v) => v && setFilter(v)}
          items={[{ value: ALL, label: "All courses" }, ...courses.map((c) => ({ value: c.key, label: c.label }))]}
        >
          <SelectTrigger className="min-w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All courses</SelectItem>
            {courses.map((c) => (
              <SelectItem key={c.key} value={c.key}>
                {c.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-sm text-muted-foreground">
          {shown.length} quiz{shown.length === 1 ? "" : "zes"}
        </span>
        <Button className="ml-auto" onClick={() => setOpen(true)}>
          <Plus className="size-4" /> New quiz
        </Button>
      </div>

      {shown.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Zap className="size-6" />
          </div>
          <div className="font-semibold">No quizzes yet</div>
          <p className="max-w-sm text-sm text-muted-foreground">
            Make a quiz, add questions, then start it in class. Students join on their phones with a 6-digit PIN.
          </p>
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" /> Make your first quiz
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {shown.map((q) => {
            const course = courseByKey.get(q.courseKey);
            return (
              <article key={q.id} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs">
                <div className="flex items-start gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Zap className="size-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-semibold" title={q.title}>
                      {q.title}
                    </h3>
                    <p className="truncate text-xs text-muted-foreground">{course?.label ?? "Course"}</p>
                  </div>
                  {q.running && (
                    <span className="flex items-center gap-1 rounded-md bg-green-100 px-2 py-0.5 text-[11px] font-semibold text-green-800">
                      <Radio className="size-3" /> Live · {q.running.pin}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <span className="flex items-center gap-1 rounded-md bg-muted px-2 py-1">
                    <ListChecks className="size-3.5" /> {q.questionCount} question{q.questionCount === 1 ? "" : "s"}
                  </span>
                  <span className="flex items-center gap-1 rounded-md bg-muted px-2 py-1">
                    <Trophy className="size-3.5" /> {q.totalMarks} marks
                  </span>
                  <span className="flex items-center gap-1 rounded-md bg-muted px-2 py-1">
                    <Clock3 className="size-3.5" />
                    {q.lastPlayedAt ? `Played ${q.plays}×` : "Not played yet"}
                  </span>
                </div>
                <div className="mt-auto flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    nativeButton={false}
                    render={<Link href={`/lecturer/quizzes/${q.id}`} />}
                  >
                    Questions
                  </Button>
                  {q.running ? (
                    <Button
                      size="sm"
                      className="flex-1"
                      nativeButton={false}
                      render={<Link href={`/lecturer/quizzes/${q.id}/play/${q.running.sessionId}`} />}
                    >
                      <Radio className="size-4" /> Back to game
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      className="flex-1"
                      disabled={q.questionCount === 0 || starting === q.id}
                      onClick={() => start(q.id)}
                    >
                      <CirclePlay className="size-4" /> {starting === q.id ? "Starting…" : "Start · get PIN"}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Delete ${q.title}`}
                    title="Delete quiz"
                    className="text-red-600 hover:bg-red-50 hover:text-red-700"
                    disabled={deleting === q.id}
                    onClick={() => remove(q.id, q.title, !!q.running)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <NewQuizDialog
        open={open}
        onOpenChange={setOpen}
        courses={courses}
        defaultCourse={filter !== ALL ? filter : courses[0]?.key}
        onCreated={(id) => router.push(`/lecturer/quizzes/${id}`)}
      />
    </div>
  );
}

function NewQuizDialog({
  open,
  onOpenChange,
  courses,
  defaultCourse,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  courses: QuizCourseOption[];
  defaultCourse?: string;
  onCreated: (id: string) => void;
}) {
  const [course, setCourse] = useState(defaultCourse ?? "");
  const [title, setTitle] = useState("");
  const [marks, setMarks] = useState("10");
  const [saving, setSaving] = useState(false);
  const selected = courses.find((c) => c.key === course);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      const { id } = await createQuiz({
        courseId: selected.courseId,
        semesterId: selected.semesterId,
        title,
        totalMarks: Number(marks),
      });
      toast.success("Quiz created — now add your questions.");
      onCreated(id);
    } catch (err) {
      toast.error(getActionErrorMessage(err, "Could not create the quiz."));
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) setCourse(defaultCourse ?? courses[0]?.key ?? "");
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>New quiz</DialogTitle>
            <DialogDescription>
              Every class you teach this course to can join. The total marks are split equally over the questions.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label>Course</Label>
            <Select
              value={course}
              onValueChange={(v) => v && setCourse(v)}
              items={courses.map((c) => ({ value: c.key, label: c.label }))}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Pick a course" />
              </SelectTrigger>
              <SelectContent>
                {courses.map((c) => (
                  <SelectItem key={c.key} value={c.key}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selected && (
              <span className="text-xs text-muted-foreground">
                {selected.classCount} class{selected.classCount === 1 ? "" : "es"} can join
              </span>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="quiz-title">Title</Label>
            <Input id="quiz-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Week 5 — Networking basics" maxLength={150} required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="quiz-marks">Total marks</Label>
            <Input
              id="quiz-marks"
              type="number"
              min={0.5}
              max={1000}
              step={0.5}
              value={marks}
              onChange={(e) => setMarks(e.target.value)}
              required
              className="w-32"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !selected || !title.trim()}>
              {saving ? "Creating…" : "Create quiz"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
