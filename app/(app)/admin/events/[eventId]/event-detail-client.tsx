"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import {
  ArrowLeft,
  BarChart3,
  CalendarDays,
  ExternalLink,
  ListChecks,
  MapPin,
  Settings2,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { getActionErrorMessage } from "@/lib/action-error";
import { contentProgress, readableTextOn, utcToZonedLocal } from "@/lib/events";
import { deleteEvent, updateEvent } from "../actions";
import { EventForm, type EventFormValues } from "../event-form";
import type { EventDetail } from "../queries";
import { TeamTab } from "./team-tab";
import { CalendarTab } from "./calendar-tab";
import { TeamReport } from "@/components/events/team-report";

export function EventDetailClient({
  event,
  timeZone,
  initialTab,
}: {
  event: EventDetail;
  timeZone: string;
  initialTab: "details" | "team" | "calendar" | "report";
}) {
  const router = useRouter();
  const [tab, setTab] = useState<string>(initialTab);
  const fg = readableTextOn(event.primaryColor);
  const progress = contentProgress(event.contentItems);
  const done = event.contentItems.filter((i) => i.status === "DONE").length;

  const when = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(event.startsAt));

  const initial: EventFormValues = {
    name: event.name,
    tagline: event.tagline ?? "",
    description: event.description ?? "",
    venue: event.venue ?? "",
    startsAt: utcToZonedLocal(new Date(event.startsAt), timeZone),
    endsAt: event.endsAt ? utcToZonedLocal(new Date(event.endsAt), timeZone) : "",
    primaryColor: event.primaryColor,
    accentColor: event.accentColor,
    isPublished: event.isPublished,
    logoPreview: event.logo ?? "",
  };

  async function remove() {
    if (!window.confirm(`Delete "${event.name}"? Its landing page goes offline and the team loses access to it.`)) return;
    try {
      await deleteEvent(event.id);
      toast.success("Event deleted.");
      router.push("/admin/events");
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not delete the event."));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/admin/events"
        className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        All events
      </Link>

      <div
        className="relative overflow-hidden rounded-2xl p-6 shadow-sm sm:p-8"
        style={{
          background: `linear-gradient(135deg, ${event.primaryColor}, ${event.primaryColor}e6 55%, ${event.accentColor}b3)`,
          color: fg,
        }}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute -top-16 -right-10 size-56 rounded-full blur-3xl"
          style={{ background: event.accentColor, opacity: 0.35 }}
        />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-2 shadow-lg">
              {event.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={event.logo} alt="" className="max-h-full max-w-full object-contain" />
              ) : (
                <span className="text-2xl font-bold" style={{ color: event.primaryColor }}>
                  {event.name[0]?.toUpperCase()}
                </span>
              )}
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">{event.name}</h1>
              {event.tagline && <p className="text-sm opacity-85">{event.tagline}</p>}
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs opacity-90">
                <span className="flex items-center gap-1.5">
                  <CalendarDays className="size-3.5" />
                  {when}
                </span>
                {event.venue && (
                  <span className="flex items-center gap-1.5">
                    <MapPin className="size-3.5" />
                    {event.venue}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:items-end">
            <div className="flex gap-6 text-sm">
              <div>
                <p className="text-2xl font-bold">{event.members.length}</p>
                <p className="text-xs opacity-80">team</p>
              </div>
              <div>
                <p className="text-2xl font-bold">
                  {done}/{event.contentItems.length}
                </p>
                <p className="text-xs opacity-80">content done</p>
              </div>
              <div>
                <p className="text-2xl font-bold">{progress}%</p>
                <p className="text-xs opacity-80">progress</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {event.isPublished && (
                <a
                  href={`/e/${event.slug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold shadow"
                  style={{ background: event.accentColor, color: readableTextOn(event.accentColor) }}
                >
                  <ExternalLink className="size-3.5" />
                  Open landing page
                </a>
              )}
              <button
                type="button"
                onClick={remove}
                className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold backdrop-blur transition-colors hover:bg-red-600 hover:text-white"
              >
                <Trash2 className="size-3.5" />
                Delete event
              </button>
            </div>
          </div>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
        <TabsList>
          <TabsTrigger value="details">
            <Settings2 className="size-4" />
            Details & branding
          </TabsTrigger>
          <TabsTrigger value="team">
            <Users className="size-4" />
            Team ({event.members.length})
          </TabsTrigger>
          <TabsTrigger value="calendar">
            <ListChecks className="size-4" />
            Content calendar ({event.contentItems.length})
          </TabsTrigger>
          <TabsTrigger value="report">
            <BarChart3 className="size-4" />
            Report
          </TabsTrigger>
        </TabsList>

        <TabsContent value="details" className="pt-4">
          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <EventForm
              key={event.updatedAt.toString()}
              initial={initial}
              submitLabel="Save changes"
              onSubmit={async (input) => {
                try {
                  await updateEvent(event.id, input);
                  toast.success("Event saved.");
                  router.refresh();
                } catch (error) {
                  toast.error(getActionErrorMessage(error, "Could not save the event."));
                }
              }}
            />
          </div>
          <div className="mt-4 flex justify-end">
            <Button variant="ghost" className="text-destructive" onClick={remove}>
              <Trash2 className="size-4" />
              Delete event
            </Button>
          </div>
        </TabsContent>
        <TabsContent value="team" className="pt-4">
          <TeamTab event={event} />
        </TabsContent>
        <TabsContent value="calendar" className="pt-4">
          <CalendarTab event={event} />
        </TabsContent>
        <TabsContent value="report" className="pt-4">
          <TeamReport members={event.members} items={event.contentItems} timeZone={timeZone} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
