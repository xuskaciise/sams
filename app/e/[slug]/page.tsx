import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CalendarDays, CheckCircle2, Clock, MapPin, Sparkles, Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { CAMPUS_TIME_ZONE } from "@/lib/timetable-now";
import { contentProgress, deliverablesSummary, formatSomaliDay, isoDay, readableTextOn } from "@/lib/events";
import { Countdown } from "./countdown";

// Public, unauthenticated page (proxy.ts exempts /e/*). Only ever shows
// what a visitor should see: name, branding, time, venue, the team's names
// + titles and the content schedule — never phone numbers, scripts,
// poster drafts or internal notes.
async function getPublicEvent(slug: string) {
  return prisma.event.findFirst({
    where: { slug, deletedAt: null, isPublished: true },
    select: {
      name: true,
      slug: true,
      tagline: true,
      description: true,
      venue: true,
      startsAt: true,
      endsAt: true,
      primaryColor: true,
      accentColor: true,
      logo: true,
      members: {
        orderBy: { createdAt: "asc" },
        select: { id: true, title: true, user: { select: { fullName: true } } },
      },
      contentItems: {
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          date: true,
          title: true,
          contentType: true,
          platform: true,
          status: true,
          deliverables: { orderBy: { sortOrder: "asc" }, select: { type: true, quantity: true, platforms: true } },
        },
      },
    },
  });
}

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const event = await getPublicEvent(slug);
  if (!event) return { title: "Event not found" };
  return {
    title: event.name,
    description: event.tagline ?? event.description?.slice(0, 160) ?? undefined,
    icons: event.logo ? { icon: event.logo } : undefined,
  };
}

function initials(name: string) {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
}

export default async function EventLandingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const event = await getPublicEvent(slug);
  if (!event) notFound();

  const primary = event.primaryColor;
  const accent = event.accentColor;
  const onPrimary = readableTextOn(primary);
  const onAccent = readableTextOn(accent);
  const tz = CAMPUS_TIME_ZONE;

  const dateFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const sameDay =
    event.endsAt && dateFmt.format(event.endsAt) === dateFmt.format(event.startsAt);

  const progress = contentProgress(event.contentItems);
  const done = event.contentItems.filter((i) => i.status === "DONE").length;
  const days = new Map<string, typeof event.contentItems>();
  for (const item of event.contentItems) {
    const key = isoDay(item.date);
    if (!days.has(key)) days.set(key, []);
    days.get(key)!.push(item);
  }
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());

  const pattern =
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns='http://www.w3.org/2000/svg' width='80' height='80' fill='none' stroke='${onPrimary}' stroke-width='1'><path d='M0 20h20l10 10h20M50 30v20l10 10h20M20 0v10l10 10'/><circle cx='50' cy='30' r='2' fill='${onPrimary}'/></svg>`
    );

  return (
    <div className="min-h-screen bg-[#f7f8fb] text-slate-800">
      {/* HERO */}
      <header
        className="relative overflow-hidden"
        style={{
          background: `radial-gradient(1200px 500px at 85% -10%, ${accent}66, transparent 60%), linear-gradient(160deg, ${primary} 0%, ${primary} 55%, ${primary}e0 100%)`,
          color: onPrimary,
        }}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.08]"
          style={{ backgroundImage: `url("${pattern}")`, backgroundSize: "80px 80px" }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-40 -left-32 size-[28rem] rounded-full blur-3xl"
          style={{ background: accent, opacity: 0.25 }}
        />

        <div className="relative mx-auto flex max-w-6xl flex-col items-center px-6 pt-10 pb-24 text-center sm:pt-14 sm:pb-32">
          <div className="mb-12 flex w-full items-center justify-between text-xs font-medium opacity-80">
            <span className="flex items-center gap-2">
              <Sparkles className="size-3.5" /> {event.venue ?? "Event"}
            </span>
            <span>{dateFmt.format(event.startsAt)}</span>
          </div>

          <span className="mb-7 flex size-28 items-center justify-center overflow-hidden rounded-[2rem] bg-white p-4 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.45)] ring-4 ring-white/20 sm:size-32">
            {event.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={event.logo} alt={`${event.name} logo`} className="max-h-full max-w-full object-contain" />
            ) : (
              <span className="text-5xl font-black" style={{ color: primary }}>
                {event.name[0]}
              </span>
            )}
          </span>

          <h1 className="max-w-4xl text-4xl leading-[1.05] font-black tracking-tight sm:text-6xl">
            {event.name}
          </h1>
          {event.tagline && (
            <p className="mt-5 max-w-2xl text-lg opacity-85 sm:text-xl">{event.tagline}</p>
          )}

          <div className="mt-10">
            <Countdown
              startsAt={event.startsAt.toISOString()}
              endsAt={event.endsAt?.toISOString() ?? null}
              accent={accent}
              accentText={onAccent}
            />
          </div>
        </div>
      </header>

      {/* INFO STRIP */}
      <section className="relative z-10 mx-auto -mt-14 max-w-5xl px-6">
        <div className="grid gap-px overflow-hidden rounded-3xl bg-slate-200 shadow-[0_20px_50px_-20px_rgba(15,23,42,0.35)] sm:grid-cols-3">
          {[
            {
              icon: CalendarDays,
              label: "Taariikh",
              value: sameDay || !event.endsAt
                ? dateFmt.format(event.startsAt)
                : `${dateFmt.format(event.startsAt)} – ${dateFmt.format(event.endsAt)}`,
            },
            {
              icon: Clock,
              label: "Waqti",
              value: event.endsAt
                ? `${timeFmt.format(event.startsAt)} – ${timeFmt.format(event.endsAt)}`
                : timeFmt.format(event.startsAt),
            },
            { icon: MapPin, label: "Goob", value: event.venue ?? "To be announced" },
          ].map(({ icon: Icon, label, value }) => (
            <div key={label} className="flex items-start gap-4 bg-white p-6">
              <span
                className="flex size-11 shrink-0 items-center justify-center rounded-2xl"
                style={{ background: `${primary}14`, color: primary }}
              >
                <Icon className="size-5" />
              </span>
              <div>
                <p className="text-xs font-semibold tracking-wider text-slate-400 uppercase">{label}</p>
                <p className="mt-1 text-[15px] leading-snug font-semibold text-slate-800">{value}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <main className="mx-auto flex max-w-5xl flex-col gap-20 px-6 py-20">
        {event.description && (
          <section className="grid gap-8 md:grid-cols-[220px_1fr]">
            <div>
              <p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: primary }}>
                Ku saabsan
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight">About the event</h2>
              <div className="mt-4 h-1 w-12 rounded-full" style={{ background: accent }} />
            </div>
            <p className="text-lg leading-relaxed whitespace-pre-line text-slate-600">{event.description}</p>
          </section>
        )}

        {event.members.length > 0 && (
          <section>
            <div className="mb-8 flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: primary }}>
                  Kooxda
                </p>
                <h2 className="mt-2 text-3xl font-bold tracking-tight">The team behind it</h2>
              </div>
              <span className="flex items-center gap-1.5 text-sm text-slate-500">
                <Users className="size-4" />
                {event.members.length} people
              </span>
            </div>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {event.members.map((m, i) => (
                <div
                  key={m.id}
                  className="group flex flex-col items-center rounded-3xl border border-slate-200 bg-white p-6 text-center transition-all hover:-translate-y-1 hover:shadow-xl"
                >
                  <span
                    className="flex size-16 items-center justify-center rounded-full text-lg font-bold shadow-md ring-4 ring-white transition-transform group-hover:scale-105"
                    style={{
                      background: i % 2 === 0 ? primary : accent,
                      color: i % 2 === 0 ? onPrimary : onAccent,
                    }}
                  >
                    {initials(m.user.fullName)}
                  </span>
                  <p className="mt-4 leading-tight font-semibold text-slate-800">{m.user.fullName}</p>
                  <p className="mt-1 text-sm text-slate-500">{m.title}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {event.contentItems.length > 0 && (
          <section>
            <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: primary }}>
                  Jadwalka
                </p>
                <h2 className="mt-2 text-3xl font-bold tracking-tight">The road to the event</h2>
              </div>
              <div className="w-full max-w-xs">
                <div className="mb-1.5 flex justify-between text-xs text-slate-500">
                  <span>{done} of {event.contentItems.length} released</span>
                  <span className="font-semibold" style={{ color: primary }}>{progress}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${progress}%`, background: `linear-gradient(90deg, ${primary}, ${accent})` }}
                  />
                </div>
              </div>
            </div>

            <ol className="relative flex flex-col gap-6 border-l-2 border-slate-200 pl-8">
              {[...days.entries()].map(([day, items]) => {
                const allDone = items.every((i) => i.status === "DONE");
                const isToday = day === today;
                return (
                  <li key={day} className="relative">
                    <span
                      className="absolute top-1 -left-[42px] flex size-5 items-center justify-center rounded-full ring-4 ring-[#f7f8fb]"
                      style={{ background: allDone ? accent : isToday ? primary : "#cbd5e1" }}
                    >
                      {allDone && <CheckCircle2 className="size-3.5" style={{ color: onAccent }} />}
                    </span>
                    <p className="flex items-center gap-2 text-sm font-bold" style={{ color: primary }}>
                      {formatSomaliDay(day)}
                      {isToday && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] tracking-wider uppercase"
                          style={{ background: accent, color: onAccent }}
                        >
                          Maanta
                        </span>
                      )}
                    </p>
                    <div className="mt-2 flex flex-col gap-2">
                      {items.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800">{item.title}</p>
                            {item.deliverables.length > 0 ? (
                              <p className="mt-0.5 text-xs text-slate-500">
                                {deliverablesSummary(item.deliverables)}
                                {(() => {
                                  const p = [...new Set(item.deliverables.flatMap((d) => d.platforms))];
                                  return p.length ? ` · ${p.join(", ")}` : "";
                                })()}
                              </p>
                            ) : (
                              (item.contentType || item.platform) && (
                                <p className="mt-0.5 text-xs text-slate-500">
                                  {[item.contentType, item.platform].filter(Boolean).join(" · ")}
                                </p>
                              )
                            )}
                          </div>
                          {item.status === "DONE" ? (
                            <span
                              className="flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
                              style={{ background: `${accent}33`, color: primary }}
                            >
                              <CheckCircle2 className="size-3.5" /> Out now
                            </span>
                          ) : (
                            <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">
                              Coming soon
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-4 px-6 py-8 text-sm text-slate-500 sm:flex-row">
          <div className="flex items-center gap-3">
            <span className="size-2.5 rounded-full" style={{ background: accent }} />
            <span className="font-semibold text-slate-700">{event.name}</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs">Organised with</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/siu_wordmark.png" alt="SIU" width={272} height={111} className="h-8 w-auto" />
          </div>
        </div>
      </footer>
    </div>
  );
}
