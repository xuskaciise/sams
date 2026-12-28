import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { PageHeader } from "@/components/layout/page-header";
import { getQuizzesPageData } from "./queries";
import { QuizzesClient } from "./quizzes-client";

export default async function QuizzesPage({ searchParams }: { searchParams: Promise<{ course?: string }> }) {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.permissions.has("results.enter")) redirect("/");
  const { course } = await searchParams;
  const data = await getQuizzesPageData(ctx.user.id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Live quizzes"
        description="Make a quiz for a course, start it in class, and your students join with a PIN on their phones."
      />
      <QuizzesClient courses={data.courses} quizzes={data.quizzes} initialCourse={course ?? null} />
    </div>
  );
}
