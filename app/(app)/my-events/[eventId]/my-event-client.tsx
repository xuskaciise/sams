"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import {
  CalendarDays,
  Check,
  Circle,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  MapPin,
  PenLine,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EventStatusBadge } from "@/components/events/status-badge";
import { getActionErrorMessage } from "@/lib/action-error";
import {
  EVENT_STATUS_LABEL,
  EVENT_WORK_TYPES,
  EVENT_WORK_TYPE_LABEL,
  contentProgress,
  formatSomaliDay,
  isoDay,
  readableTextOn,
  type EventContentStatusValue,
  type EventWorkTypeValue,
} from "@/lib/events";
import { cn } from "@/lib/utils";
import { TeamReport } from "@/components/events/team-report";
import { ContentDetails } from "@/components/events/content-details";
import {
  completeContentItem,
  saveContentWriting,
  setContentItemStatus,
  toggleDeliverable,
} from "../actions";
import { DeliverableList, type DeliverableView } from "@/components/events/deliverables";
import type { MyEventDetail } from "../queries";

type Item = MyEventDetail["event"]["contentItems"][number];

function guessWorkType(contentType: string | null): EventWorkTypeValue {
  const v = (contentType ?? "").toLowerCase();
  for (const t of EVENT_WORK_TYPES) {
    if (v.includes(t.toLowerCase())) return t;
  }
  if (v.includes("sawir")) return "PHOTO";
  return "VIDEO";
}

export function MyEventClient({
  detail,
  userId,
  timeZone,
}: {
  detail: MyEventDetail;
  userId: string;
  timeZone: string;
}) {
  const router = useRouter();
  const { event, membership } = detail;
  const isMine = (i: Item) =>
    i.assigneeId === membership.id || i.deliverables.some((d) => d.assigneeId === membership.id);
  const [scope, setScope] = useState<"mine" | "all" | "report">(
    membership.isCoordinator ? "report" : event.contentItems.some(isMine) ? "mine" : "all"
  );
  const scopes = membership.isCoordinator ? (["report", "mine", "all"] as const) : (["mine", "all"] as const);
  const [busyDeliverable, setBusyDeliverable] = useState<string | null>(null);

  async function toggle(d: DeliverableView) {
    setBusyDeliverable(d.id);
    try {
      const { dayDone } = await toggleDeliverable(d.id, { done: !d.doneAt });
      if (!d.doneAt) toast.success(dayDone ? "Maalinta oo dhan waa dhammaatay! 🎉" : "Waa la calaamadeeyay ✓");
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not save."));
    } finally {
      setBusyDeliverable(null);
    }
  }
  const [ticking, setTicking] = useState<{ item: Item; workType: EventWorkTypeValue; note: string } | null>(null);
  const [writing, setWriting] = useState<{
    item: Item;
    script: string;
    poster: string;
    caption: string;
    cta: string;
    hashtags: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
  const fg = readableTextOn(event.primaryColor);
  const progress = contentProgress(event.contentItems);
  const mine = event.contentItems.filter(isMine);

  const groups = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const item of event.contentItems) {
      if (scope === "mine" && !isMine(item)) continue;
      const key = isoDay(new Date(item.date));
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return [...map.entries()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event.contentItems, scope, membership.id]);

  async function confirmTick() {
    if (!ticking) return;
    setBusy(true);
    try {
      await completeContentItem(ticking.item.id, { workType: ticking.workType, workNote: ticking.note });
      toast.success("Waa la calaamadeeyay — well done! ✓");
      setTicking(null);
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not save."));
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(item: Item, status: EventContentStatusValue) {
    try {
      await setContentItemStatus(item.id, status);
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not change the status."));
    }
  }

  async function saveWriting() {
    if (!writing) return;
    setBusy(true);
    try {
      await saveContentWriting(writing.item.id, {
        script: writing.script,
        posterText: writing.poster,
        caption: writing.caption,
        cta: writing.cta,
        hashtags: writing.hashtags,
      });
      toast.success("Saved.");
      setWriting(null);
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not save."));
    } finally {
      setBusy(false);
    }
  }

  const when = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(event.startsAt));

  return (
    <div className="flex flex-col gap-6">
      <div
        className="relative overflow-hidden rounded-2xl p-6 shadow-sm sm:p-8"
        style={{
          background: `linear-gradient(135deg, ${event.primaryColor}, ${event.primaryColor}e6 55%, ${event.accentColor}b3)`,
          color: fg,
        }}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute -right-10 -bottom-20 size-64 rounded-full blur-3xl"
          style={{ background: event.accentColor, opacity: 0.35 }}
        />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-2 shadow-lg">
              {event.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={event.logo} alt="" className="max-h-full max-w-full object-contain" />
              ) : (
                <span className="text-2xl font-bold" style={{ color: event.primaryColor }}>
                  {event.name[0]}
                </span>
              )}
            </span>
            <div>
              <p className="text-xs font-semibold tracking-wider uppercase opacity-80">{membership.title}</p>
              <h1 className="text-2xl font-bold tracking-tight">{event.name}</h1>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs opacity-90">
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
          <div className="flex items-center gap-6">
            <div>
              <p className="text-2xl font-bold">
                {mine.filter((i) => i.status === "DONE").length}/{mine.length}
              </p>
              <p className="text-xs opacity-80">yours done</p>
            </div>
            <div>
              <p className="text-2xl font-bold">{progress}%</p>
              <p className="text-xs opacity-80">team progress</p>
            </div>
            {event.isPublished && (
              <a
                href={`/e/${event.slug}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold shadow"
                style={{ background: event.accentColor, color: readableTextOn(event.accentColor) }}
              >
                <ExternalLink className="size-3.5" />
                Landing page
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{scope === "report" ? "Warbixinta kooxda" : "Content calendar"}</h2>
        <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-sm">
          {scopes.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setScope(s)}
              className={cn(
                "rounded-md px-3 py-1 font-medium transition-colors",
                scope === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {s === "report"
                ? "Warbixin (Report)"
                : s === "mine"
                  ? `Kayga (${mine.length})`
                  : `Dhammaan (${event.contentItems.length})`}
            </button>
          ))}
        </div>
      </div>

      {scope === "report" ? (
        <TeamReport members={event.members} items={event.contentItems} timeZone={timeZone} />
      ) : groups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-14 text-center text-sm text-muted-foreground">
          {scope === "mine"
            ? "Nothing is assigned to you yet — switch to “Dhammaan” to see the whole calendar."
            : "The calendar is empty for now."}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map(([day, items]) => {
            const isToday = day === today;
            const isPast = day < today;
            return (
              <section key={day} className="grid gap-3 md:grid-cols-[140px_1fr]">
                <div className="flex items-center gap-2 md:flex-col md:items-start md:gap-1 md:pt-3">
                  <span
                    className={cn("text-sm font-semibold", isPast && !isToday && "text-muted-foreground")}
                    style={isToday || !isPast ? { color: event.primaryColor } : undefined}
                  >
                    {formatSomaliDay(day)}
                  </span>
                  {isToday && (
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase"
                      style={{ background: event.accentColor, color: readableTextOn(event.accentColor) }}
                    >
                      Maanta
                    </span>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  {items.map((item) => {
                    const done = item.status === "DONE";
                    return (
                      <div
                        key={item.id}
                        className={cn(
                          "flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm transition-all sm:flex-row sm:items-start",
                          done ? "border-green-200 bg-green-50/50" : "border-border",
                          isToday && !done && "ring-2 ring-offset-1"
                        )}
                        style={isToday && !done ? ({ "--tw-ring-color": event.accentColor } as React.CSSProperties) : undefined}
                      >
                        {item.deliverables.length > 0 ? (
                          <span
                            className={cn(
                              "flex size-8 shrink-0 items-center justify-center rounded-full border-2 text-[10px] font-bold",
                              done ? "border-green-500 bg-green-500 text-white" : "border-slate-300 text-slate-500"
                            )}
                            title="Tick each piece below"
                          >
                            {done ? (
                              <Check className="size-4" strokeWidth={3} />
                            ) : (
                              `${item.deliverables.filter((d) => d.doneAt).length}/${item.deliverables.length}`
                            )}
                          </span>
                        ) : (
                        <button
                          type="button"
                          onClick={() =>
                            done
                              ? changeStatus(item, "PLANNED")
                              : setTicking({ item, workType: guessWorkType(item.contentType), note: "" })
                          }
                          className={cn(
                            "flex size-8 shrink-0 items-center justify-center rounded-full border-2 transition-all",
                            done
                              ? "border-green-500 bg-green-500 text-white"
                              : "border-slate-300 text-transparent hover:border-green-500 hover:text-green-500"
                          )}
                          title={done ? "Un-tick" : "Tick this as done"}
                        >
                          {done ? <Check className="size-4" strokeWidth={3} /> : <Circle className="size-3" />}
                        </button>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className={cn("font-medium", done && "text-green-900")}>{item.title}</p>
                          {item.purpose && (
                            <p className="mt-0.5 text-sm text-muted-foreground">{item.purpose}</p>
                          )}
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            {item.contentType && (
                              <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground/80">
                                {item.contentType}
                              </span>
                            )}
                            {item.platform && <span>{item.platform}</span>}
                            <span>
                              {item.assignee
                                ? item.assigneeId === membership.id
                                  ? "👤 Adiga (you)"
                                  : `👤 ${item.assignee.user.fullName}`
                                : "Unassigned"}
                            </span>
                          </div>
                          {done && (
                            <p className="mt-2 text-xs text-green-800">
                              ✓ {item.workType ? EVENT_WORK_TYPE_LABEL[item.workType] : "Done"}
                              {item.workNote ? ` — ${item.workNote}` : ""}
                              {item.completedBy
                                ? ` · ${item.completedById === userId ? "adiga" : item.completedBy.fullName}`
                                : ""}
                            </p>
                          )}
                          {item.notes && <p className="mt-1.5 text-xs text-muted-foreground">{item.notes}</p>}
                          <DeliverableList
                            items={item.deliverables}
                            meMemberId={membership.id}
                            onToggle={toggle}
                            busyId={busyDeliverable}
                          />
                          <ContentDetails item={item} />
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {done ? (
                            <EventStatusBadge status="DONE" />
                          ) : (
                            <Select
                              items={EVENT_STATUS_LABEL}
                              value={item.status}
                              onValueChange={(v) => v && changeStatus(item, v as EventContentStatusValue)}
                            >
                              <SelectTrigger size="sm" className="h-7 text-xs">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {(["PLANNED", "AWAITING_ASSETS", "AWAITING_CONFIRMATION"] as const).map((s) => (
                                  <SelectItem key={s} value={s}>
                                    {EVENT_STATUS_LABEL[s]}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setWriting({
                                item,
                                script: item.script ?? "",
                                poster: item.posterText ?? "",
                                caption: item.caption ?? "",
                                cta: item.cta ?? "",
                                hashtags: item.hashtags ?? "",
                              })
                            }
                          >
                            <PenLine className="size-3.5" />
                            Qoraalka
                          </Button>
                          {done && item.deliverables.length === 0 && (
                            <Button variant="ghost" size="sm" onClick={() => changeStatus(item, "PLANNED")}>
                              <Undo2 className="size-3.5" />
                              Undo
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Dialog open={!!ticking} onOpenChange={(o) => !o && setTicking(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Maxaad qabatay? (What did you make?)</DialogTitle>
            <DialogDescription>
              {ticking && `${formatSomaliDay(isoDay(new Date(ticking.item.date)))} — ${ticking.item.title}`}
            </DialogDescription>
          </DialogHeader>
          {ticking && (
            <div className="grid gap-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {EVENT_WORK_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTicking({ ...ticking, workType: t })}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                      ticking.workType === t
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border hover:bg-muted"
                    )}
                  >
                    {EVENT_WORK_TYPE_LABEL[t]}
                  </button>
                ))}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Faahfaahin (optional)</Label>
                <Textarea
                  rows={3}
                  value={ticking.note}
                  onChange={(e) => setTicking({ ...ticking, note: e.target.value })}
                  placeholder="e.g. 45-second teaser, posted on TikTok + Facebook"
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setTicking(null)}>
              Cancel
            </Button>
            <Button onClick={confirmTick} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
              Mark as done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!writing} onOpenChange={(o) => !o && setWriting(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Qoraalka (Storyboard, shaashad, caption)</DialogTitle>
            <DialogDescription>{writing?.item.title}</DialogDescription>
          </DialogHeader>
          {writing && (
            <div className="grid gap-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label className="flex items-center gap-1.5">
                    <FileText className="size-4" /> Fikradda muuqaalka / Storyboard
                  </Label>
                  <Textarea
                    rows={10}
                    value={writing.script}
                    onChange={(e) => setWriting({ ...writing, script: e.target.value })}
                    placeholder={"Bilow (0–8 s): …\nDhex (8–24 s): …\nDhammaad: …"}
                    className="text-[13px] leading-relaxed"
                  />
                  <p className="text-right text-[11px] text-muted-foreground">
                    {writing.script.trim() ? writing.script.trim().split(/\s+/).length : 0} words
                  </p>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label className="flex items-center gap-1.5">
                    <ImageIcon className="size-4" /> Qoraalka shaashadda / Codka
                  </Label>
                  <Textarea
                    rows={10}
                    value={writing.poster}
                    onChange={(e) => setWriting({ ...writing, poster: e.target.value })}
                    placeholder={"Shaashad: …\nCod: …"}
                    className="text-[13px] leading-relaxed"
                  />
                  <p className="text-right text-[11px] text-muted-foreground">
                    {writing.poster.length} characters
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Caption</Label>
                <Textarea
                  rows={6}
                  value={writing.caption}
                  onChange={(e) => setWriting({ ...writing, caption: e.target.value })}
                  className="text-[13px] leading-relaxed"
                />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label>CTA</Label>
                  <Textarea
                    rows={2}
                    value={writing.cta}
                    onChange={(e) => setWriting({ ...writing, cta: e.target.value })}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Hashtags</Label>
                  <Textarea
                    rows={2}
                    value={writing.hashtags}
                    onChange={(e) => setWriting({ ...writing, hashtags: e.target.value })}
                  />
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setWriting(null)}>
              Cancel
            </Button>
            <Button onClick={saveWriting} disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
