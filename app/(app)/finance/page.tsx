import { redirect } from "next/navigation";
import { getFinanceAccess, getFinanceListData } from "./queries";
import { FinanceListClient } from "./finance-list-client";

export default async function FinancePage() {
  const access = await getFinanceAccess();
  if (!access) redirect("/");
  const data = await getFinanceListData(access);
  return <FinanceListClient {...data} />;
}
