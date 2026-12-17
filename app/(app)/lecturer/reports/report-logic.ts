// Pure, DB-free logic behind the lecturer's report: joins the classes of one
// course into one table and answers "who handed this in and who didn't".
import type { CarriedOverSource, CarryOverSubtotal } from "@/lib/carry-over-format";

export type Phase = "MIDTERM" | "FINAL";

export interface ReportAssessment {
  id: string;
  title: string;
  typeName: string;
  maximumMarks: number;
  status: string;
  examPhase: Phase;
  kind: string;
  deadline: string | null;
}

export interface ReportWork {
  recorded: "PUBLISHED" | "DRAFT" | null;
  attendanceStatus: string;
  hasMark: boolean;
  isZero: boolean;
  coding: "IN_PROGRESS" | "SUBMITTED" | null;
  submittedAt: string | null;
}

export interface ReportStudent {
  enrollmentId: string;
  studentNo: string;
  studentName: string;
  groupName: string | null;
  marks: Record<string, { mark: number | null; attendanceStatus: string; isCorrected: boolean } | null>;
  work: Record<string, ReportWork>;
  carriedOver: CarriedOverSource[];
  carriedSubtotal: CarryOverSubtotal | null;
}

export interface ClassReport {
  assignmentId: string;
  classLabel: string;
  assessments: ReportAssessment[];
  students: ReportStudent[];
}

export type CellState =
  | "submitted" // coding work submitted, or a mark was entered
  | "started" // coding work opened but never submitted
  | "missing" // nothing handed in / no mark
  | "absent"
  | "exempt"
  | "waiting" // nobody in the class has been marked yet, so nobody is "missing"
  | "none"; // this class doesn't have this assessment

export interface ReportCell {
  state: CellState;
  mark: number | null; // PUBLISHED mark only
  published: boolean;
  draft: boolean; // has a mark that isn't published yet
  corrected: boolean;
  maximum: number;
  submittedAt: string | null;
}

export interface ReportColumn {
  key: string;
  title: string;
  phase: Phase;
  maximum: number;
  coding: boolean;
  // classId (assignment id) -> that class's own assessment.
  byClass: Record<string, ReportAssessment>;
}

export interface ReportRow {
  id: string;
  classId: string;
  classLabel: string;
  student: ReportStudent;
  cells: Record<string, ReportCell>;
  submitted: number;
  missing: number;
  due: number; // submitted + missing
  earned: number;
  possible: number;
  percent: number | null;
  phases: Record<Phase, { earned: number; possible: number }>;
}

// The same assignment given to several classes is several Assessment rows;
// they become ONE column when part, title and maximum marks are the same.
export function buildColumns(classes: ClassReport[]): ReportColumn[] {
  const map = new Map<string, ReportColumn>();
  for (const cls of classes) {
    const seen = new Map<string, number>();
    for (const a of cls.assessments) {
      const base = [a.examPhase, a.title.trim().toLowerCase().replace(/\s+/g, " "), a.maximumMarks, a.kind].join("|");
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      const key = n === 1 ? base : `${base}|${n}`;
      let col = map.get(key);
      if (!col) {
        col = {
          key,
          title: a.title.trim(),
          phase: a.examPhase,
          maximum: a.maximumMarks,
          coding: a.kind === "CODING",
          byClass: {},
        };
        map.set(key, col);
      }
      col.byClass[cls.assignmentId] = a;
    }
  }
  const cols = [...map.values()];
  return [...cols.filter((c) => c.phase === "MIDTERM"), ...cols.filter((c) => c.phase === "FINAL")];
}

// A normal assessment nobody has been marked on yet: its students aren't late.
function notMarkedYet(cls: ClassReport, a: ReportAssessment): boolean {
  if (a.kind === "CODING") return false;
  return !cls.students.some((s) => {
    const w = s.work[a.id];
    return !!w && (w.hasMark || (w.recorded !== null && w.attendanceStatus !== "PRESENT"));
  });
}

export function cellState(work: ReportWork | undefined, waiting: boolean, zeroIsMissing: boolean): CellState {
  if (work?.recorded && work.attendanceStatus === "ABSENT") return "absent";
  if (work?.recorded && work.attendanceStatus === "EXEMPT") return "exempt";
  if (work?.coding === "SUBMITTED") return "submitted";
  if (work?.hasMark && !(zeroIsMissing && work.isZero)) return "submitted";
  if (work?.coding === "IN_PROGRESS") return "started";
  return waiting ? "waiting" : "missing";
}

export const isNotSubmitted = (s: CellState) => s === "missing" || s === "started" || s === "absent";

export function buildRows(classes: ClassReport[], columns: ReportColumn[], zeroIsMissing: boolean): ReportRow[] {
  return classes.flatMap((cls) => {
    const waiting = new Set(cls.assessments.filter((a) => notMarkedYet(cls, a)).map((a) => a.id));
    return cls.students.map((student): ReportRow => {
      const cells: ReportRow["cells"] = {};
      const phases: ReportRow["phases"] = {
        MIDTERM: { earned: 0, possible: 0 },
        FINAL: { earned: 0, possible: 0 },
      };
      let submitted = 0;
      let missing = 0;
      for (const col of columns) {
        const a = col.byClass[cls.assignmentId];
        if (!a) {
          cells[col.key] = {
            state: "none",
            mark: null,
            published: false,
            draft: false,
            corrected: false,
            maximum: col.maximum,
            submittedAt: null,
          };
          continue;
        }
        const m = student.marks[a.id];
        const w = student.work[a.id];
        const state = cellState(w, waiting.has(a.id), zeroIsMissing);
        cells[col.key] = {
          state,
          mark: m?.mark ?? null,
          published: !!m,
          draft: w?.recorded === "DRAFT" && w.hasMark,
          corrected: m?.isCorrected ?? false,
          maximum: a.maximumMarks,
          submittedAt: w?.submittedAt ?? null,
        };
        if (state === "submitted") submitted++;
        else if (isNotSubmitted(state)) missing++;
        // Same convention as the student portal: a published absent/exempt
        // result counts as 0 out of the maximum.
        if (m) {
          phases[col.phase].earned += m.mark ?? 0;
          phases[col.phase].possible += a.maximumMarks;
        }
      }
      const earned = phases.MIDTERM.earned + phases.FINAL.earned;
      const possible = phases.MIDTERM.possible + phases.FINAL.possible;
      return {
        id: student.enrollmentId,
        classId: cls.assignmentId,
        classLabel: cls.classLabel,
        student,
        cells,
        submitted,
        missing,
        due: submitted + missing,
        earned,
        possible,
        percent: possible > 0 ? (earned / possible) * 100 : null,
        phases,
      };
    });
  });
}

export type StatusFilter = "all" | "submitted" | "missing" | "started" | "absent" | "exempt";
export type ScoreFilter = "all" | "high" | "mid" | "low" | "none";

export const ALL = "all";
export const NO_GROUP = "__none__";

export interface ReportFilters {
  classId: string;
  phase: Phase | "all";
  column: string;
  status: StatusFilter;
  score: ScoreFilter;
  group: string;
  search: string;
  zeroIsMissing: boolean;
}

export const DEFAULT_FILTERS: ReportFilters = {
  classId: ALL,
  phase: ALL,
  column: ALL,
  status: ALL,
  score: ALL,
  group: ALL,
  search: "",
  zeroIsMissing: false,
};

export function matchesStatus(row: ReportRow, status: StatusFilter): boolean {
  if (status === "all") return true;
  if (status === "submitted") return row.submitted > 0 && row.missing === 0;
  if (status === "missing") return row.missing > 0;
  return Object.values(row.cells).some((c) => c.state === status);
}

function matchesScore(row: ReportRow, score: ScoreFilter): boolean {
  if (score === "all") return true;
  if (score === "none") return row.percent === null;
  if (row.percent === null) return false;
  if (score === "high") return row.percent >= 80;
  if (score === "mid") return row.percent >= 50 && row.percent < 80;
  return row.percent < 50;
}

function matchesSearch(row: ReportRow, search: string): boolean {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = `${row.student.studentNo} ${row.student.studentName} ${row.classLabel} ${row.student.groupName ?? ""}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

// `scope` = class, part, assignment and group — what the totals and progress
// bars describe. `rows` = scope narrowed by submission, score and search.
export function applyFilters(classes: ClassReport[], f: ReportFilters) {
  const inClass = f.classId === ALL ? classes : classes.filter((c) => c.assignmentId === f.classId);
  const allColumns = buildColumns(inClass);
  const phaseColumns = allColumns.filter((c) => f.phase === ALL || c.phase === f.phase);
  const columns = f.column === ALL ? phaseColumns : phaseColumns.filter((c) => c.key === f.column);
  const inGroup = (r: ReportRow) =>
    f.group === ALL || (f.group === NO_GROUP ? r.student.groupName === null : r.student.groupName === f.group);
  const scope = buildRows(inClass, columns, f.zeroIsMissing).filter(inGroup);
  const rows = scope.filter((r) => matchesStatus(r, f.status) && matchesScore(r, f.score) && matchesSearch(r, f.search));
  // Progress cards stay for every assignment even while one is picked.
  const cardScope = buildRows(inClass, phaseColumns, f.zeroIsMissing).filter(inGroup);
  return { allColumns, phaseColumns, columns, scope, rows, cardScope };
}

export interface ColumnStats {
  submitted: number;
  missing: number;
  exempt: number;
  waiting: number;
  average: number | null; // % over published marks
}

export function columnStats(rows: ReportRow[], key: string): ColumnStats {
  const out: ColumnStats = { submitted: 0, missing: 0, exempt: 0, waiting: 0, average: null };
  let sum = 0;
  let n = 0;
  for (const r of rows) {
    const c = r.cells[key];
    if (!c || c.state === "none") continue;
    if (c.state === "submitted") out.submitted++;
    else if (c.state === "exempt") out.exempt++;
    else if (c.state === "waiting") out.waiting++;
    else out.missing++;
    if (c.published && c.mark !== null && c.maximum > 0) {
      sum += (c.mark / c.maximum) * 100;
      n++;
    }
  }
  if (n) out.average = sum / n;
  return out;
}

export function summarize(rows: ReportRow[]) {
  const submitted = rows.reduce((n, r) => n + r.submitted, 0);
  const due = rows.reduce((n, r) => n + r.due, 0);
  const scored = rows.filter((r) => r.percent !== null);
  return {
    students: rows.length,
    complete: rows.filter((r) => matchesStatus(r, "submitted")).length,
    incomplete: rows.filter((r) => r.missing > 0).length,
    submitted,
    due,
    rate: due ? (submitted / due) * 100 : null,
    average: scored.length ? scored.reduce((n, r) => n + r.percent!, 0) / scored.length : null,
  };
}

export type SortKey = "name" | "id" | "class" | "submitted" | "percent" | `col:${string}`;
export interface Sort {
  key: SortKey;
  desc: boolean;
}

export function sortRows(rows: ReportRow[], sort: Sort): ReportRow[] {
  const byName = (a: ReportRow, b: ReportRow) => a.student.studentName.localeCompare(b.student.studentName);
  const num = (r: ReportRow): number | null => {
    if (sort.key === "percent") return r.percent;
    if (sort.key === "submitted") return r.due ? r.submitted / r.due : null;
    return r.cells[sort.key.slice(4)]?.mark ?? null;
  };
  return [...rows].sort((a, b) => {
    let d = 0;
    if (sort.key === "name") d = byName(a, b);
    else if (sort.key === "id") d = a.student.studentNo.localeCompare(b.student.studentNo, undefined, { numeric: true });
    else if (sort.key === "class") d = a.classLabel.localeCompare(b.classLabel);
    else {
      const x = num(a);
      const y = num(b);
      // Students with nothing to compare always go last.
      if (x === null || y === null) return x === y ? byName(a, b) : x === null ? 1 : -1;
      d = x - y;
    }
    return (sort.desc ? -d : d) || byName(a, b);
  });
}

export interface SubmissionList {
  column: ReportColumn;
  submitted: ReportRow[];
  notSubmitted: ReportRow[];
  exempt: ReportRow[];
  waiting: ReportRow[];
}

export function submissionLists(rows: ReportRow[], columns: ReportColumn[]): SubmissionList[] {
  return columns.map((column) => {
    const having = (test: (s: CellState) => boolean) => rows.filter((r) => test(r.cells[column.key].state));
    return {
      column,
      submitted: having((s) => s === "submitted"),
      notSubmitted: having(isNotSubmitted),
      exempt: having((s) => s === "exempt"),
      waiting: having((s) => s === "waiting"),
    };
  });
}

export function cellText(c: ReportCell): string {
  switch (c.state) {
    case "none":
      return "n/a";
    case "absent":
      return "Absent";
    case "exempt":
      return "Exempt";
    case "waiting":
      return "Not marked yet";
    case "started":
      return "Started, not submitted";
    case "missing":
      return c.mark !== null ? `${c.mark} (not submitted)` : "Not submitted";
    case "submitted":
      if (c.mark !== null) return String(c.mark);
      return c.draft ? "Marked, not published" : "Submitted, no mark";
  }
}

export function formatNumber(n: number): string {
  return String(Math.round(n * 100) / 100);
}
