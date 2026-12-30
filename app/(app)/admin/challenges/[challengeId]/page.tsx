import { notFound, redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { getChallengeDetail, getClassOptions, getCourseOptions } from "../queries";
import { ChallengeDetailClient } from "./challenge-detail-client";

export default async function ChallengeDetailPage({ params }: { params: Promise<{ challengeId: string }> }) {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.permissions.has("challenge.manage")) redirect("/");
  const { challengeId } = await params;
  const [challenge, courses] = await Promise.all([getChallengeDetail(challengeId), getCourseOptions()]);
  if (!challenge) notFound();
  const classes = await getClassOptions(challenge.courseId);
  return (
    <ChallengeDetailClient
      challenge={challenge}
      courses={courses}
      classes={classes}
    />
  );
}
