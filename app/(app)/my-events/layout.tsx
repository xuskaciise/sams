import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";

export default async function MyEventsLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.permissions.has("event.content.own")) redirect("/");
  return <>{children}</>;
}
