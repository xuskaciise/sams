import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { CAMPUS_TIME_ZONE } from "@/lib/timetable-now";
import { getMyEvents } from "./queries";
import { MyEventsClient } from "./my-events-client";

export default async function MyEventsPage() {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/login");
  const rows = await getMyEvents(ctx.user.id);
  if (rows.length === 1) redirect(`/my-events/${rows[0].event.id}`);
  return <MyEventsClient rows={rows} name={ctx.user.fullName} timeZone={CAMPUS_TIME_ZONE} />;
}
