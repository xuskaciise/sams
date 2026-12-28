import { Bricolage_Grotesque } from "next/font/google";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display" });

export default function QuizzesLayout({ children }: { children: React.ReactNode }) {
  return <div className={display.variable}>{children}</div>;
}
