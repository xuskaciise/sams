import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { LiveScreen } from "./live-screen";

// Projector view for the hall: every team's live output, the time left,
// warnings and paste attempts. Same permission as the rest of the challenge.
export default async function ChallengeScreenPage({ params }: { params: Promise<{ challengeId: string }> }) {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.permissions.has("challenge.manage")) redirect("/");
  const { challengeId } = await params;
  return <LiveScreen challengeId={challengeId} />;
}
