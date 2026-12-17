"use client";

import { CheckCircle2, ChevronDown, Code2, Copy, XCircle } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { cellText, type ReportColumn, type ReportRow, type SubmissionList } from "./report-logic";

// One section per assignment: who handed it in on one side, who didn't on
// the other, each list copyable as plain text.
export function SubmissionLists({
  lists,
  courseName,
  classLabel,
  showClass,
  openAll,
}: {
  lists: SubmissionList[];
  courseName: string;
  classLabel: string | null;
  showClass: boolean;
  openAll: boolean;
}) {
  async function copy(title: string, column: ReportColumn, rows: ReportRow[]) {
    const text = [
      `${title} — ${column.title}`,
      [courseName, classLabel].filter(Boolean).join(" · "),
      "",
      ...rows.map(
        (r, i) => `${i + 1}. ${r.student.studentName} (${r.student.studentNo})${showClass ? ` — ${r.classLabel}` : ""}`
      ),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${rows.length} name${rows.length === 1 ? "" : "s"} copied.`);
    } catch {
      toast.error("Couldn't copy the list.");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {lists.map(({ column, submitted, notSubmitted, exempt, waiting }, i) => (
        <details
          key={`${column.key}:${openAll}`}
          open={openAll || i === 0}
          className="group/list overflow-hidden rounded-2xl border border-border bg-card shadow-xs"
        >
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 p-4 hover:bg-muted/30 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 font-semibold">
                {column.coding && <Code2 className="size-4 shrink-0 text-primary" />}
                {column.title}
              </span>
              <span className="text-xs text-muted-foreground">
                {column.phase === "FINAL" ? "Final" : "Midterm"} · out of {column.maximum}
                {exempt.length > 0 && ` · ${exempt.length} exempt`}
                {waiting.length > 0 && ` · ${waiting.length} not marked yet`}
              </span>
            </span>
            <span className="text-sm font-semibold text-emerald-700 tabular-nums">{submitted.length} submitted</span>
            <span className="text-sm font-semibold text-red-600 tabular-nums">{notSubmitted.length} not submitted</span>
            <ChevronDown className="size-4 text-muted-foreground transition-transform group-open/list:rotate-180" />
          </summary>
          <div className="grid border-t border-border md:grid-cols-2 md:divide-x md:divide-border">
            <Side
              good={false}
              title="Not submitted"
              rows={notSubmitted}
              column={column}
              showClass={showClass}
              empty={submitted.length ? "Everyone submitted this one." : "Nobody to show here."}
              onCopy={() => copy("Not submitted", column, notSubmitted)}
            />
            <Side
              good
              title="Submitted"
              rows={submitted}
              column={column}
              showClass={showClass}
              empty={waiting.length ? "Nobody has been marked yet." : "Nobody has submitted yet."}
              onCopy={() => copy("Submitted", column, submitted)}
            />
          </div>
        </details>
      ))}
    </div>
  );
}

function Side({
  good,
  title,
  rows,
  column,
  showClass,
  empty,
  onCopy,
}: {
  good: boolean;
  title: string;
  rows: ReportRow[];
  column: ReportColumn;
  showClass: boolean;
  empty: string;
  onCopy: () => void;
}) {
  const Icon = good ? CheckCircle2 : XCircle;
  return (
    <div className="flex min-w-0 flex-col max-md:not-first:border-t max-md:not-first:border-border">
      <div
        className={cn(
          "flex h-12 items-center gap-2 px-4 text-sm font-semibold",
          good ? "bg-emerald-50/70 text-emerald-800" : "bg-red-50/70 text-red-700"
        )}
      >
        <Icon className="size-4" /> {title}
        <span className="rounded-full bg-white px-2 py-0.5 text-xs tabular-nums">{rows.length}</span>
        {rows.length > 0 && (
          <Button variant="ghost" size="sm" className="ml-auto" onClick={onCopy}>
            <Copy className="size-3.5" /> Copy list
          </Button>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ol className="max-h-[26rem] divide-y divide-border/60 overflow-y-auto">
          {rows.map((r, i) => {
            const cell = r.cells[column.key];
            const note =
              cell.state === "submitted" && cell.mark !== null ? `${cell.mark} / ${cell.maximum}` : cellText(cell);
            return (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40">
                <span className="w-6 text-right text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.student.studentName}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {r.student.studentNo}
                    {showClass && ` · ${r.classLabel}`}
                  </span>
                </span>
                {(good || cell.state !== "missing" || cell.mark !== null) && (
                  <span
                    className={cn(
                      "shrink-0 text-xs font-semibold tabular-nums",
                      good ? "text-emerald-700" : "text-muted-foreground"
                    )}
                  >
                    {note}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
