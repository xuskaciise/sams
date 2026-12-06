import { notFound, redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { CAMPUS_TIME_ZONE } from "@/lib/timetable-now";
import { getMyEventDetail } from "../queries";
import { MyEventClient } from "./my-event-client";

export default async function MyEventPage({ params }: { params: Promise<{ eventId: string }> }) {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/login");
  const { eventId } = await params;
  const detail = await getMyEventDetail(ctx.user.id, eventId);
  if (!detail) notFound();
  return <MyEventClient detail={detail} userId={ctx.user.id} timeZone={CAMPUS_TIME_ZONE} />;
}
