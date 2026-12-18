"use client";

import { useRouter } from "next/navigation";
import { useDeferredValue, useMemo, useState, useTransition } from "react";
import { BookOpenCheck, Copy, FileSpreadsheet, FileText, FileWarning, Loader2, RotateCcw } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { TableSearchInput } from "@/components/ui/table-search-input";
import { cn } from "@/lib/utils";
import { ReportTable } from "./report-table";
import {
  ALL,
  DEFAULT_FILTERS,
  NO_GROUP,
  applyFilters,
  buildColumns,
  matchesStatus,
  sortRows,
  summarize,
  type ClassReport,
  type ReportFilters,
  type Sort,
  type StatusFilter,
} from "./report-logic";

export interface CourseOption {
  key: string;
  name: string;
  code: string;
  semester: string;
  active: boolean;
  classes: number;
}

const STATUSES: { value: StatusFilter; label: string; dot?: string }[] = [
  { value: "all", label: "All" },
  { value: "submitted", label: "Submitted", dot: "bg-emerald-500" },
  { value: "missing", label: "Not submitted", dot: "bg-red-500" },
];

export function ReportsClient({
  courses,
  selected,
  classes,
  lecturerName,
}: {
  courses: CourseOption[];
  selected: CourseOption | null;
  classes: ClassReport[];
  lecturerName: string;
}) {
  const router = useRouter();
  const [loading, startLoading] = useTransition();
  const [filters, setFilters] = useState<ReportFilters>(DEFAULT_FILTERS);
  const [sort, setSort] = useState<Sort>({ key: "name", desc: false });
  const [exporting, setExporting] = useState<"excel" | "pdf" | "missing" | null>(null);
  const deferred = useDeferredValue(filters);

  const patch = (p: Partial<ReportFilters>) => setFilters((f) => ({ ...f, ...p }));

  const data = useMemo(() => applyFilters(classes, deferred), [classes, deferred]);
  const rows = useMemo(() => sortRows(data.rows, sort), [data.rows, sort]);
  const groups = useMemo(
    () =>
      [...new Set(classes.flatMap((c) => c.students.map((s) => s.groupName)))]
        .filter((g): g is string => g !== null)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [classes]
  );

  if (!selected) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-card py-20 text-center">
        <BookOpenCheck className="size-10 text-muted-foreground/50" />
        <p className="font-semibold">No courses yet</p>
        <p className="text-sm text-muted-foreground">Your reports appear here once you are assigned a course.</p>
      </div>
    );
  }
  const course = selected;

  const pickedColumn = data.allColumns.find((c) => c.key === filters.column) ?? null;
  const pickedClass = classes.find((c) => c.assignmentId === filters.classId) ?? null;
  const classLabel = pickedClass?.classLabel ?? (classes.length === 1 ? classes[0].classLabel : "All classes");
  const statusLabel =
    filters.status === "missing" && filters.minMissing > 1
      ? `${filters.minMissing}+ not submitted`
      : STATUSES.find((s) => s.value === filters.status)!.label;
  // "At least N" choices: up to the number of assignments in view (max 10).
  const maxMissing = Math.min(10, Math.max(1, data.columns.length));
  const missingCount = (n: number) => data.found.filter((r) => matchesStatus(r, "missing", n)).length;
  const filtered = (Object.keys(DEFAULT_FILTERS) as (keyof ReportFilters)[]).some(
    (k) => filters[k] !== DEFAULT_FILTERS[k]
  );

  // Changing class can remove the picked assignment: clear it then.
  function pickClass(classId: string) {
    const inClass = classId === ALL ? classes : classes.filter((c) => c.assignmentId === classId);
    const still = buildColumns(inClass).some((c) => c.key === filters.column);
    patch({ classId, ...(still ? {} : { column: ALL }) });
  }

  async function copyNames() {
    const text = [
      [course.name, classLabel].join(" · "),
      [pickedColumn?.title, filters.status === "all" ? null : statusLabel].filter(Boolean).join(" — "),
      "",
      ...rows.map((r, i) => `${i + 1}. ${r.student.studentName} (${r.student.studentNo})`),
    ]
      .filter((line, i) => line || i === 2)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${rows.length} name${rows.length === 1 ? "" : "s"} copied.`);
    } catch {
      toast.error("Couldn't copy the names.");
    }
  }

  async function onExport(kind: "excel" | "pdf" | "missing") {
    setExporting(kind);
    try {
      const { downloadMissingPdf, downloadReportExcel, downloadReportPdf } = await import("./report-export");
      const payload = {
        courseName: course.name,
        semester: course.semester,
        lecturerName,
        classLabel,
        filters: [
          pickedColumn?.title,
          filters.status === "all" ? null : statusLabel,
          filters.group === ALL ? null : filters.group === NO_GROUP ? "No group" : filters.group,
          filters.search.trim() ? `"${filters.search.trim()}"` : null,
        ].filter((f): f is string => !!f),
        columns: data.columns,
        rows,
        stats: summarize(data.scope),
      };
      if (kind === "missing") {
        // Always the "not submitted" list, whatever the status buttons show.
        const min = filters.status === "missing" ? Math.max(1, filters.minMissing) : 1;
        const list = sortRows(
          data.found.filter((r) => matchesStatus(r, "missing", min)),
          { key: "missing", desc: true }
        );
        if (list.length === 0) {
          toast.info("No student is missing that many assignments.");
          return;
        }
        await downloadMissingPdf({ ...payload, rows: list, minMissing: min });
      } else await (kind === "excel" ? downloadReportExcel(payload) : downloadReportPdf(payload));
    } catch {
      toast.error("Could not create the file. Please try again.");
    } finally {
      setExporting(null);
    }
  }

  return (
    // On a laptop the page is exactly one screen tall (8rem = top bar + page
    // padding): the table takes what is left.
    <div className="flex flex-col gap-4 lg:h-[calc(100dvh-8rem)] lg:min-h-[34rem]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <h1 className="text-xl font-semibold tracking-tight">My Reports</h1>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <SearchableSelect
            value={course.key}
            onValueChange={(v) => {
              if (v && v !== course.key)
                startLoading(() => router.push(`/lecturer/reports?course=${encodeURIComponent(v)}`));
            }}
            items={courses.map((c) => ({ value: c.key, label: `${c.name} — ${c.semester}`, keywords: [c.code] }))}
            placeholder="Select a course"
            searchPlaceholder="Search your courses…"
            className="w-full sm:max-w-md"
          />
          {loading && <Loader2 className="size-5 shrink-0 animate-spin text-primary" />}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={copyNames} disabled={rows.length === 0}>
            <Copy className="size-4" /> Copy names
          </Button>
          {(
            [
              ["excel", "Excel", FileSpreadsheet],
              ["pdf", "PDF", FileText],
            ] as const
          ).map(([kind, label, Icon]) => (
            <Button key={kind} variant="outline" onClick={() => onExport(kind)} disabled={exporting !== null}>
              {exporting === kind ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
              {label}
            </Button>
          ))}
          <Button
            variant="outline"
            onClick={() => onExport("missing")}
            disabled={exporting !== null}
            title="PDF of students who didn't hand in, one page per class"
            className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
          >
            {exporting === "missing" ? <Loader2 className="size-4 animate-spin" /> : <FileWarning className="size-4" />}
            Missing list
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <TableSearchInput
          value={filters.search}
          onChange={(search) => patch({ search })}
          delay={120}
          placeholder="Search name or ID…"
          className="w-full sm:w-60"
        />
        {classes.length > 1 && (
          <SearchableSelect
            value={filters.classId}
            onValueChange={pickClass}
            items={[
              { value: ALL, label: "All classes" },
              ...classes.map((c) => ({ value: c.assignmentId, label: c.classLabel })),
            ]}
            className="w-full sm:w-52"
          />
        )}
        <SearchableSelect
          value={filters.column}
          onValueChange={(column) => patch({ column })}
          items={[
            { value: ALL, label: "All assignments" },
            ...data.allColumns.map((c) => ({
              value: c.key,
              label: `${c.title} (${c.phase === "FINAL" ? "Final" : "Midterm"})`,
            })),
          ]}
          className="w-full sm:w-60"
        />
        {groups.length > 0 && (
          <SearchableSelect
            value={filters.group}
            onValueChange={(group) => patch({ group })}
            items={[
              { value: ALL, label: "All groups" },
              ...groups.map((g) => ({ value: g, label: g })),
              { value: NO_GROUP, label: "No group" },
            ]}
            className="w-full sm:w-40"
          />
        )}
        <div
          className="flex w-full rounded-lg border border-border bg-card p-0.5 sm:w-auto"
          role="group"
          aria-label="Submission"
        >
          {STATUSES.map((s) => {
            const on = filters.status === s.value;
            return (
              <button
                key={s.value}
                type="button"
                aria-pressed={on}
                onClick={() => patch({ status: s.value, minMissing: 1 })}
                className={cn(
                  "flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 text-sm whitespace-nowrap transition-colors sm:flex-none sm:px-3",
                  on ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {s.dot && <span className={cn("size-1.5 rounded-full", s.dot)} />}
                {s.label}
                <span className="text-xs tabular-nums opacity-70">
                  {s.value === "missing"
                    ? missingCount(filters.status === "missing" ? filters.minMissing : 1)
                    : data.found.filter((r) => matchesStatus(r, s.value)).length}
                </span>
              </button>
            );
          })}
        </div>
        {data.columns.length > 1 && (
          <div
            className={cn(
              "flex w-full items-center gap-1 rounded-lg border bg-card p-0.5 sm:w-auto",
              filters.status === "missing" && filters.minMissing > 1 ? "border-red-300" : "border-border"
            )}
            role="group"
            aria-label="Missing at least"
          >
            <span className="px-2 text-xs whitespace-nowrap text-muted-foreground">Missing at least</span>
            {Array.from({ length: maxMissing }, (_, i) => i + 1).map((n) => {
              const on = filters.status === "missing" && filters.minMissing === n;
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={on}
                  title={`${missingCount(n)} students missing ${n} or more`}
                  onClick={() => patch({ status: "missing", minMissing: n })}
                  className={cn(
                    "h-8 min-w-8 rounded-md px-2 text-sm tabular-nums transition-colors",
                    on ? "bg-red-50 font-semibold text-red-700" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {n}+
                </button>
              );
            })}
          </div>
        )}
        {filtered && (
          <Button
            variant="ghost"
            size="icon-sm"
            title="Reset filters"
            aria-label="Reset filters"
            onClick={() => setFilters(DEFAULT_FILTERS)}
          >
            <RotateCcw className="size-4" />
          </Button>
        )}
      </div>

      {data.allColumns.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card py-14 text-center">
          <p className="font-semibold">No assessments yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Add an assessment to this course and its report will appear here.
          </p>
        </div>
      ) : (
        <div
          className={cn(
            "flex min-h-0 flex-col transition-opacity lg:flex-1",
            (loading || deferred !== filters) && "opacity-60"
          )}
        >
          <ReportTable
            rows={rows}
            total={data.scope.length}
            columns={data.columns}
            showClass={classes.length > 1 && filters.classId === ALL}
            sort={sort}
            onSort={setSort}
          />
        </div>
      )}
    </div>
  );
}
