import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Bricolage_Grotesque } from "next/font/google";
import { getChallengePublicInfo, getPublicStandings } from "@/lib/challenge-server";
import { ChallengeClient } from "./challenge-client";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display" });

export const metadata: Metadata = {
  title: "Coding challenge — SIU",
  robots: { index: false, follow: false },
};

export default async function ChallengePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[\w-]{8,64}$/.test(token)) notFound();
  const info = await getChallengePublicInfo(token);
  if (!info) notFound();
  const standings = await getPublicStandings(token);
  return (
    <div className={`${display.variable} min-h-dvh bg-[#f5f7fc] text-slate-900`}>
      <ChallengeClient token={token} info={info} standings={standings} />
    </div>
  );
}
