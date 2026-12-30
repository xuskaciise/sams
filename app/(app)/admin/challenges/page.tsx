import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { getChallengeList, getCourseOptions } from "./queries";
import { ChallengesClient } from "./challenges-client";

export default async function ChallengesPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.permissions.has("challenge.manage")) redirect("/");
  const [challenges, courses] = await Promise.all([getChallengeList(), getCourseOptions()]);
  return <ChallengesClient challenges={challenges} courses={courses} />;
}
