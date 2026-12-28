import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Bricolage_Grotesque } from "next/font/google";
import { prisma } from "@/lib/db";
import { GroupSignupClient } from "./group-signup-client";

const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display" });

export const metadata: Metadata = {
  title: "Choose your group — SIU",
  robots: { index: false, follow: false },
};

export default async function GroupSignupPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[\w-]{8,64}$/.test(token)) notFound();
  const link = await prisma.groupSignupLink.findUnique({
    where: { token },
    select: { isOpen: true, assignment: { select: { course: { select: { name: true } }, class: { select: { name: true } } } } },
  });
  if (!link) notFound();
  return (
    <div className={`${display.variable} min-h-dvh bg-[#f5f7fc] text-slate-900`}>
      <GroupSignupClient
        token={token}
        open={link.isOpen}
        courseName={link.assignment.course.name}
        classLabel={link.assignment.class.name}
      />
    </div>
  );
}
