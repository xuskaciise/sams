import { notFound, redirect } from "next/navigation";
import { getFinanceAccess, getGroupDetail } from "../queries";
import { GroupDetailClient } from "./group-detail-client";

export default async function FinanceGroupPage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const access = await getFinanceAccess();
  if (!access) redirect("/");
  const { groupId } = await params;
  const group = await getGroupDetail(access, groupId);
  if (!group) notFound();
  return <GroupDetailClient group={group} canManage={access.canManage} />;
}
