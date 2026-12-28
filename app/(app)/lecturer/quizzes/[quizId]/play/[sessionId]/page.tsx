import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { getSessionContext } from "@/lib/auth";
import { getHostState } from "../../../actions";
import { HostClient } from "./host-client";

export default async function QuizHostPage({ params }: { params: Promise<{ quizId: string; sessionId: string }> }) {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.permissions.has("results.enter")) redirect("/");
  const { quizId, sessionId } = await params;

  let state;
  try {
    state = await getHostState(sessionId);
  } catch {
    notFound();
  }
  if (state.quizId !== quizId) notFound();

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return <HostClient initial={state} joinUrl={`${proto}://${host}/quiz`} />;
}
