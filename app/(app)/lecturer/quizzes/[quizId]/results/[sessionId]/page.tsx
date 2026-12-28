import { notFound, redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatClassLabel } from "@/lib/class-label";
import { rankPlayers, responseText, type QuestionType, type StoredQuestion } from "@/lib/quiz";
import { getSessionResults } from "../../../queries";
import { ResultsClient, type ResultsData } from "./results-client";

export default async function QuizResultsPage({ params }: { params: Promise<{ quizId: string; sessionId: string }> }) {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.permissions.has("results.enter")) redirect("/");
  const { quizId, sessionId } = await params;
  const session = await getSessionResults(ctx.user.id, quizId, sessionId);
  if (!session) notFound();

  const questions: StoredQuestion[] = session.quiz.questions.map((q) => ({ ...q, type: q.type as QuestionType }));
  const qById = new Map(questions.map((q) => [q.id, q]));
  const players = rankPlayers(
    session.players.map((p) => ({
      id: p.id,
      name: p.name,
      emoji: p.emoji,
      studentNo: p.studentNo,
      classLabel: p.classLabel,
      points: p.answers.reduce((s, a) => s + a.points, 0),
      marks: Math.round(p.answers.reduce((s, a) => s + Number(a.marks), 0) * 100) / 100,
      answers: Object.fromEntries(
        p.answers.map((a) => [
          a.questionId,
          {
            id: a.id,
            fraction: a.fraction,
            overridden: a.overridden,
            text: qById.has(a.questionId) ? responseText(qById.get(a.questionId)!, a.response) : "",
          },
        ])
      ),
    }))
  );

  const linked = await prisma.assessment.findMany({
    where: { quizSessionId: session.id, deletedAt: null },
    include: { assignment: { include: { class: true } }, _count: { select: { results: true } } },
    orderBy: { createdAt: "asc" },
  });

  const data: ResultsData = {
    quizId,
    quizTitle: session.quiz.title,
    courseName: session.quiz.course.name,
    playedAt: session.createdAt.toISOString(),
    finished: session.status === "FINISHED",
    totalMarks: Number(session.quiz.totalMarks),
    questions: questions.map((q) => ({ id: q.id, type: q.type, prompt: q.prompt })),
    players,
    sessionId: session.id,
    canSave: ctx.permissions.has("assessment.create"),
    canPublish: ctx.permissions.has("assessment.publish"),
    linked: linked.map((a) => ({
      id: a.id,
      classLabel: formatClassLabel(a.assignment.class),
      status: a.status,
      examPhase: a.examPhase,
      results: a._count.results,
    })),
  };
  return <ResultsClient data={data} />;
}
