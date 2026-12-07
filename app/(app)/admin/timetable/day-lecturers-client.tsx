"use client";

import { useMemo, useState } from "react";
import type { DayOfWeek } from "@prisma/client";
import { Search, FileSpreadsheet, Loader2 } from "lucide-react";
import { downloadBlob } from "@/lib/download";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { useUrlTableState } from "@/lib/use-url-table-state";
import { DAY_LABELS, ALL_DAYS_ORDER } from "@/lib/timetable-days";
import { formatTimeRange12h } from "@/lib/time-format";
import type { SlotRow, TimetablePanelData } from "./queries";

// "Lecturers" tab: who is teaching on a given day. Built from the SAME
// already-scoped `slots` the other tabs use (dean scope + the shared
// class / semester level / study mode URL filters are applied at the DB
// layer), so nothing here can show a session the caller may not see.
// Day and the lecturer-name search are local to this tab.
//
// Class, Semester and Mode share the Timetable tab's URL filter keys
// (classId / semesterLevel / studyMode) on purpose, so a filter set on
// one tab is the same filter on the other.
export function DayLecturersClient({
  slots,
  classes,
  today,
}: {
  slots: SlotRow[];
  classes: TimetablePanelData["classes"];
  today: DayOfWeek;
}) {
  const table = useUrlTableState();
  const [day, setDay] = useState<string>(today);
  const [name, setName] = useState("");

  const classId = table.getFilter("classId");
  const semesterLevel = table.getFilter("semesterLevel");
  const studyMode = table.getFilter("studyMode");

  const dayItems = [
    { value: "all", label: "All days" },
    ...ALL_DAYS_ORDER.map((d) => ({ value: d, label: DAY_LABELS[d] })),
  ];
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
  const modeItems = [
    { value: "all", label: "All modes" },
    { value: "FT", label: "Full-time (FT)" },
    { value: "PT", label: "Part-time (PT)" },
  ];
  const classItems = [
    { value: "all", label: "All classes" },
    ...classes
      .filter(
        (c) =>
          (!semesterLevel || String(c.currentSemesterNumber) === semesterLevel) &&
          (!studyMode || c.studyMode === studyMode)
      )
      .map((c) => ({ value: c.id, label: c.name })),
  ];

  const groups = useMemo(() => {
    const q = name.trim().toLowerCase();
    const filtered = slots.filter(
      (s) =>
        (day === "all" || s.dayOfWeek === day) &&
        (!q || s.assignment.lecturer.fullName.toLowerCase().includes(q))
    );
    const byLecturer = new Map<string, SlotRow[]>();
    for (const s of filtered) {
      const list = byLecturer.get(s.assignment.lecturerId) ?? [];
      list.push(s);
      byLecturer.set(s.assignment.lecturerId, list);
    }
    const dayKey = (d: DayOfWeek) => ALL_DAYS_ORDER.indexOf(d);
    return [...byLecturer.values()]
      .map((rows) =>
        [...rows].sort(
          (a, b) =>
            dayKey(a.dayOfWeek) - dayKey(b.dayOfWeek) ||
            a.startTime.localeCompare(b.startTime)
        )
      )
      .sort((a, b) =>
        a[0].assignment.lecturer.fullName.localeCompare(
          b[0].assignment.lecturer.fullName
        )
      );
  }, [slots, day, name]);

  const sessionCount = groups.reduce((n, g) => n + g.length, 0);
  const [exporting, setExporting] = useState(false);

  // Exports exactly what is on screen (the current filtered rows), built
  // entirely client-side with exceljs — same approach as the workload
  // preview export (see lib/download.ts).
  async function exportExcel() {
    setExporting(true);
    try {
      const { Workbook } = await import("exceljs");
      const workbook = new Workbook();
      const sheet = workbook.addWorksheet("Lecturers");
      sheet.columns = [
        { header: "Lecturer", key: "lecturer", width: 28 },
        { header: "Day", key: "day", width: 12 },
        { header: "Time", key: "time", width: 20 },
        { header: "Course", key: "course", width: 32 },
        { header: "Course code", key: "code", width: 14 },
        { header: "Class", key: "class", width: 18 },
        { header: "Semester", key: "semester", width: 12 },
        { header: "Mode", key: "mode", width: 8 },
        { header: "Room", key: "room", width: 22 },
      ];
      sheet.getRow(1).font = { bold: true };
      for (const rows of groups) {
        for (const s of rows) {
          sheet.addRow({
            lecturer: s.assignment.lecturer.fullName,
            day: DAY_LABELS[s.dayOfWeek],
            time: formatTimeRange12h(s.startTime, s.endTime),
            course: s.assignment.course.name,
            code: s.assignment.course.code,
            class: s.assignment.class.name,
            semester:
              s.assignment.class.currentSemesterNumber != null
                ? `Semester ${s.assignment.class.currentSemesterNumber}`
                : "",
            mode: s.assignment.class.studyMode ?? "",
            room: s.room.campus
              ? `${s.room.name} · ${s.room.campus.name}`
              : s.room.name,
          });
        }
      }
      const buffer = await workbook.xlsx.writeBuffer();
      downloadBlob(
        new Blob([buffer], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        `lecturers-${day === "all" ? "all-days" : day.toLowerCase()}.xlsx`
      );
    } finally {
      setExporting(false);
    }
  }
  const hasFilters =
    day !== today || !!name || !!classId || !!semesterLevel || !!studyMode;

  function clearAll() {
    setDay(today);
    setName("");
    table.setFilters({ classId: "", semesterLevel: "", studyMode: "" });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Search lecturer name…"
            className="pl-8"
          />
        </div>
        <div className="w-44">
          <SearchableSelect
            value={day}
            onValueChange={setDay}
            items={dayItems}
            placeholder="Day"
            searchPlaceholder="Search days…"
            className="w-full"
          />
        </div>
        <div className="w-44">
          <SearchableSelect
            value={semesterLevel}
            onValueChange={(v) =>
              // A new semester can invalidate the picked class.
              table.setFilters({
                semesterLevel: v === "all" ? "" : v,
                classId: "",
              })
            }
            items={semesterItems}
            placeholder="All semesters"
            searchPlaceholder="Search semesters…"
            className="w-full"
          />
        </div>
        <div className="w-44">
          <SearchableSelect
            value={studyMode}
            onValueChange={(v) =>
              table.setFilters({
                studyMode: v === "all" ? "" : v,
                classId: "",
              })
            }
            items={modeItems}
            placeholder="All modes"
            searchPlaceholder="Search modes…"
            className="w-full"
          />
        </div>
        <div className="w-52">
          <SearchableSelect
            value={classId}
            onValueChange={(v) => table.setFilter("classId", v === "all" ? "" : v)}
            items={classItems}
            placeholder="All classes"
            searchPlaceholder="Search classes…"
            emptyMessage="No classes match."
            className="w-full"
          />
        </div>
        {hasFilters && (
          <Button type="button" variant="ghost" onClick={clearAll}>
            Clear filters
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          className="sm:ml-auto"
          onClick={exportExcel}
          disabled={exporting || sessionCount === 0}
        >
          {exporting ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <FileSpreadsheet className="size-4" />
          )}
          Export Excel
        </Button>
      </div>

      <p className="text-sm text-muted-foreground">
        {groups.length} lecturer{groups.length === 1 ? "" : "s"} ·{" "}
        {sessionCount} session{sessionCount === 1 ? "" : "s"}
        {day !== "all" && ` on ${DAY_LABELS[day as DayOfWeek]}`}
      </p>

      <div className="rounded-lg border border-border">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              <TableHead>Lecturer</TableHead>
              {day === "all" && <TableHead>Day</TableHead>}
              <TableHead>Time</TableHead>
              <TableHead>Course</TableHead>
              <TableHead>Class</TableHead>
              <TableHead>Semester</TableHead>
              <TableHead>Mode</TableHead>
              <TableHead>Room</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.flatMap((rows, gi) =>
              rows.map((s, i) => (
                <TableRow
                  key={s.id}
                  className={
                    i === 0 && gi > 0 ? "border-t-2 border-border" : undefined
                  }
                >
                  {i === 0 && (
                    <TableCell
                      rowSpan={rows.length}
                      className="align-top font-medium"
                    >
                      {s.assignment.lecturer.fullName}
                      <p className="text-xs font-normal text-muted-foreground">
                        {rows.length} session{rows.length === 1 ? "" : "s"}
                      </p>
                    </TableCell>
                  )}
                  {day === "all" && (
                    <TableCell className="text-muted-foreground">
                      {DAY_LABELS[s.dayOfWeek]}
                    </TableCell>
                  )}
                  <TableCell className="whitespace-nowrap">
                    {formatTimeRange12h(s.startTime, s.endTime)}
                  </TableCell>
                  <TableCell>
                    {s.assignment.course.name}
                    <p className="text-xs text-muted-foreground">
                      {s.assignment.course.code}
                    </p>
                  </TableCell>
                  <TableCell>{s.assignment.class.name}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {s.assignment.class.currentSemesterNumber != null
                      ? `Semester ${s.assignment.class.currentSemesterNumber}`
                      : "—"}
                  </TableCell>
                  <TableCell>
                    {s.assignment.class.studyMode ? (
                      <Badge variant="secondary">
                        {s.assignment.class.studyMode}
                      </Badge>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {s.room.name}
                    {s.room.campus ? ` · ${s.room.campus.name}` : ""}
                  </TableCell>
                </TableRow>
              ))
            )}
            {groups.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={day === "all" ? 8 : 7}
                  className="text-center text-muted-foreground"
                >
                  No lecturers are teaching with these filters.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
