import {
  RecoursePanel,
  type RecourseSearchParams,
} from "../../admin/recourse/panel";

// Same panel as /admin/recourse — scoping is re-derived from the role.
export default async function DeanRecoursePage({
  searchParams,
}: {
  searchParams: Promise<RecourseSearchParams>;
}) {
  const params = await searchParams;
  return <RecoursePanel searchParams={params} />;
}
