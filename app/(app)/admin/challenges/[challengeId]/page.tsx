import { notFound, redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { getChallengeDetail, getClassOptions, getCourseOptions } from "../queries";
import { ChallengeDetailClient } from "./challenge-detail-client";

export default async function ChallengeDetailPage({ params }: { params: Promise<{ challengeId: string }> }) {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.permissions.has("challenge.manage")) redirect("/");
  const { challengeId } = await params;
  const [challenge, courses, classes] = await Promise.all([
    getChallengeDetail(challengeId),
    getCourseOptions(),
    getClassOptions(),
  ]);
  if (!challenge) notFound();
  return (
    <ChallengeDetailClient
      challenge={challenge}
      courses={courses}
      classes={classes.map((c) => ({ id: c.id, name: c.name, students: c._count.students }))}
    />
  );
}
