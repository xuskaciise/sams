import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { getEventsList } from "./queries";
import { EventsClient } from "./events-client";

export default async function EventsPage() {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.permissions.has("event.manage")) redirect("/");
  const events = await getEventsList();
  return <EventsClient events={events} />;
}
