import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCodingTaskInfo } from "@/lib/coding-server";
import { CodingWorkspaceClient } from "./coding-workspace-client";

export const metadata: Metadata = {
  title: "Coding assignment — SIU",
  robots: { index: false, follow: false },
};

export default async function PublicCodingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const info = await getCodingTaskInfo(token);
  if (!info) notFound();
  return <CodingWorkspaceClient token={token} info={info} />;
}
