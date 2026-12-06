"use client";

import { AlertTriangle, CalendarCheck, Crown, Layers, UserX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  EVENT_WORK_TYPE_LABEL,
  buildEventReport,
  formatSomaliDay,
  isoDay,
  type EventContentStatusValue,
  type EventWorkTypeValue,
} from "@/lib/events";

interface ReportSourceItem {
  id: string;
  date: Date | string;
  title: string;
  status: EventContentStatusValue;
  assigneeId: string | null;
  deliverables: {
    type: EventWorkTypeValue;
    quantity: number;
    assigneeId: string | null;
    doneAt: Date | string | null;
    assignee: { user: { fullName: string } } | null;
  }[];
}

interface ReportSourceMember {
  id: string;
  title: string;
  isCoordinator: boolean;
  user: { fullName: string };
}

function todayIn(timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
}

const shortType = (t: EventWorkTypeValue) => EVENT_WORK_TYPE_LABEL[t].split(" (")[0];

// Coordinator / admin view: who has what, what's done, what's late.
export function TeamReport({
  members,
  items,
  timeZone,
}: {
  members: ReportSourceMember[];
  items: ReportSourceItem[];
  timeZone: string;
}) {
  const today = todayIn(timeZone);
  const report = buildEventReport(
    items.map((i) => ({
      id: i.id,
      date: isoDay(new Date(i.date)),
      title: i.title,
      status: i.status,
      assigneeId: i.assigneeId,
      deliverables: i.deliverables.map((d) => ({
        type: d.type,
        quantity: d.quantity,
        assigneeId: d.assigneeId,
        done: !!d.doneAt,
      })),
    })),
    members.map((m) => ({ id: m.id, name: m.user.fullName, title: m.title, isCoordinator: m.isCoordinator })),
    today
  );
  const itemById = new Map(items.map((i) => [i.id, i]));

  const stats = [
    { label: "Maalmo la dhammeeyay", value: `${report.daysDone}/${report.days}`, icon: CalendarCheck },
    { label: "Shaqooyin la dhammeeyay", value: `${report.piecesDone}/${report.pieces}`, icon: Layers },
    { label: "Maalmo dib u dhacay", value: String(report.overdueDays.length), icon: AlertTriangle, warn: report.overdueDays.length > 0 },
    { label: "Cid loo xilsaarin", value: String(report.unassignedPieces), icon: UserX, warn: report.unassignedPieces > 0 },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <div
            key={s.label}
            className={cn(
              "rounded-xl border bg-card p-4",
              s.warn ? "border-amber-300 bg-amber-50/60" : "border-border"
            )}
          >
            <s.icon className={cn("size-4", s.warn ? "text-amber-600" : "text-muted-foreground")} />
            <p className="mt-2 text-2xl font-bold tabular-nums">{s.value}</p>
            <p className="text-xs text-muted-foreground">{s.label}</p>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Xubin</TableHead>
              <TableHead className="text-right">La dhammeeyay</TableHead>
              <TableHead className="w-40">Horumar</TableHead>
              <TableHead className="text-right">Maanta</TableHead>
              <TableHead className="text-right">Dib u dhac</TableHead>
              <TableHead className="text-right">Maalmo uu hogaamiyo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.members.map((m) => {
              const pct = m.pieces ? Math.round((m.piecesDone / m.pieces) * 100) : 0;
              return (
                <TableRow key={m.memberId}>
                  <TableCell>
                    <div className="flex items-center gap-1.5 font-medium">
                      {m.name}
                      {m.isCoordinator && <Crown className="size-3.5 text-amber-500" aria-label="Coordinator" />}
                    </div>
                    <p className="text-xs text-muted-foreground">{m.title}</p>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {m.piecesDone}/{m.pieces}
                  </TableCell>
                  <TableCell>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-green-500" style={{ width: `${pct}%` }} />
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{m.dueToday || "—"}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", m.overdue && "font-semibold text-red-600")}>
                    {m.overdue || "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {m.leadDays ? `${m.leadDaysDone}/${m.leadDays}` : "—"}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <DayList
          title="Maanta"
          empty="Wax maanta loo qorsheeyay ma jiro."
          items={report.todayItems.map((i) => itemById.get(i.id)!)}
        />
        <DayList
          title="Dib u dhacay (taariikhdii way dhaaftay, lama dhammeyn)"
          empty="Wax dib u dhacay ma jiro. 👏"
          items={report.overdueDays.map((i) => itemById.get(i.id)!)}
          warn
        />
      </div>
    </div>
  );
}

function DayList({
  title,
  empty,
  items,
  warn,
}: {
  title: string;
  empty: string;
  items: ReportSourceItem[];
  warn?: boolean;
}) {
  return (
    <div className={cn("rounded-xl border bg-card p-4", warn && items.length ? "border-red-200" : "border-border")}>
      <p className="text-sm font-semibold">{title}</p>
      {items.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-3">
          {items.map((i) => (
            <li key={i.id} className="text-sm">
              <p className="text-xs text-muted-foreground">{formatSomaliDay(i.date)}</p>
              <p className="font-medium">{i.title}</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {i.deliverables.map((d, k) => (
                  <Badge
                    key={k}
                    variant="outline"
                    className={cn(d.doneAt ? "border-green-300 text-green-800" : warn ? "border-red-200 text-red-700" : "")}
                  >
                    {d.doneAt ? "✓ " : ""}
                    {d.quantity}× {shortType(d.type)} · {d.assignee?.user.fullName ?? "Cidna"}
                  </Badge>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
