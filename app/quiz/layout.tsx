import type { Metadata } from "next";
import { Bricolage_Grotesque } from "next/font/google";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display" });

export const metadata: Metadata = {
  title: "Join a quiz — SIU",
  robots: { index: false, follow: false },
};

export default function QuizLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${display.variable} min-h-dvh bg-[#f5f7fc] text-slate-900`}>{children}</div>;
}
