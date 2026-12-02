import { getSessionContext } from "@/lib/auth";
import { getRecoursePanelData, type RecoursePanelSearchParams } from "./queries";
import { RecourseClient } from "./recourse-client";

export type RecourseSearchParams = RecoursePanelSearchParams;

// Renders identically via /admin/recourse or /dean/recourse —
// getRecoursePanelData re-derives the real scope from the caller's role.
export async function RecoursePanel({
  searchParams,
}: {
  searchParams: RecourseSearchParams;
}) {
  const ctx = await getSessionContext();
  const data = await getRecoursePanelData(ctx!.user.id, searchParams);
  return <RecourseClient {...data} />;
}
