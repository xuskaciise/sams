"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { Loader2, Search, Pencil, Trash2, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { PageHeader } from "@/components/layout/page-header";
import { TableSearchInput } from "@/components/ui/table-search-input";
import { TablePagination } from "@/components/ui/table-pagination";
import { getActionErrorMessage } from "@/lib/action-error";
import { useUrlTableState } from "@/lib/use-url-table-state";
import { downloadBlob } from "@/lib/download";
import {
  getRecourseExportRows,
  lookupStudentForRecourse,
  getRecourseCourseOptions,
  createRecourse,
  updateRecourse,
  deleteRecourse,
} from "./actions";
import type { PlannedCourseOption, RecoursePanelData, RecourseRow } from "./queries";

const ERROR_MESSAGES: Record<string, string> = {
  STUDENT_NOT_FOUND: "That student isn't available to you.",
  CLASS_NOT_FOUND: "That class isn't available to you.",
  COURSE_NOT_IN_CLASS_PLAN: "That course isn't planned for the selected class.",
  ACADEMIC_YEAR_NOT_FOUND: "That academic year no longer exists.",
  RECOURSE_ALREADY_REGISTERED:
    "This student already has a re-course for that course in this academic year.",
  RECOURSE_NOT_FOUND: "That re-course registration no longer exists.",
};

function courseLabel(c: PlannedCourseOption): string {
  return `${c.code} — ${c.name} (Semester ${c.semesterNumber})`;
}

// Once a class is chosen, load that class's planned courses (minus ones
// this student already has a re-course for in the academic year).
function usePlannedCourses(
  classId: string,
  studentId: string,
  academicYearId: string,
  excludeRegistrationId?: string
) {
  const [options, setOptions] = useState<PlannedCourseOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!classId || !studentId || !academicYearId) {
      setOptions([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getRecourseCourseOptions({
      classId,
      studentId,
      academicYearId,
      excludeRegistrationId,
    })
      .then((opts) => {
        if (!cancelled) setOptions(opts);
      })
      .catch(() => {
        if (!cancelled) setOptions([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [classId, studentId, academicYearId, excludeRegistrationId]);

  return { options, loading };
}

export function RecourseClient({
  registrations,
  total,
  page,
  pageSize,
  academicYears,
  classes,
  filterCourses,
  selectedYearId,
  unassigned,
}: RecoursePanelData) {
  const router = useRouter();
  const table = useUrlTableState();

  // Register form state
  const [studentNo, setStudentNo] = useState("");
  const [looking, setLooking] = useState(false);
  const [student, setStudent] = useState<{
    id: string;
    studentNo: string;
    fullName: string;
    className: string | null;
  } | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [classId, setClassId] = useState("");
  const [semester, setSemester] = useState("all");
  const [courseId, setCourseId] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  // Edit dialog state
  const [editing, setEditing] = useState<RecourseRow | null>(null);
  const [editClassId, setEditClassId] = useState("");
  const [editCourseId, setEditCourseId] = useState("");
  const [editSemester, setEditSemester] = useState("all");
  const [editDescription, setEditDescription] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  const { options: courseOptions, loading: loadingCourses } = usePlannedCourses(
    classId,
    student?.id ?? "",
    selectedYearId
  );
  const { options: editCourseOptions, loading: loadingEditCourses } =
    usePlannedCourses(
      editClassId,
      editing?.studentId ?? "",
      editing?.academicYearId ?? "",
      editing?.id
    );

  const yearItems = academicYears.map((y) => ({
    value: y.id,
    label: y.isActive ? `${y.name} (active)` : y.name,
  }));
  // Semester comes FIRST and filters the class list: a class matches
  // when its current semester equals the pick ("all" = every class).
  // It also narrows the chosen class's planned courses to that level.
  const semesterItems = [
    { value: "all", label: "All semesters" },
    ...[
      ...new Set(
        classes
          .map((c) => c.currentSemesterNumber)
          .filter((n): n is number => n != null)
      ),
    ]
      .sort((a, b) => a - b)
      .map((n) => ({ value: String(n), label: `Semester ${n}` })),
  ];
  const classItemsFor = (sem: string) =>
    classes
      .filter((c) => sem === "all" || String(c.currentSemesterNumber) === sem)
      .map((c) => ({
        value: c.id,
        label:
          c.currentSemesterNumber != null && sem === "all"
            ? `${c.name} (Semester ${c.currentSemesterNumber})`
            : c.name,
      }));
  const bySemester = (opts: PlannedCourseOption[], sem: string) =>
    sem === "all" ? opts : opts.filter((c) => String(c.semesterNumber) === sem);
  const toCourseItems = (opts: PlannedCourseOption[]) =>
    opts.map((c) => ({
      value: c.id,
      label: courseLabel(c),
      keywords: [c.code, c.name],
    }));

  const [exporting, setExporting] = useState(false);

  // Exports ALL rows matching the current filters (fetched server-side,
  // scope-checked), not just the visible page; workbook built client-side
  // with exceljs like the timetable exports.
  async function exportExcel() {
    setExporting(true);
    try {
      const { yearName, rows } = await getRecourseExportRows(selectedYearId, {
        q: table.search,
        class: table.getFilter("class"),
        semester: table.getFilter("semester"),
        course: table.getFilter("course"),
      });
      if (rows.length === 0) {
        toast.error("Nothing to export for these filters.");
        return;
      }
      const { Workbook } = await import("exceljs");
      const workbook = new Workbook();
      const sheet = workbook.addWorksheet("Re-courses");
      sheet.columns = [
        { header: "Student ID", key: "studentNo", width: 14 },
        { header: "Student name", key: "studentName", width: 30 },
        { header: "Current class", key: "homeClass", width: 18 },
        { header: "Re-course class", key: "recourseClass", width: 18 },
        { header: "Semester", key: "semester", width: 12 },
        { header: "Course code", key: "courseCode", width: 14 },
        { header: "Course", key: "courseName", width: 32 },
        { header: "Description", key: "description", width: 40 },
        { header: "Registered on", key: "registeredOn", width: 14 },
      ];
      sheet.getRow(1).font = { bold: true };
      for (const r of rows) {
        sheet.addRow({
          ...r,
          semester: r.semester != null ? `Semester ${r.semester}` : "",
        });
      }
      const buffer = await workbook.xlsx.writeBuffer();
      downloadBlob(
        new Blob([buffer], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        `re-courses-${yearName || "export"}.xlsx`
      );
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Export failed. Please try again."));
    } finally {
      setExporting(false);
    }
  }

  function resetForm() {
    setStudentNo("");
    setStudent(null);
    setNotFound(false);
    setClassId("");
    setSemester("all");
    setCourseId("");
    setDescription("");
  }

  async function onLookup() {
    if (!studentNo.trim()) return;
    setLooking(true);
    setNotFound(false);
    setStudent(null);
    setClassId("");
    setCourseId("");
    try {
      const found = await lookupStudentForRecourse(studentNo);
      setStudent(found);
      setNotFound(!found);
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Lookup failed. Please try again."));
    } finally {
      setLooking(false);
    }
  }

  async function onRegister() {
    if (!student || !selectedYearId) return;
    setSaving(true);
    try {
      await createRecourse({
        studentId: student.id,
        academicYearId: selectedYearId,
        classId,
        courseId,
        description,
      });
      toast.success("Re-course registered.");
      resetForm();
      router.refresh();
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      toast.error(
        ERROR_MESSAGES[code] ??
          getActionErrorMessage(error, "Something went wrong. Please try again.")
      );
    } finally {
      setSaving(false);
    }
  }

  function openEdit(row: RecourseRow) {
    setEditing(row);
    setEditClassId(row.classId);
    setEditCourseId(row.courseId);
    setEditSemester("all");
    setEditDescription(row.description);
  }

  async function onSaveEdit() {
    if (!editing) return;
    setEditSaving(true);
    try {
      await updateRecourse({
        id: editing.id,
        classId: editClassId,
        courseId: editCourseId,
        description: editDescription,
      });
      toast.success("Re-course updated.");
      setEditing(null);
      router.refresh();
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      toast.error(
        ERROR_MESSAGES[code] ??
          getActionErrorMessage(error, "Something went wrong. Please try again.")
      );
    } finally {
      setEditSaving(false);
    }
  }

  async function onDelete(row: RecourseRow) {
    if (
      !window.confirm(
        `Delete the re-course for ${row.studentNo} — ${row.courseName}?`
      )
    )
      return;
    try {
      await deleteRecourse(row.id);
      toast.success("Re-course deleted.");
      router.refresh();
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      toast.error(
        ERROR_MESSAGES[code] ??
          getActionErrorMessage(error, "Something went wrong. Please try again.")
      );
    }
  }

  if (unassigned) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Re-course Registration"
          description="Register students who must re-take a course."
        />
        <Card>
          <CardHeader>
            <CardTitle>No faculties assigned yet</CardTitle>
            <CardDescription>
              Contact the administrator to get faculties assigned to your
              account before you can register re-courses.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const canSubmit =
    !!student && !!selectedYearId && !!classId && !!courseId && !!description.trim();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Re-course Registration"
        description="Register a student to re-take a course, per academic year."
      />

      <Card className="pt-0">
        <CardHeader className="border-b border-primary/10 bg-primary/5 pt-4">
          <CardTitle className="text-primary">New Re-course</CardTitle>
          <CardDescription>
            Find the student, pick the semester and the class they will take
            the re-course in, then choose from that class&apos;s planned
            courses.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <div className="flex flex-col gap-2 sm:max-w-sm">
            <Label htmlFor="recourse-student-no">
              Student ID <span className="text-destructive">*</span>
            </Label>
            <div className="flex gap-2">
              <Input
                id="recourse-student-no"
                value={studentNo}
                onChange={(e) => setStudentNo(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    onLookup();
                  }
                }}
                placeholder="e.g. CMS26-001"
              />
              <Button
                type="button"
                variant="outline"
                onClick={onLookup}
                disabled={looking || !studentNo.trim()}
              >
                {looking ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Search className="size-4" />
                )}
                Find
              </Button>
            </div>
            {notFound && (
              <p className="text-sm text-destructive">
                No student with that ID is available to you.
              </p>
            )}
          </div>

          {student && (
            <>
              <div className="overflow-hidden rounded-lg border border-border">
                <div className="border-b border-border bg-muted/50 px-4 py-2 text-sm font-semibold">
                  Student Information
                </div>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm">
                  <Badge variant="secondary">{student.studentNo}</Badge>
                  <span>
                    <span className="font-semibold">Student:</span>{" "}
                    {student.fullName}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-semibold">Current Class:</span>
                    <Badge variant="secondary">{student.className ?? "—"}</Badge>
                  </span>
                </div>
              </div>

              <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <Label>
                      Academic Year <span className="text-destructive">*</span>
                    </Label>
                    <SearchableSelect
                      value={selectedYearId}
                      onValueChange={(v) => table.setFilter("year", v)}
                      items={yearItems}
                      placeholder="Select an academic year"
                      searchPlaceholder="Search academic years…"
                      className="w-full"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label>
                      Semester <span className="text-destructive">*</span>
                    </Label>
                    <SearchableSelect
                      value={semester}
                      onValueChange={(v) => {
                        setSemester(v);
                        setClassId("");
                        setCourseId("");
                      }}
                      items={semesterItems}
                      placeholder="Select a semester"
                      searchPlaceholder="Search semesters…"
                      className="w-full"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-4 md:border-l md:border-border md:pl-8">
                  <div className="flex flex-col gap-2">
                    <Label>
                      Re-course Class <span className="text-destructive">*</span>
                    </Label>
                    <SearchableSelect
                      value={classId}
                      onValueChange={(v) => {
                        setClassId(v);
                        setCourseId("");
                      }}
                      items={classItemsFor(semester)}
                      placeholder="Select the class for the re-course"
                      searchPlaceholder="Search classes…"
                      emptyMessage="No classes in this semester."
                      className="w-full"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label>
                      Course <span className="text-destructive">*</span>
                    </Label>
                    {!classId ? (
                      <p className="flex h-9 items-center text-sm text-muted-foreground">
                        Select a class to load its planned courses.
                      </p>
                    ) : loadingCourses ? (
                      <p className="flex h-9 items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="size-4 animate-spin" />
                        Loading the class&apos;s planned courses…
                      </p>
                    ) : courseOptions.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        This class has no planned courses left to register for
                        this student in this academic year.
                      </p>
                    ) : (
                      <SearchableSelect
                        value={courseId}
                        onValueChange={setCourseId}
                        items={toCourseItems(bySemester(courseOptions, semester))}
                        placeholder="Select a course (from the planned courses)"
                        searchPlaceholder="Search courses…"
                        emptyMessage="No planned courses in this semester."
                        className="w-full"
                      />
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <Label htmlFor="recourse-description">
                  Description (why it became a re-course){" "}
                  <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  id="recourse-description"
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Failed the final exam"
                />
              </div>

              <div className="flex justify-end gap-3 border-t border-border pt-4">
                <Button type="button" variant="outline" onClick={resetForm}>
                  Clear Form
                </Button>
                <Button onClick={onRegister} disabled={!canSubmit || saving}>
                  {saving && <Loader2 className="size-4 animate-spin" />}
                  Register Re-course
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-3">
        <TableSearchInput
          value={table.search}
          onChange={table.setSearch}
          placeholder="Search by student ID or name…"
          className="w-full sm:w-72"
        />
        <div className="w-56">
          <SearchableSelect
            value={selectedYearId}
            onValueChange={(v) => table.setFilter("year", v)}
            items={yearItems}
            placeholder="Academic year"
            searchPlaceholder="Search academic years…"
            className="w-full"
          />
        </div>
        <div className="w-44">
          <SearchableSelect
            value={table.getFilter("semester")}
            onValueChange={(v) =>
              // A new semester invalidates the picked class filter.
              table.setFilters({ semester: v === "all" ? "" : v, class: "" })
            }
            items={semesterItems}
            placeholder="All semesters"
            searchPlaceholder="Search semesters…"
            className="w-full"
          />
        </div>
        <div className="w-56">
          <SearchableSelect
            value={table.getFilter("class")}
            onValueChange={(v) => table.setFilter("class", v === "all" ? "" : v)}
            items={[
              { value: "all", label: "All classes" },
              ...classItemsFor(table.getFilter("semester") || "all"),
            ]}
            placeholder="All classes"
            searchPlaceholder="Search classes…"
            className="w-full"
          />
        </div>
        <div className="w-64">
          <SearchableSelect
            value={table.getFilter("course")}
            onValueChange={(v) => table.setFilter("course", v === "all" ? "" : v)}
            items={[
              { value: "all", label: "All courses" },
              ...filterCourses.map((c) => ({
                value: c.id,
                label: `${c.code} — ${c.name}`,
                keywords: [c.code, c.name],
              })),
            ]}
            placeholder="All courses"
            searchPlaceholder="Search courses…"
            className="w-full"
          />
        </div>
        {(table.getFilter("semester") ||
          table.getFilter("class") ||
          table.getFilter("course")) && (
          <Button
            type="button"
            variant="ghost"
            onClick={() =>
              table.setFilters({ semester: "", class: "", course: "" })
            }
          >
            Clear filters
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          className="sm:ml-auto"
          onClick={exportExcel}
          disabled={exporting || total === 0}
        >
          {exporting ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <FileSpreadsheet className="size-4" />
          )}
          Export Excel
        </Button>
      </div>

      <div className="rounded-lg border border-border">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              <TableHead>Student</TableHead>
              <TableHead>Class</TableHead>
              <TableHead>Course</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Registered</TableHead>
              <TableHead className="w-24 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {registrations.map((row, i) => (
              <TableRow
                key={row.id}
                className={i % 2 === 1 ? "bg-muted/30" : undefined}
              >
                <TableCell className="font-medium">
                  {row.studentNo}
                  <p className="text-xs font-normal text-muted-foreground">
                    {row.studentName}
                  </p>
                </TableCell>
                <TableCell>{row.className}</TableCell>
                <TableCell>
                  {row.courseCode} — {row.courseName}
                </TableCell>
                <TableCell className="max-w-xs text-muted-foreground">
                  {row.description}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {row.createdAt.toLocaleDateString()}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label="Edit re-course"
                    onClick={() => openEdit(row)}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label="Delete re-course"
                    onClick={() => onDelete(row)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {registrations.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="text-center text-muted-foreground"
                >
                  No re-courses registered for this academic year.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        <TablePagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={table.setPage}
          onPageSizeChange={table.setPageSize}
        />
      </div>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit re-course</DialogTitle>
            <DialogDescription>
              {editing?.studentNo} — {editing?.studentName}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label>Semester</Label>
              <SearchableSelect
                value={editSemester}
                onValueChange={(v) => {
                  setEditSemester(v);
                  setEditClassId("");
                  setEditCourseId("");
                }}
                items={semesterItems}
                placeholder="Select a semester"
                searchPlaceholder="Search semesters…"
                className="w-full"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>Re-course class</Label>
              <SearchableSelect
                value={editClassId}
                onValueChange={(v) => {
                  setEditClassId(v);
                  setEditCourseId("");
                }}
                items={classItemsFor(editSemester)}
                placeholder="Select a class"
                searchPlaceholder="Search classes…"
                emptyMessage="No classes in this semester."
                className="w-full"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>Course</Label>
              {loadingEditCourses ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  Loading planned courses…
                </p>
              ) : (
                <SearchableSelect
                  value={editCourseId}
                  onValueChange={setEditCourseId}
                  items={toCourseItems(bySemester(editCourseOptions, editSemester))}
                  placeholder="Select a course"
                  searchPlaceholder="Search courses…"
                  emptyMessage="No planned courses available."
                  className="w-full"
                />
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="recourse-edit-description">Description</Label>
              <Textarea
                id="recourse-edit-description"
                rows={3}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
              />
            </div>
            <Button
              onClick={onSaveEdit}
              disabled={
                editSaving ||
                !editClassId ||
                !editCourseId ||
                !editDescription.trim()
              }
            >
              {editSaving && <Loader2 className="size-4 animate-spin" />}
              Save changes
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
