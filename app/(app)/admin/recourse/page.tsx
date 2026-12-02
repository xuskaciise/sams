import { RecoursePanel, type RecourseSearchParams } from "./panel";

export default async function RecoursePage({
  searchParams,
}: {
  searchParams: Promise<RecourseSearchParams>;
}) {
  const params = await searchParams;
  return <RecoursePanel searchParams={params} />;
}
