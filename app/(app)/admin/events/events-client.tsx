"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import {
  CalendarDays,
  ExternalLink,
  ListChecks,
  MapPin,
  MoreVertical,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/layout/page-header";
import { getActionErrorMessage } from "@/lib/action-error";
import { readableTextOn } from "@/lib/events";
import { createEvent, deleteEvent } from "./actions";
import { EventForm, EMPTY_EVENT_FORM } from "./event-form";
import type { EventListRow } from "./queries";

function formatWhen(date: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(date));
}

export function EventsClient({ events }: { events: EventListRow[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  async function handleCreate(input: Parameters<typeof createEvent>[0]) {
    try {
      const { id } = await createEvent(input);
      toast.success("Event created — now add the team and the content calendar.");
      setOpen(false);
      router.push(`/admin/events/${id}?tab=team`);
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not create the event."));
    }
  }

  async function handleDelete(e: EventListRow) {
    if (
      !window.confirm(
        `Delete "${e.name}"?\n\nIts landing page goes offline and the team can no longer open it. This can't be undone from the app.`
      )
    ) {
      return;
    }
    try {
      await deleteEvent(e.id);
      toast.success(`"${e.name}" deleted.`);
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not delete the event."));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Events"
        description="Plan events, brand them, bring the team in and run the content calendar."
        action={
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" />
            Create event
          </Button>
        }
      />

      {events.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-6 py-16 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-brand-soft text-brand">
            <Sparkles className="size-6" />
          </span>
          <p className="text-base font-semibold">No events yet</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Create your first event, set its colors and logo, then add the people working on it.
          </p>
          <Button onClick={() => setOpen(true)} className="mt-2">
            <Plus className="size-4" />
            Create event
          </Button>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {events.map((e) => {
            const progress = e._count.contentItems
              ? Math.round((e.doneCount / e._count.contentItems) * 100)
              : 0;
            const fg = readableTextOn(e.primaryColor);
            return (
              <div
                key={e.id}
                className="group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lg"
              >
                <div className="absolute top-3 right-3 z-10">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="bg-white/15 backdrop-blur hover:bg-white/30"
                          style={{ color: fg }}
                        />
                      }
                    >
                      <MoreVertical className="size-4" />
                      <span className="sr-only">Event actions</span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => router.push(`/admin/events/${e.id}`)}>
                        <Pencil className="size-4" />
                        Open / edit
                      </DropdownMenuItem>
                      {e.isPublished && (
                        <DropdownMenuItem onClick={() => window.open(`/e/${e.slug}`, "_blank")}>
                          <ExternalLink className="size-4" />
                          Landing page
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem variant="destructive" onClick={() => handleDelete(e)}>
                        <Trash2 className="size-4" />
                        Delete event
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <Link href={`/admin/events/${e.id}`} className="flex flex-1 flex-col">
                  <div
                    className="relative flex items-center gap-3 px-5 py-5"
                    style={{
                      background: `linear-gradient(135deg, ${e.primaryColor}, ${e.primaryColor}e6 60%, ${e.accentColor}b3)`,
                      color: fg,
                    }}
                  >
                    <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1.5 shadow">
                      {e.logo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={e.logo} alt="" className="max-h-full max-w-full object-contain" />
                      ) : (
                        <span className="text-lg font-bold" style={{ color: e.primaryColor }}>
                          {e.name[0]?.toUpperCase()}
                        </span>
                      )}
                    </span>
                    <div className="min-w-0 pr-8">
                      <p className="truncate text-base font-bold">{e.name}</p>
                      {e.tagline && <p className="truncate text-xs opacity-80">{e.tagline}</p>}
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col gap-3 p-5 text-sm">
                    <div className="flex flex-col gap-1.5 text-muted-foreground">
                      <span className="flex items-center gap-2">
                        <CalendarDays className="size-4" />
                        {formatWhen(e.startsAt)}
                        {e.endsAt && ` – ${formatWhen(e.endsAt)}`}
                      </span>
                      {e.venue && (
                        <span className="flex items-center gap-2">
                          <MapPin className="size-4" />
                          {e.venue}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-4 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <Users className="size-3.5" />
                        {e._count.members} team
                      </span>
                      <span className="flex items-center gap-1.5">
                        <ListChecks className="size-3.5" />
                        {e.doneCount}/{e._count.contentItems} done
                      </span>
                      {!e.isPublished && <Badge variant="outline">Hidden</Badge>}
                    </div>
                    <div className="mt-auto h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${progress}%`, background: e.accentColor }}
                      />
                    </div>
                  </div>
                </Link>
                {e.isPublished && (
                  <a
                    href={`/e/${e.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-center gap-1.5 border-t border-border px-5 py-2.5 text-xs font-medium text-primary hover:bg-muted/50"
                  >
                    <ExternalLink className="size-3.5" />
                    Landing page · /e/{e.slug}
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Create event</DialogTitle>
            <DialogDescription>
              Name, time, and branding. You&apos;ll add the team and content calendar next.
            </DialogDescription>
          </DialogHeader>
          {open && (
            <EventForm
              initial={EMPTY_EVENT_FORM}
              submitLabel="Create event"
              onSubmit={handleCreate}
              onCancel={() => setOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
