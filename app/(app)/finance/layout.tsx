import { redirect } from "next/navigation";
import { getFinanceAccess } from "./queries";

// Entry gate only: a lecturer (finance.groups.manage) or a student leader
// (finance.leader). Which groups each can touch is enforced per query and
// per Server Action (creator / leader ownership), not here.
export default async function FinanceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const access = await getFinanceAccess();
  if (!access) redirect("/");
  return <>{children}</>;
}
