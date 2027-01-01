import { QuizPlayerClient } from "./quiz-player-client";

// Public: students join a live quiz with the PIN their lecturer shows.
// The host screen's QR code links here with ?pin=123456 so the PIN is filled in.
export default async function QuizJoinPage({ searchParams }: { searchParams: Promise<{ pin?: string }> }) {
  const { pin } = await searchParams;
  const initialPin = /^\d{6}$/.test(pin ?? "") ? pin! : "";
  return <QuizPlayerClient initialPin={initialPin} />;
}
