"use client";

import Link from "next/link";
import { CalendarDays, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { readableTextOn } from "@/lib/events";
import type { MyEventRow } from "./queries";

export function MyEventsClient({
  rows,
  name,
  timeZone,
}: {
  rows: MyEventRow[];
  name: string;
  timeZone: string;
}) {
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone, day: "numeric", month: "short", year: "numeric" });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="My Events" description={`Soo dhawoow, ${name.split(" ")[0]}. These are the events you work on.`} />
      {rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-6 py-16 text-center">
          <Sparkles className="size-8 text-primary" />
          <p className="font-semibold">You&apos;re not on any event team yet.</p>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => {
            const pct = r.total ? Math.round((r.done / r.total) * 100) : 0;
            return (
              <Link
                key={r.memberId}
                href={`/my-events/${r.event.id}`}
                className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lg"
              >
                <div
                  className="flex items-center gap-3 p-5"
                  style={{
                    background: `linear-gradient(135deg, ${r.event.primaryColor}, ${r.event.accentColor}b3)`,
                    color: readableTextOn(r.event.primaryColor),
                  }}
                >
                  <span className="flex size-12 items-center justify-center overflow-hidden rounded-xl bg-white p-1.5">
                    {r.event.logo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={r.event.logo} alt="" className="max-h-full max-w-full object-contain" />
                    ) : (
                      <span className="text-lg font-bold" style={{ color: r.event.primaryColor }}>
                        {r.event.name[0]}
                      </span>
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-bold">{r.event.name}</p>
                    <p className="text-xs opacity-85">{r.title}</p>
                  </div>
                </div>
                <div className="flex flex-col gap-3 p-5 text-sm">
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <CalendarDays className="size-4" />
                    {fmt.format(new Date(r.event.startsAt))}
                  </span>
                  <p className="text-xs text-muted-foreground">
                    Yours: {r.mineDone}/{r.mineTotal} done · Team: {r.done}/{r.total}
                  </p>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, background: r.event.accentColor }} />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
