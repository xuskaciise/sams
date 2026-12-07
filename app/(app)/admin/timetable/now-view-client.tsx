"use client";

import { useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import {
  CalendarX2,
  CalendarCheck2,
  CalendarClock,
  Download,
  Loader2,
  Printer,
  RotateCcw,
  ArrowRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  ScheduleGrid,
  type ScheduleGridSession,
} from "@/components/timetable/schedule-grid";
import { getActionErrorMessage } from "@/lib/action-error";
import { assignCourseColors } from "@/lib/course-colors";
import { downloadBase64 } from "@/lib/download";
import { useUrlTableState } from "@/lib/use-url-table-state";
import { useVisibleInterval } from "@/lib/use-visible-interval";
import { DAY_LABELS, ALL_DAYS_ORDER } from "@/lib/timetable-days";
import { formatTime12h, formatTimeRange12h } from "@/lib/time-format";
import { formatClassLabel } from "@/lib/class-label";
import { exportTimetable, getNowSnapshot, type NowSnapshot } from "./actions";
import { buildNowGrids } from "./now-grid";
import { ALL_SEMESTERS_VALUE } from "./constants";
import type { NowViewData } from "./panel";
import type { TimetablePanelData, SlotRow } from "./queries";

const ALL_VALUE = "";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// Native-print stylesheet for the Timetable Report. Scoped to
// `.timetable-print-root` so it never affects printing any other page:
// the classic "hide everything, then reveal only this subtree" trick lets
// us drop the app shell (sidebar / top bar / page header) without touching
// the shared layout components. `print-color-adjust: exact` keeps the
// grid's backgrounds and accent colours (browsers strip them by default);
// `@page` sets landscape + sane margins for the grid's width. Whatever
// filters/grouping are on screen are already reflected in the rendered
// grid, so print just captures the current DOM — same "follows the
// current filter state" principle as the Excel export.
const PRINT_CSS = `
@page { size: A4 landscape; margin: 12mm; }

@media print {
  body * { visibility: hidden !important; }
  .timetable-print-root, .timetable-print-root * { visibility: visible !important; }
  .timetable-print-root {
    position: absolute !important;
    top: 0 !important;
    left: 0 !important;
    width: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
  }

  .timetable-print-root .print-hide { display: none !important; }

  .timetable-print-root, .timetable-print-root * {
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }

  /* The grid scrolls inside a fixed box on screen — show it whole on paper. */
  .timetable-print-root .overflow-x-auto { overflow: visible !important; }

  /* Keep each class section's heading with its grid; avoid mid-section breaks. */
  .timetable-print-root section { break-inside: avoid; }
  .timetable-print-root h3 { break-after: avoid; }
}
`;

type ShiftOption = TimetablePanelData["shifts"][number];
type ClassOption = TimetablePanelData["classes"][number];

// Whether a class survives the CURRENT Semester Level / Study Mode
// narrowing — the single source of truth for both what the Class dropdown
// OFFERS and whether an already-selected class is now stale. An empty
// string for either means "not narrowing by that dimension" (requirement
// 3: with neither set, every class matches). `semesterLevel` is compared
// as a string since that's what the URL filter/raw <Select> value is —
// String(null) never equals a numeric string, so a class with no level
// set is correctly excluded once a specific level is picked, same as the
// server-side buildTimetableWhere exact-match behavior.
function classMatchesNarrowing(
  cls: ClassOption | undefined,
  semesterLevel: string,
  studyMode: string
): boolean {
  if (!cls) return false;
  if (semesterLevel && String(cls.currentSemesterNumber) !== semesterLevel) return false;
  if (studyMode && cls.studyMode !== studyMode) return false;
  return true;
}

function ShiftButton({
  shift,
  selected,
  onClick,
}: {
  shift: ShiftOption;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant={selected ? "default" : "ghost"}
      onClick={onClick}
      className="h-auto flex-col items-start gap-0 px-3 py-1.5"
    >
      <span>{shift.name}</span>
      <span className={selected ? "text-[10px] opacity-80" : "text-[10px] text-muted-foreground"}>
        {formatTimeRange12h(shift.startTime, shift.endTime)}
      </span>
    </Button>
  );
}

export function NowViewClient({
  nowView,
  classes,
  lecturers,
  rooms,
  campuses,
  shifts,
  semesters,
  onEdit,
  onDelete,
  onGoToShifts,
}: {
  nowView: NowViewData;
  classes: TimetablePanelData["classes"];
  lecturers: TimetablePanelData["lecturers"];
  rooms: TimetablePanelData["rooms"];
  campuses: TimetablePanelData["campuses"];
  shifts: TimetablePanelData["shifts"];
  semesters: TimetablePanelData["semesters"];
  onEdit?: (slot: SlotRow) => void;
  onDelete?: (slot: SlotRow) => void;
  onGoToShifts?: () => void;
}) {
  const table = useUrlTableState();
  const [exporting, setExporting] = useState(false);

  const quick = nowView.quick;
  const dayFilterValue = table.getFilter("dayOfWeek");
  const classIdFilter = table.getFilter("classId");
  const lecturerIdFilter = table.getFilter("lecturerId");
  const roomIdFilter = table.getFilter("roomId");
  const campusIdFilter = table.getFilter("campusId");
  const semesterIdFilter = table.getFilter("semesterId");
  const semesterLevelFilter = table.getFilter("semesterLevel");
  const studyModeFilter = table.getFilter("studyMode");

  // ── Live 60s auto-refresh (only in "now" mode) ─────────────────────────
  // The server component gives us a snapshot at page-load / filter-change
  // time; this keeps the NOW/upcoming split current without a reload. Only
  // "now" (no explicit Day) is a live view — a Shift / Full week / Day pick
  // is a static list. `getNowSnapshot` re-runs the SAME scoped query +
  // classifyForNow the server did. Paused while the tab is hidden (see
  // useVisibleInterval).
  const isLiveMode = quick === "now" && !dayFilterValue;
  const [live, setLive] = useState<NowSnapshot | null>(null);
  // Drop the live overlay whenever the server re-renders (new filters/data)
  // so we snap back to the fresh SSR snapshot, not a stale poll result.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- resetting derived overlay state on a genuine prop change is the intent here
  useEffect(() => setLive(null), [nowView]);

  useVisibleInterval(() => {
    if (!isLiveMode) return;
    void (async () => {
      try {
        setLive(
          await getNowSnapshot({
            classId: classIdFilter || undefined,
            lecturerId: lecturerIdFilter || undefined,
            roomId: roomIdFilter || undefined,
            campusId: campusIdFilter || undefined,
            semesterId: semesterIdFilter || undefined,
            semesterLevel: semesterLevelFilter ? Number(semesterLevelFilter) : undefined,
            studyMode: studyModeFilter === "FT" || studyModeFilter === "PT" ? studyModeFilter : undefined,
          })
        );
      } catch {
        /* keep showing the last-good data */
      }
    })();
  }, 60_000);

  const viewInProgress = live?.inProgress ?? nowView.inProgress;
  const viewSessions = live ? live.next : nowView.sessions;
  const viewDay = live?.day ?? nowView.day;
  const viewTime = live?.time ?? nowView.time;

  // Only offer shifts relevant to what's being viewed: a class filter
  // narrows the buttons to that class's own studyMode (a class with no
  // studyMode set yet has no restriction, same fallback this app already
  // uses everywhere else studyMode gates something — every shift is
  // offered); the Study Mode filter narrows them the same way when no
  // specific class is picked. With neither set, every active shift is
  // offered, grouped by studyMode so it's clear which is which.
  const selectedClass = classIdFilter ? classes.find((c) => c.id === classIdFilter) : undefined;
  const selectedStudyMode =
    selectedClass?.studyMode ??
    (studyModeFilter === "FT" || studyModeFilter === "PT" ? studyModeFilter : null);
  const relevantShifts = selectedStudyMode
    ? shifts.filter((s) => s.studyMode === selectedStudyMode)
    : shifts;

  // Semester Level and Study Mode both narrow which CLASSES the Class
  // filter itself offers (either, both, or neither — requirement 3: with
  // neither set, every class is offered as before) — same progressive-
  // narrowing convention as Campus narrowing Room's options.
  const classesForFilter = classes.filter((c) =>
    classMatchesNarrowing(c, semesterLevelFilter, studyModeFilter)
  );
  const ftShifts = relevantShifts.filter((s) => s.studyMode === "FT");
  const ptShifts = relevantShifts.filter((s) => s.studyMode === "PT");
  const showGrouped = !selectedStudyMode && ftShifts.length > 0 && ptShifts.length > 0;

  // A large university may have identically-named rooms across campuses —
  // narrowing the Room filter's own options to the selected Campus is the
  // same progressive-narrowing convention used everywhere else a
  // Room/Campus pair is picked in this app.
  const roomsForFilter = campusIdFilter ? rooms.filter((r) => r.campusId === campusIdFilter) : rooms;

  function resetFilters() {
    for (const key of [
      "classId",
      "lecturerId",
      "roomId",
      "campusId",
      "semesterLevel",
      "studyMode",
      "dayOfWeek",
    ]) {
      table.setFilter(key, "");
    }
  }

  // Picking "Now" always means "live, today" — clear any explicit Day
  // filter in the SAME navigation (setFilters, not two setFilter calls;
  // see its own comment in use-url-table-state.ts for why two sequential
  // calls would silently drop one of the two updates).
  function selectNow() {
    table.setFilters({ quick: "now", dayOfWeek: "" });
  }

  // Picking a day always means "show that day's sessions" — if "Now" was
  // active, flip it to "full" atomically in the same navigation so the
  // result isn't fighting "now"'s live/today-only semantics (a Shift
  // selection is left as-is; it composes with whichever day ends up
  // selected, see resolveNowView).
  function selectDay(value: string | null) {
    const day = !value || value === ALL_VALUE ? "" : value;
    if (quick === "now") {
      table.setFilters({ dayOfWeek: day, quick: "full" });
    } else {
      table.setFilter("dayOfWeek", day);
    }
  }

  // Semester Level and Study Mode both narrow the Class dropdown's own
  // options (see classMatchesNarrowing above); changing either one means
  // an already-selected Class can fall outside the newly-narrowed set
  // (e.g. it was an FT class and PT was just picked). When that happens
  // the stale classId is cleared in the SAME navigation via setFilters —
  // not two sequential setFilter calls, which would silently clobber each
  // other (see use-url-table-state.ts's own comment on this, and the
  // Weekly Grid campus-narrows-room attempt this app already reverted
  // once for exactly that reason) — rather than leaving an invalid
  // selection applied.
  function selectSemesterLevel(value: string | null) {
    const newLevel = !value || value === ALL_VALUE ? "" : value;
    const updates: Record<string, string> = { semesterLevel: newLevel };
    if (
      classIdFilter &&
      !classMatchesNarrowing(classes.find((c) => c.id === classIdFilter), newLevel, studyModeFilter)
    ) {
      updates.classId = "";
    }
    table.setFilters(updates);
  }

  function selectStudyMode(value: string | null) {
    const newMode = !value || value === ALL_VALUE ? "" : value;
    const updates: Record<string, string> = { studyMode: newMode };
    if (
      classIdFilter &&
      !classMatchesNarrowing(classes.find((c) => c.id === classIdFilter), semesterLevelFilter, newMode)
    ) {
      updates.classId = "";
    }
    table.setFilters(updates);
  }

  // Native browser print — no server round-trip, no PDF generation. The
  // print stylesheet (PRINT_CSS) hides the chrome and preserves the grid;
  // whatever's currently rendered (filters, Semester Level per-class
  // sections, Day, etc.) is exactly what prints.
  function handlePrint() {
    window.print();
  }

  async function handleExport() {
    setExporting(true);
    try {
      const { base64, fileName } = await exportTimetable({
        quick,
        dayOfWeek: dayFilterValue ? (dayFilterValue as never) : undefined,
        classId: table.getFilter("classId") || undefined,
        lecturerId: table.getFilter("lecturerId") || undefined,
        roomId: table.getFilter("roomId") || undefined,
        campusId: table.getFilter("campusId") || undefined,
        semesterId: semesterIdFilter || undefined,
        semesterLevel: semesterLevelFilter ? Number(semesterLevelFilter) : undefined,
        studyMode: studyModeFilter === "FT" || studyModeFilter === "PT" ? studyModeFilter : undefined,
      });
      downloadBase64(base64, fileName, XLSX_MIME);
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not export the timetable."));
    } finally {
      setExporting(false);
    }
  }

  const headerLabel =
    viewDay === null
      ? "All days"
      : nowView.activeShift
        ? `${DAY_LABELS[viewDay]} · ${nowView.activeShift.name} (${formatTimeRange12h(nowView.activeShift.startTime, nowView.activeShift.endTime)})`
        : quick === "now"
          ? `${DAY_LABELS[viewDay]} · ${formatTime12h(viewTime)}`
          : DAY_LABELS[viewDay];

  const totalCount = viewInProgress.length + viewSessions.length;

  // The GRID: sessions laid out in Shift-rows x Day-columns, read-only.
  // Normally one grid per structure group (studyMode + FT period); when a
  // Semester Level filter is active the grid instead renders one
  // clearly-headed section PER CLASS (see now-grid.ts's "class" grouping).
  const groupByClass = !!semesterLevelFilter;
  const allSlots: SlotRow[] = [...viewInProgress, ...viewSessions];
  const slotById = new Map(allSlots.map((s) => [s.id, s]));
  const statusById = new Map<string, "NOW" | "NEXT">();
  for (const s of viewInProgress) statusById.set(s.id, "NOW");
  if (quick === "now") for (const s of viewSessions) statusById.set(s.id, "NEXT");

  const gridGroups = buildNowGrids(allSlots, shifts, viewDay, groupByClass ? "class" : "structure");

  // One consistent color per COURSE across every class/section currently
  // shown — the SAME scheme + palette (lib/course-colors.ts) the Excel/PDF
  // exports use, so the on-screen grid, the print output, and the exported
  // files all match. Assigned from the full set of course names currently
  // in view: filtering changes which courses appear, never which color a
  // given course gets (assignCourseColors is deterministic + alphabetical).
  const courseColors = assignCourseColors(allSlots.map((s) => s.assignment.course.name));
  const legendEntries = [...courseColors.values()].sort((a, b) => a.label.localeCompare(b.label));

  // The class name is shown in EVERY session cell (course name, then class
  // name, then lecturer — all permanently visible), not just when a grid
  // combines multiple classes.
  function toGridSessions(
    groupSessions: ReturnType<typeof buildNowGrids>[number]["sessions"]
  ): ScheduleGridSession[] {
    return groupSessions.map((s) => {
      const color = courseColors.get(s.courseName);
      return {
        id: s.id,
        assignmentId: slotById.get(s.id)?.assignment.id ?? "",
        courseName: s.courseName,
        lecturerName: s.lecturerName,
        className: s.className,
        roomLabel: s.roomLabel,
        dayOfWeek: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
        crossPeriodOverride: s.crossPeriodOverride,
        status: statusById.get(s.id),
        courseColor: color?.hex,
        courseTextColor: color?.textColor,
      };
    });
  }

  return (
    <div className="timetable-print-root flex flex-col gap-4">
      <style>{PRINT_CSS}</style>
      <div className="print-hide flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/30 p-1">
          <Button
            type="button"
            size="sm"
            variant={quick === "now" ? "default" : "ghost"}
            onClick={selectNow}
          >
            Now
          </Button>

          {showGrouped ? (
            <>
              <span className="ml-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                FT
              </span>
              {ftShifts.map((shift) => (
                <ShiftButton
                  key={shift.id}
                  shift={shift}
                  selected={quick === shift.id}
                  onClick={() => table.setFilter("quick", shift.id)}
                />
              ))}
              <span className="ml-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                PT
              </span>
              {ptShifts.map((shift) => (
                <ShiftButton
                  key={shift.id}
                  shift={shift}
                  selected={quick === shift.id}
                  onClick={() => table.setFilter("quick", shift.id)}
                />
              ))}
            </>
          ) : (
            relevantShifts.map((shift) => (
              <ShiftButton
                key={shift.id}
                shift={shift}
                selected={quick === shift.id}
                onClick={() => table.setFilter("quick", shift.id)}
              />
            ))
          )}

          <Button
            type="button"
            size="sm"
            variant={quick === "full" ? "default" : "ghost"}
            onClick={() => table.setFilter("quick", "full")}
          >
            Full week
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={handlePrint}>
            <Printer className="size-4" />
            Print
          </Button>
          <Button type="button" variant="outline" onClick={handleExport} disabled={exporting}>
            {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            Export Excel
          </Button>
        </div>
      </div>

      {shifts.length === 0 && (
        <div className="print-hide flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border bg-muted/20 p-3 text-sm text-muted-foreground">
          <CalendarClock className="size-4 shrink-0" />
          <span>
            No shift templates have been created yet — add one to get quick shift-based filters here.
          </span>
          {onGoToShifts && (
            <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={onGoToShifts}>
              Go to Shifts <ArrowRight className="size-3.5" />
            </Button>
          )}
        </div>
      )}

      <div className="print-hide flex flex-wrap items-center gap-2">
        {/* Semester Level and Study Mode come first — they narrow Class's
            own options (see classMatchesNarrowing above), so this visual
            order matches that dependency: Semester Level, Study Mode,
            Class, then the remaining filters unchanged. */}
        <div className="w-40">
          <Select value={semesterLevelFilter || ALL_VALUE} onValueChange={selectSemesterLevel}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Semester Level" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>All levels</SelectItem>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  Semester {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="w-36">
          <Select value={studyModeFilter || ALL_VALUE} onValueChange={selectStudyMode}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Study Mode" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>All study modes</SelectItem>
              <SelectItem value="FT">Fulltime</SelectItem>
              <SelectItem value="PT">Parttime</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="w-44">
          <SearchableSelect
            value={table.getFilter("classId") || ALL_VALUE}
            onValueChange={(value) => table.setFilter("classId", value)}
            items={[
              { value: ALL_VALUE, label: "All classes" },
              ...classesForFilter.map((c) => ({ value: c.id, label: formatClassLabel(c) })),
            ]}
            placeholder="Class"
            searchPlaceholder="Search classes…"
            className="w-full"
          />
        </div>
        <div className="w-44">
          <SearchableSelect
            value={table.getFilter("lecturerId") || ALL_VALUE}
            onValueChange={(value) => table.setFilter("lecturerId", value)}
            items={[
              { value: ALL_VALUE, label: "All lecturers" },
              ...lecturers.map((l) => ({ value: l.id, label: l.fullName })),
            ]}
            placeholder="Lecturer"
            searchPlaceholder="Search lecturers…"
            className="w-full"
          />
        </div>
        <div className="w-52">
          <SearchableSelect
            value={table.getFilter("roomId") || ALL_VALUE}
            onValueChange={(value) => table.setFilter("roomId", value)}
            items={[
              { value: ALL_VALUE, label: "All rooms" },
              ...roomsForFilter.map((r) => ({
                value: r.id,
                label: `${r.name} — ${r.campus.name}`,
                keywords: [r.campus.name],
              })),
            ]}
            placeholder="Room"
            searchPlaceholder="Search rooms…"
            className="w-full"
          />
        </div>
        <div className="w-44">
          <SearchableSelect
            value={campusIdFilter || ALL_VALUE}
            onValueChange={(value) => table.setFilter("campusId", value)}
            items={[
              { value: ALL_VALUE, label: "All campuses" },
              ...campuses.map((c) => ({ value: c.id, label: c.name })),
            ]}
            placeholder="Campus"
            searchPlaceholder="Search campuses…"
            className="w-full"
          />
        </div>
        <div className="w-52">
          <SearchableSelect
            value={semesterIdFilter || ALL_SEMESTERS_VALUE}
            onValueChange={(value) => table.setFilter("semesterId", value)}
            items={[
              { value: ALL_SEMESTERS_VALUE, label: "All semesters" },
              ...semesters.map((s) => ({
                value: s.id,
                label: `${s.name} (${s.academicYear.name})${s.isActive ? " — active" : ""}`,
              })),
            ]}
            placeholder="Semester"
            searchPlaceholder="Search semesters…"
            className="w-full"
          />
        </div>
        <div className="w-36">
          <Select value={dayFilterValue || ALL_VALUE} onValueChange={selectDay}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Day" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>All days</SelectItem>
              {ALL_DAYS_ORDER.map((d) => (
                <SelectItem key={d} value={d}>
                  {DAY_LABELS[d]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={resetFilters}>
          <RotateCcw className="size-3.5" />
          Reset Filters
        </Button>
      </div>

      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        {isLiveMode && (
          <span className="print-hide size-2 rounded-full bg-green-500" aria-hidden />
        )}
        <span>
          {headerLabel}
          {totalCount > 0 &&
            ` — showing ${viewInProgress.length > 0 ? `${viewInProgress.length} in progress, ` : ""}${viewSessions.length} ${quick === "now" ? "upcoming" : "session" + (viewSessions.length === 1 ? "" : "s")}`}
          {isLiveMode && <span className="print-hide ml-1 opacity-70">· updates every 60s</span>}
        </span>
      </div>

      {legendEntries.length > 0 && totalCount > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Courses
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
            {legendEntries.map((c) => (
              <span key={c.key} className="flex items-center gap-1.5">
                <span
                  className="inline-block size-3 shrink-0 rounded-[3px] border border-border"
                  style={{ backgroundColor: c.hex }}
                  aria-hidden
                />
                <span className="text-foreground">{c.label}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {totalCount === 0 ? (
        quick === "now" && !dayFilterValue ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-border bg-card py-16 text-muted-foreground">
            <CalendarCheck2 className="size-6" />
            <p className="text-sm">Nothing else scheduled today.</p>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-border bg-card py-16 text-muted-foreground">
            <CalendarX2 className="size-6" />
            <p className="text-sm">No sessions match your filters.</p>
          </div>
        )
      ) : (
        <div className="flex flex-col gap-6">
          {gridGroups.map((group) => {
            return (
              <section key={group.key} className="flex flex-col gap-2">
                {(groupByClass || gridGroups.length > 1) && (
                  <h3 className="border-b border-border pb-1 text-sm font-semibold text-foreground">
                    {group.label}
                  </h3>
                )}
                <ScheduleGrid
                  interactive={false}
                  scale="full"
                  rows={group.rows}
                  days={group.days}
                  sessions={toGridSessions(group.sessions)}
                  onEditSession={
                    onEdit
                      ? (id) => {
                          const slot = slotById.get(id);
                          if (slot) onEdit(slot);
                        }
                      : undefined
                  }
                  onDeleteSession={
                    onDelete
                      ? (id) => {
                          const slot = slotById.get(id);
                          if (slot) onDelete(slot);
                        }
                      : undefined
                  }
                />
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
