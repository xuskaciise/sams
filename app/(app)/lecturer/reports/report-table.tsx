"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, Check, Clock3, Code2, Minus, SearchX, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCarriedOverMark } from "@/lib/carry-over-format";
import {
  cellText,
  formatNumber,
  type ReportCell,
  type ReportColumn,
  type ReportRow,
  type Sort,
  type SortKey,
} from "./report-logic";

export function scoreTone(percent: number): string {
  if (percent >= 80) return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  if (percent >= 50) return "bg-amber-50 text-amber-700 ring-amber-200";
  return "bg-red-50 text-red-700 ring-red-200";
}

const CHIP = "inline-flex h-7 min-w-11 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold tabular-nums ring-1 ring-inset";

function Cell({ cell }: { cell: ReportCell }) {
  const label = cellText(cell) + (cell.corrected ? " (corrected)" : "");
  let chip: React.ReactNode;
  if (cell.state === "none") chip = <span className="text-xs text-muted-foreground/50">n/a</span>;
  else if (cell.state === "waiting") chip = <Minus className="size-4 text-muted-foreground/40" />;
  else if (cell.state === "absent" || cell.state === "exempt")
    chip = (
      <span className={cn(CHIP, "bg-slate-50 text-slate-600 ring-slate-200")}>
        {cell.state === "absent" ? "Absent" : "Exempt"}
      </span>
    );
  else if (cell.state === "started")
    chip = (
      <span className={cn(CHIP, "bg-sky-50 text-sky-700 ring-sky-200")}>
        <Clock3 className="size-3.5" /> Started
      </span>
    );
  else if (cell.state === "missing")
    chip = (
      <span className={cn(CHIP, "bg-red-50 text-red-600 ring-red-200")}>
        <X className="size-3.5" strokeWidth={3} />
        {cell.mark !== null && cell.mark}
      </span>
    );
  else if (cell.mark !== null)
    chip = (
      <span className={cn(CHIP, scoreTone((cell.mark / cell.maximum) * 100))}>
        {cell.mark}
        {cell.corrected && <sup className="text-[9px]">C</sup>}
      </span>
    );
  else
    chip = (
      <span className={cn(CHIP, "bg-emerald-50/60 text-emerald-700 ring-emerald-200")}>
        <Check className="size-3.5" strokeWidth={3} />
        {cell.draft && <span className="font-medium">Draft</span>}
      </span>
    );
  return (
    <span title={label} className="relative inline-flex">
      {chip}
      <span className="sr-only">{label}</span>
    </span>
  );
}

const HEAD = "sticky top-0 z-20 border-b border-border bg-[#eef3fa] px-3 py-2.5 text-xs font-semibold text-brand-deep";

export function ReportTable({
  rows,
  total,
  columns,
  showClass,
  showPhases,
  sort,
  onSort,
}: {
  rows: ReportRow[];
  total: number;
  columns: ReportColumn[];
  showClass: boolean;
  showPhases: boolean;
  sort: Sort;
  onSort: (s: Sort) => void;
}) {
  const phases = (["MIDTERM", "FINAL"] as const).filter((p) => columns.some((c) => c.phase === p));
  const phaseTotals = showPhases && phases.length > 1 ? phases : [];

  // Numbers start from the highest, text from A.
  const th = (key: SortKey, label: React.ReactNode, numeric: boolean, className?: string) => {
    const on = sort.key === key;
    const Icon = !on ? ArrowUpDown : sort.desc ? ArrowDown : ArrowUp;
    return (
      <th
        key={key}
        scope="col"
        aria-sort={on ? (sort.desc ? "descending" : "ascending") : "none"}
        className={cn(HEAD, className)}
      >
        <button
          type="button"
          onClick={() => onSort({ key, desc: on ? !sort.desc : numeric })}
          className={cn("inline-flex items-center gap-1 rounded hover:text-primary", numeric && "mx-auto")}
        >
          {label}
          <Icon className={cn("size-3 shrink-0", on ? "text-primary" : "opacity-35")} />
        </button>
      </th>
    );
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
      <div className="h-1 bg-gradient-to-r from-brand via-[#3b6fc4] to-brand-green" />
      <div className="max-h-[72vh] overflow-auto">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              {th("name", "Student", false, "left-0 z-30 min-w-44 text-left sm:min-w-60")}
              {showClass && th("class", "Class", false, "text-left whitespace-nowrap")}
              {th("submitted", "Submitted", true, "text-center")}
              {columns.map((c) =>
                th(
                  `col:${c.key}`,
                  <span className="flex flex-col items-center leading-tight">
                    <span className="flex max-w-32 items-center gap-1">
                      {c.coding && <Code2 className="size-3 shrink-0" />}
                      <span className="line-clamp-2">{c.title}</span>
                    </span>
                    <span className="text-[10px] font-medium text-muted-foreground">
                      {c.phase === "FINAL" ? "Final" : "Midterm"} · /{c.maximum}
                    </span>
                  </span>,
                  true,
                  "min-w-24 text-center"
                )
              )}
              {phaseTotals.map((p) => (
                <th key={p} scope="col" className={cn(HEAD, "text-center")}>
                  {p === "FINAL" ? "Final" : "Midterm"}
                </th>
              ))}
              <th scope="col" className={cn(HEAD, "text-center")}>
                Total
              </th>
              {th("percent", "%", true, "min-w-32 text-center")}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className="group">
                <Td className="sticky left-0 z-10 bg-card group-even:bg-[#f8fafd] group-hover:bg-[#eef3fa]">
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                    <div className="min-w-0">
                      <p className="font-medium">{r.student.studentName}</p>
                      <p className="text-xs text-muted-foreground">
                        {r.student.studentNo}
                        {r.student.groupName && ` · ${r.student.groupName}`}
                      </p>
                      {r.student.carriedOver.map((s) => (
                        <p key={s.enrollmentId} className="mt-1 max-w-64 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground/80">
                            Carried over from {s.classLabel} ({s.lecturerName})
                          </span>
                          {" — "}
                          {s.marks.map(formatCarriedOverMark).join(", ")}
                        </p>
                      ))}
                    </div>
                  </div>
                </Td>
                {showClass && <Td className="text-xs whitespace-nowrap text-muted-foreground">{r.classLabel}</Td>}
                <Td className="text-center">
                  <span
                    className={cn(
                      "text-xs font-semibold tabular-nums",
                      r.due === 0 ? "text-muted-foreground" : r.missing ? "text-red-600" : "text-emerald-700"
                    )}
                  >
                    {r.due ? `${r.submitted} / ${r.due}` : "—"}
                  </span>
                </Td>
                {columns.map((c) => (
                  <Td key={c.key} className="text-center">
                    <Cell cell={r.cells[c.key]} />
                  </Td>
                ))}
                {phaseTotals.map((p) => (
                  <Td key={p} className="text-center whitespace-nowrap text-muted-foreground tabular-nums">
                    {r.phases[p].possible ? `${formatNumber(r.phases[p].earned)} / ${formatNumber(r.phases[p].possible)}` : "—"}
                  </Td>
                ))}
                <Td className="text-center font-semibold whitespace-nowrap tabular-nums">
                  {r.possible ? `${formatNumber(r.earned)} / ${formatNumber(r.possible)}` : "—"}
                  {r.student.carriedSubtotal && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      Carried over (separate): {formatNumber(r.student.carriedSubtotal.earned)} /{" "}
                      {formatNumber(r.student.carriedSubtotal.possible)}
                    </span>
                  )}
                </Td>
                <Td>
                  {r.percent === null ? (
                    <p className="text-center text-muted-foreground">—</p>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <span
                          className={cn(
                            "block h-full rounded-full",
                            r.percent >= 80 ? "bg-emerald-500" : r.percent >= 50 ? "bg-amber-400" : "bg-red-500"
                          )}
                          style={{ width: `${Math.min(100, r.percent)}%` }}
                        />
                      </span>
                      <span className="w-11 text-right text-xs font-semibold tabular-nums">{r.percent.toFixed(1)}%</span>
                    </div>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-14 text-center">
            <SearchX className="size-8 text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">
              {total ? "No students match these filters." : "No active students in this class."}
            </p>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground">
        <span className="mr-auto font-medium text-foreground">
          {rows.length} of {total} students
        </span>
        <Legend className="bg-emerald-500" label="80% +" />
        <Legend className="bg-amber-400" label="50–79%" />
        <Legend className="bg-red-500" label="Below 50%" />
        <span className="flex items-center gap-1">
          <X className="size-3.5 text-red-600" strokeWidth={3} /> Not submitted
        </span>
        <span className="flex items-center gap-1">
          <Check className="size-3.5 text-emerald-600" strokeWidth={3} /> Submitted, mark not published
        </span>
      </div>
    </div>
  );
}

function Td({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <td className={cn("border-b border-border/70 px-3 py-2.5 align-middle group-even:bg-[#f8fafd] group-hover:bg-[#eef3fa]", className)}>
      {children}
    </td>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn("size-2 rounded-full", className)} /> {label}
    </span>
  );
}
