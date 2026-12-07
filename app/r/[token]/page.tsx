import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getResultLinkInfo } from "@/lib/result-links";
import { ResultLookupClient } from "./result-lookup-client";

export const metadata: Metadata = {
  title: "Check your marks — SIU",
  robots: { index: false, follow: false },
};

export default async function PublicResultsPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const info = await getResultLinkInfo(token);
  if (!info) notFound();
  return <ResultLookupClient token={token} info={info} />;
}
