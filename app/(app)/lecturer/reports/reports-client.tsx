"use client";

import { useRouter } from "next/navigation";
import { useDeferredValue, useMemo, useState, useTransition } from "react";
import {
  BookOpenCheck,
  CheckCircle2,
  Code2,
  FileSpreadsheet,
  FileText,
  Layers,
  ListChecks,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Table2,
  TrendingUp,
  Users,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableSearchInput } from "@/components/ui/table-search-input";
import { cn } from "@/lib/utils";
import { ReportTable } from "./report-table";
import { SubmissionLists } from "./submission-lists";
import {
  ALL,
  DEFAULT_FILTERS,
  NO_GROUP,
  applyFilters,
  columnStats,
  sortRows,
  submissionLists,
  summarize,
  type ClassReport,
  type ColumnStats,
  type ReportColumn,
  type ReportFilters,
  type ScoreFilter,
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

type View = "table" | "lists";

const STATUS_LABEL: Record<StatusFilter, string> = {
  all: "Everyone",
  submitted: "Submitted",
  missing: "Not submitted",
  started: "Started, not submitted",
  absent: "Absent",
  exempt: "Exempt",
};
const SCORE_LABEL: Record<ScoreFilter, string> = {
  all: "Any score",
  high: "80% and above",
  mid: "50% – 79%",
  low: "Below 50%",
  none: "No published mark",
};
const PHASE_LABEL = { all: "Midterm + Final", MIDTERM: "Midterm", FINAL: "Final" } as const;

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
  const [view, setView] = useState<View>("table");
  const [exporting, setExporting] = useState<"excel" | "pdf" | null>(null);
  const deferred = useDeferredValue(filters);

  const patch = (p: Partial<ReportFilters>) => setFilters((f) => ({ ...f, ...p }));

  const data = useMemo(() => applyFilters(classes, deferred), [classes, deferred]);
  const rows = useMemo(() => sortRows(data.rows, sort), [data.rows, sort]);
  // The lists already split people by submitted / not submitted.
  const lists = useMemo(() => {
    const d = applyFilters(classes, { ...deferred, status: "all" });
    return submissionLists(sortRows(d.rows, { key: "name", desc: false }), d.columns);
  }, [classes, deferred]);
  const stats = useMemo(() => summarize(data.scope), [data.scope]);
  const groups = useMemo(
    () =>
      [...new Set(classes.flatMap((c) => c.students.map((s) => s.groupName)))]
        .filter((g): g is string => g !== null)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [classes]
  );

  const pickedColumn = data.allColumns.find((c) => c.key === filters.column) ?? null;
  const pickedClass = classes.find((c) => c.assignmentId === filters.classId) ?? null;

  // Changing class or part can remove the picked assignment: clear it then.
  function narrow(p: Partial<ReportFilters>) {
    const next = { ...filters, ...p };
    const still = applyFilters(classes, { ...next, column: ALL }).phaseColumns.some((c) => c.key === next.column);
    setFilters(still ? next : { ...next, column: ALL });
  }

  function pickAssignment(key: string) {
    if (filters.column === key) return patch({ column: ALL });
    patch({ column: key, status: "all" });
    setView("lists");
  }

  const chips: { label: string; clear: () => void }[] = [];
  if (pickedClass) chips.push({ label: pickedClass.classLabel, clear: () => narrow({ classId: ALL }) });
  if (filters.phase !== ALL) chips.push({ label: PHASE_LABEL[filters.phase], clear: () => narrow({ phase: ALL }) });
  if (pickedColumn) chips.push({ label: pickedColumn.title, clear: () => patch({ column: ALL }) });
  if (filters.status !== "all" && view === "table")
    chips.push({ label: STATUS_LABEL[filters.status], clear: () => patch({ status: "all" }) });
  if (filters.score !== "all") chips.push({ label: SCORE_LABEL[filters.score], clear: () => patch({ score: "all" }) });
  if (filters.group !== ALL)
    chips.push({ label: filters.group === NO_GROUP ? "No group" : filters.group, clear: () => patch({ group: ALL }) });
  if (filters.zeroIsMissing) chips.push({ label: "0 = not submitted", clear: () => patch({ zeroIsMissing: false }) });
  if (filters.search.trim()) chips.push({ label: `“${filters.search.trim()}”`, clear: () => patch({ search: "" }) });

  async function onExport(kind: "excel" | "pdf") {
    if (!selected) return;
    setExporting(kind);
    try {
      const { downloadReportExcel, downloadReportPdf } = await import("./report-export");
      const payload = {
        courseName: selected.name,
        semester: selected.semester,
        lecturerName,
        classLabel: pickedClass?.classLabel ?? (classes.length === 1 ? classes[0].classLabel : "All classes"),
        filters: chips.map((c) => c.label),
        columns: data.columns,
        rows,
        lists: view === "table" ? submissionLists(rows, data.columns) : lists,
        stats,
        view,
      };
      await (kind === "excel" ? downloadReportExcel(payload) : downloadReportPdf(payload));
    } catch {
      toast.error("Could not create the file. Please try again.");
    } finally {
      setExporting(null);
    }
  }

  if (!selected) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card py-20 text-center">
        <BookOpenCheck className="size-10 text-muted-foreground/50" />
        <p className="font-semibold">No courses yet</p>
        <p className="text-sm text-muted-foreground">Your reports appear here once you are assigned a course.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Branded header */}
      <section className="relative overflow-clip rounded-2xl bg-gradient-to-br from-brand via-[#1c3f7a] to-brand-deep text-white shadow-lg shadow-brand-deep/20">
        <div className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-brand-green/20 blur-3xl" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(white_1px,transparent_1px)] [background-size:22px_22px] opacity-[0.06]" />
        <div className="relative flex flex-col gap-5 p-5 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-center gap-4">
              <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white p-1.5 shadow-md">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/siu_logo_mark.png" alt="SIU" className="size-full object-contain" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold tracking-wider text-brand-green uppercase">My Reports</p>
                <h1 className="text-xl font-semibold tracking-tight text-balance sm:text-2xl">{selected.name}</h1>
                <p className="text-sm text-white/70">
                  {selected.semester} · {selected.classes} class{selected.classes === 1 ? "" : "es"}
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              {(
                [
                  ["excel", "Excel", FileSpreadsheet],
                  ["pdf", "PDF", FileText],
                ] as const
              ).map(([kind, label, Icon]) => (
                <Button
                  key={kind}
                  onClick={() => onExport(kind)}
                  disabled={exporting !== null}
                  className={
                    kind === "excel"
                      ? "bg-brand-green text-brand-deep hover:bg-brand-green/85"
                      : "border border-white/25 bg-white/10 text-white hover:bg-white/20"
                  }
                >
                  {exporting === kind ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
                  {label}
                </Button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="flex items-center gap-2 text-foreground lg:w-96">
              <SearchableSelect
                value={selected.key}
                onValueChange={(v) => {
                  if (v && v !== selected.key)
                    startLoading(() => router.push(`/lecturer/reports?course=${encodeURIComponent(v)}`));
                }}
                items={courses.map((c) => ({
                  value: c.key,
                  label: `${c.name} — ${c.semester} (${c.classes} class${c.classes === 1 ? "" : "es"})`,
                  keywords: [c.code],
                }))}
                placeholder="Select a course"
                searchPlaceholder="Search your courses…"
                className="h-10 w-full rounded-xl"
              />
              {loading && <Loader2 className="size-5 shrink-0 animate-spin text-white" />}
            </div>
            {classes.length > 1 && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Class">
                {[{ assignmentId: ALL, classLabel: "All classes", students: null }, ...classes].map((c) => {
                  const on = filters.classId === c.assignmentId;
                  return (
                    <button
                      key={c.assignmentId}
                      type="button"
                      aria-pressed={on}
                      onClick={() => narrow({ classId: c.assignmentId })}
                      className={cn(
                        "flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
                        on
                          ? "border-white bg-white text-brand"
                          : "border-white/20 bg-white/5 text-white/85 hover:bg-white/15"
                      )}
                    >
                      {c.classLabel}
                      {c.students && (
                        <span className={cn("tabular-nums", on ? "text-brand/60" : "text-white/50")}>
                          {c.students.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Totals */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          icon={Users}
          label="Students"
          value={stats.students}
          tone="brand"
          active={view === "table" && filters.status === "all"}
          onClick={() => {
            patch({ status: "all" });
            setView("table");
          }}
        />
        <Stat
          icon={CheckCircle2}
          label={pickedColumn ? "Submitted" : "Submitted everything"}
          value={stats.complete}
          tone="green"
          active={view === "table" && filters.status === "submitted"}
          onClick={() => {
            patch({ status: "submitted" });
            setView("table");
          }}
        />
        <Stat
          icon={XCircle}
          label={pickedColumn ? "Not submitted" : "Missing something"}
          value={stats.incomplete}
          tone="red"
          active={view === "table" && filters.status === "missing"}
          onClick={() => {
            patch({ status: "missing" });
            setView("table");
          }}
        />
        <Stat
          icon={ListChecks}
          label={stats.due ? `${stats.submitted} of ${stats.due} handed in` : "Handed in"}
          value={stats.rate === null ? "—" : `${Math.round(stats.rate)}%`}
          tone="sky"
        />
        <Stat
          icon={TrendingUp}
          label="Average (published)"
          value={stats.average === null ? "—" : `${stats.average.toFixed(1)}%`}
          tone="amber"
          className="col-span-2 lg:col-span-1"
        />
      </div>

      {/* Assignments */}
      {data.phaseColumns.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Layers className="size-4 text-primary" /> Assignments
            </h2>
            <p className="hidden text-xs text-muted-foreground sm:block">Click one to see who submitted and who didn&apos;t</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {data.phaseColumns.map((c) => (
              <AssignmentCard
                key={c.key}
                column={c}
                stats={columnStats(data.cardScope, c.key)}
                picked={filters.column === c.key}
                onClick={() => pickAssignment(c.key)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Filters */}
      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <TableSearchInput
            value={filters.search}
            onChange={(search) => patch({ search })}
            delay={120}
            placeholder="Search name, student ID, class or group…"
            className="lg:flex-1"
          />
          <div className="inline-flex self-start rounded-xl border border-border bg-muted/50 p-1" role="group" aria-label="View">
            {(
              [
                ["table", "Full table", Table2],
                ["lists", "Who submitted", ListChecks],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                aria-pressed={view === key}
                onClick={() => setView(key)}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                  view === key
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Icon className="size-4" /> {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SlidersHorizontal className="mr-1 hidden size-4 text-muted-foreground sm:block" />
          <SearchableSelect
            value={filters.column}
            onValueChange={(column) => patch({ column })}
            items={[
              { value: ALL, label: "All assignments" },
              ...data.phaseColumns.map((c) => ({
                value: c.key,
                label: `${c.title} (${c.phase === "FINAL" ? "Final" : "Midterm"}, /${c.maximum})`,
              })),
            ]}
            className="w-full sm:w-60"
          />
          {view === "table" && (
            <FilterSelect
              label="Submission"
              value={filters.status}
              options={STATUS_LABEL}
              onChange={(status) => patch({ status })}
            />
          )}
          <FilterSelect
            label="Part"
            value={filters.phase}
            options={PHASE_LABEL}
            onChange={(phase) => narrow({ phase })}
          />
          <FilterSelect label="Score" value={filters.score} options={SCORE_LABEL} onChange={(score) => patch({ score })} />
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
          <label className="flex h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground">
            <Checkbox
              checked={filters.zeroIsMissing}
              onCheckedChange={(v) => patch({ zeroIsMissing: v === true })}
            />
            Count a 0 as not submitted
          </label>
        </div>

        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
            {chips.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={c.clear}
                aria-label={`Remove filter ${c.label}`}
                className="flex items-center gap-1 rounded-full bg-primary/10 py-1 pr-2 pl-3 text-xs font-medium text-primary transition-colors hover:bg-primary/20"
              >
                {c.label} <X className="size-3" />
              </button>
            ))}
            <Button variant="ghost" size="sm" onClick={() => setFilters(DEFAULT_FILTERS)}>
              <RotateCcw className="size-3.5" /> Reset
            </Button>
          </div>
        )}
      </section>

      <div className={cn("transition-opacity", (loading || deferred !== filters) && "opacity-60")}>
        {data.allColumns.length === 0 ? (
          <Empty title="No assessments yet" text="Add an assessment to this course and its report will appear here." />
        ) : view === "table" ? (
          <ReportTable
            rows={rows}
            total={data.scope.length}
            columns={data.columns}
            showClass={classes.length > 1 && filters.classId === ALL}
            showPhases={filters.phase === ALL && filters.column === ALL}
            sort={sort}
            onSort={setSort}
          />
        ) : (
          <SubmissionLists
            lists={lists}
            courseName={selected.name}
            classLabel={pickedClass?.classLabel ?? null}
            showClass={classes.length > 1 && filters.classId === ALL}
            openAll={filters.column !== ALL}
          />
        )}
      </div>
    </div>
  );
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-card py-14 text-center">
      <p className="font-semibold">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

function FilterSelect<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (v: T) => void;
}) {
  const items = (Object.keys(options) as T[]).map((k) => ({ value: k, label: options[k] }));
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v as T)} items={items}>
      <SelectTrigger aria-label={label} className="w-[calc(50%-0.25rem)] sm:w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((i) => (
          <SelectItem key={i.value} value={i.value}>
            {i.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const TONES = {
  brand: "bg-brand-soft text-brand",
  green: "bg-emerald-50 text-emerald-600",
  red: "bg-red-50 text-red-600",
  sky: "bg-sky-50 text-sky-600",
  amber: "bg-amber-50 text-amber-600",
};

function Stat({
  icon: Icon,
  label,
  value,
  tone,
  active,
  onClick,
  className,
}: {
  icon: LucideIcon;
  label: string;
  value: string | number;
  tone: keyof typeof TONES;
  active?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const body = (
    <>
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", TONES[tone])}>
        <Icon className="size-5" />
      </span>
      <span className="min-w-0">
        <span className="block text-2xl leading-tight font-semibold tabular-nums">{value}</span>
        <span className="block text-xs text-muted-foreground">{label}</span>
      </span>
    </>
  );
  const base = "flex items-center gap-3 rounded-2xl border bg-card p-4 text-left shadow-xs";
  if (!onClick) return <div className={cn(base, "border-border", className)}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        base,
        "transition-all hover:-translate-y-0.5 hover:shadow-md",
        active ? "border-primary ring-2 ring-primary/15" : "border-border",
        className
      )}
    >
      {body}
    </button>
  );
}

function AssignmentCard({
  column,
  stats,
  picked,
  onClick,
}: {
  column: ReportColumn;
  stats: ColumnStats;
  picked: boolean;
  onClick: () => void;
}) {
  const due = stats.submitted + stats.missing;
  const pct = due ? Math.round((stats.submitted / due) * 100) : 0;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={picked}
      className={cn(
        "flex flex-col gap-3 rounded-2xl border bg-card p-4 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:shadow-md",
        picked ? "border-primary ring-2 ring-primary/15" : "border-border"
      )}
    >
      <span className="flex w-full items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="line-clamp-2 text-sm font-semibold">{column.title}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            {column.coding && <Code2 className="size-3.5 text-primary" />}
            {column.phase === "FINAL" ? "Final" : "Midterm"} · /{column.maximum}
          </span>
        </span>
        <span className="text-lg font-semibold text-primary tabular-nums">{due ? `${pct}%` : "—"}</span>
      </span>
      <span className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
        <span className="rounded-full bg-emerald-500 transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </span>
      {due === 0 ? (
        <span className="text-xs text-muted-foreground">{stats.waiting ? "Not marked yet" : "No students"}</span>
      ) : (
        <span className="flex w-full items-center gap-3 text-xs tabular-nums">
          <span className="font-medium text-emerald-700">{stats.submitted} submitted</span>
          <span className={cn("font-medium", stats.missing ? "text-red-600" : "text-muted-foreground")}>
            {stats.missing} not
          </span>
          {stats.average !== null && (
            <span className="ml-auto text-muted-foreground">avg {Math.round(stats.average)}%</span>
          )}
        </span>
      )}
    </button>
  );
}
