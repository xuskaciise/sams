import { describe, expect, it } from "vitest";
import {
  ALL,
  DEFAULT_FILTERS,
  applyFilters,
  buildColumns,
  missingTitles,
  sortRows,
  submissionLists,
  summarize,
  type ClassReport,
  type ReportAssessment,
  type ReportStudent,
  type ReportWork,
} from "./report-logic";

const none: ReportWork = {
  recorded: null,
  attendanceStatus: "PRESENT",
  hasMark: false,
  coding: null,
  submittedAt: null,
};
const marked = (mark: number) => ({
  m: { mark, attendanceStatus: "PRESENT", isCorrected: false },
  w: { ...none, recorded: "PUBLISHED" as const, hasMark: true },
});
type Entry = { m?: ReportStudent["marks"][string]; w: ReportWork };

function student(name: string, entries: Record<string, Entry>, group: string | null = null): ReportStudent {
  return {
    enrollmentId: `e-${name}`,
    studentNo: `ID-${name}`,
    studentName: name,
    groupName: group,
    marks: Object.fromEntries(Object.entries(entries).map(([k, e]) => [k, e.m ?? null])),
    work: Object.fromEntries(Object.entries(entries).map(([k, e]) => [k, e.w])),
    carriedOver: [],
    carriedSubtotal: null,
  };
}
function assessment(id: string, title: string, extra: Partial<ReportAssessment> = {}): ReportAssessment {
  return {
    id,
    title,
    typeName: "Assignment",
    maximumMarks: 10,
    status: "PUBLISHED",
    examPhase: "MIDTERM",
    kind: "NORMAL",
    deadline: null,
    ...extra,
  };
}

const classes: ClassReport[] = [
  {
    assignmentId: "A",
    classLabel: "CMS-A",
    assessments: [assessment("a1", "Assignment 1"), assessment("a2", "Site", { kind: "CODING", examPhase: "FINAL" })],
    students: [
      student("Ali", { a1: marked(9), a2: { w: { ...none, coding: "SUBMITTED" } } }, "G1"),
      student("Bilan", { a1: { w: none }, a2: { w: { ...none, coding: "IN_PROGRESS" } } }),
      student("Cige", {
        a1: {
          m: { mark: null, attendanceStatus: "EXEMPT", isCorrected: false },
          w: { ...none, recorded: "PUBLISHED", attendanceStatus: "EXEMPT" },
        },
        a2: { w: none },
      }),
    ],
  },
  {
    assignmentId: "B",
    classLabel: "CMS-B",
    assessments: [assessment("b1", " assignment  1 "), assessment("b3", "Quiz")],
    students: [student("Deeqa", { b1: marked(0), b3: { w: none } })],
  },
];
const run = (f = {}) => applyFilters(classes, { ...DEFAULT_FILTERS, ...f });
const names = (rows: { student: ReportStudent }[]) => rows.map((r) => r.student.studentName);
const key1 = buildColumns(classes)[0].key;

describe("report logic", () => {
  it("joins the same assignment of several classes into one column, midterm first", () => {
    const cols = buildColumns(classes);
    expect(cols.map((c) => c.title)).toEqual(["Assignment 1", "Quiz", "Site"]);
    expect(Object.keys(cols[0].byClass)).toEqual(["A", "B"]);
  });

  it("keeps two assignments with the same title in one class apart", () => {
    const cols = buildColumns([
      { ...classes[0], assessments: [assessment("x", "Quiz"), assessment("y", "Quiz")], students: [] },
    ]);
    expect(cols).toHaveLength(2);
  });

  it("lists who handed in an assignment and who didn't", () => {
    const { scope, columns } = run({ column: key1 });
    const [list] = submissionLists(scope, columns);
    expect(names(list.submitted)).toEqual(["Ali", "Deeqa"]);
    expect(names(list.notSubmitted)).toEqual(["Bilan"]);
    expect(names(list.exempt)).toEqual(["Cige"]);
  });

  it("opening the coding editor without submitting is not submitted", () => {
    const { scope, columns } = run({ column: buildColumns(classes)[2].key });
    const [list] = submissionLists(scope, columns);
    expect(names(list.submitted)).toEqual(["Ali"]);
    expect(names(list.notSubmitted)).toEqual(["Bilan", "Cige"]);
  });

  it("doesn't call anyone late on an assignment nobody has been marked on", () => {
    const { scope, columns } = run({ classId: "B" });
    const quiz = columns.find((c) => c.title === "Quiz")!;
    const list = submissionLists(scope, columns).find((l) => l.column === quiz)!;
    expect(names(list.waiting)).toEqual(["Deeqa"]);
    expect(list.notSubmitted).toEqual([]);
    expect(scope[0].missing).toBe(0);
  });

  it("leaves out classes that were never given the picked assignment", () => {
    expect(names(run({ column: buildColumns(classes)[2].key }).scope)).toEqual(["Ali", "Bilan", "Cige"]);
  });

  it("combines the filters: status, group, search", () => {
    expect(names(run({ status: "submitted" }).rows)).toEqual(["Ali", "Deeqa"]);
    expect(names(run({ column: key1, status: "missing" }).rows)).toEqual(["Bilan"]);
    expect(names(run({ group: "G1" }).rows)).toEqual(["Ali"]);
    expect(names(run({ search: "cms-a bil" }).rows)).toEqual(["Bilan"]);
    expect(run({ search: "bilan" }).scope).toHaveLength(4);
    expect(names(run({ search: "bilan", status: "submitted" }).found)).toEqual(["Bilan"]);
  });

  it("totals only published marks, exempt counting 0 like everywhere else", () => {
    const { scope } = run({ classId: ALL });
    expect(scope.map((r) => [r.earned, r.possible])).toEqual([[9, 10], [0, 0], [0, 10], [0, 10]]);
    expect(summarize(scope)).toMatchObject({ students: 4, complete: 2, incomplete: 2, submitted: 3, due: 6 });
  });

  it("sorts, always leaving students without a score last", () => {
    const { scope } = run();
    expect(names(sortRows(scope, { key: "percent", desc: true }))).toEqual(["Ali", "Cige", "Deeqa", "Bilan"]);
    expect(names(sortRows(scope, { key: "percent", desc: false })).at(-1)).toBe("Bilan");
    expect(names(sortRows(scope, { key: "name", desc: true }))[0]).toBe("Deeqa");
  });

  it("finds students missing at least N assignments and names them", () => {
    // Bilan: Assignment 1 missing + Site only started = 2; Cige: Site = 1.
    const { scope, columns } = run();
    expect(scope.map((r) => [r.student.studentName, r.missing])).toEqual([
      ["Ali", 0],
      ["Bilan", 2],
      ["Cige", 1],
      ["Deeqa", 0],
    ]);
    expect(names(run({ status: "missing", minMissing: 1 }).rows)).toEqual(["Bilan", "Cige"]);
    expect(names(run({ status: "missing", minMissing: 2 }).rows)).toEqual(["Bilan"]);
    expect(run({ status: "missing", minMissing: 3 }).rows).toEqual([]);
    // Ignored unless "Not submitted" is picked.
    expect(run({ status: "all", minMissing: 3 }).rows).toHaveLength(4);
    const bilan = scope.find((r) => r.student.studentName === "Bilan")!;
    expect(missingTitles(bilan, columns)).toEqual(["Assignment 1", "Site"]);
    expect(names(sortRows(scope, { key: "missing", desc: true }))[0]).toBe("Bilan");
  });
});
