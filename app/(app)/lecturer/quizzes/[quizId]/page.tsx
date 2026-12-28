import { notFound, redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { fromStorage, marksPerQuestion, type QuestionType } from "@/lib/quiz";
import { getQuizForEditor, pickRunningSession } from "../queries";
import { QuizEditorClient } from "./quiz-editor-client";

export default async function QuizEditorPage({ params }: { params: Promise<{ quizId: string }> }) {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.permissions.has("results.enter")) redirect("/");
  const { quizId } = await params;
  const quiz = await getQuizForEditor(ctx.user.id, quizId);
  if (!quiz) notFound();

  const totalMarks = Number(quiz.totalMarks);
  const running = pickRunningSession(quiz.sessions);

  return (
    <QuizEditorClient
      quiz={{
        id: quiz.id,
        title: quiz.title,
        totalMarks,
        courseKey: `${quiz.courseId}|${quiz.semesterId}`,
        courseLabel: `${quiz.course.name} · ${quiz.semester.name} (${quiz.semester.academicYear.name})`,
      }}
      perQuestion={Math.round(marksPerQuestion(totalMarks, quiz.questions.length) * 100) / 100}
      questions={quiz.questions.map((q) => ({
        id: q.id,
        input: fromStorage({ ...q, type: q.type as QuestionType }),
      }))}
      running={running ? { sessionId: running.id, pin: running.pin } : null}
      sessions={quiz.sessions
        .filter((s) => s.id !== running?.id)
        .map((s) => ({
          id: s.id,
          createdAt: s.createdAt.toISOString(),
          players: s._count.players,
          finished: s.status === "FINISHED",
        }))}
    />
  );
}
