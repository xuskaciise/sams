import { notFound, redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { CAMPUS_TIME_ZONE } from "@/lib/timetable-now";
import { getEventDetail } from "../queries";
import { EventDetailClient } from "./event-detail-client";

export default async function EventDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.permissions.has("event.manage")) redirect("/");
  const { eventId } = await params;
  const { tab } = await searchParams;
  const event = await getEventDetail(eventId);
  if (!event) notFound();
  return (
    <EventDetailClient
      event={event}
      timeZone={CAMPUS_TIME_ZONE}
      initialTab={tab === "team" || tab === "calendar" || tab === "report" ? tab : "details"}
    />
  );
}
