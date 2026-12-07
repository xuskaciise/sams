"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "@/lib/toast";
import { Loader2, MoreHorizontal, Plus } from "lucide-react";
import type { Class, Program, Room, Campus } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/layout/page-header";
import { TableSearchInput } from "@/components/ui/table-search-input";
import { TablePagination } from "@/components/ui/table-pagination";
import { useUrlTableState } from "@/lib/use-url-table-state";
import { getActionErrorMessage } from "@/lib/action-error";
import { classSchema, type ClassInput } from "./schema";
import {
  createClass,
  updateClass,
  deactivateClass,
  reactivateClass,
} from "./actions";
import { BulkPeriodDialog } from "./bulk-period-dialog";
import { ChangeRoomDialog } from "./change-room-dialog";
import { SwapRoomsDialog } from "./swap-rooms-dialog";

type RoomWithCampus = Room & { campus: Campus };
type ClassWithProgram = Class & { program: Program; room: RoomWithCampus | null };

const SEMESTER_NUMBERS = Array.from({ length: 8 }, (_, i) => i + 1);

const MODE_ITEMS = [
  { value: "all", label: "All modes" },
  { value: "FT", label: "Full-time" },
  { value: "PT", label: "Part-time" },
];

const PERIOD_FILTER_ITEMS = [
  { value: "all", label: "All periods" },
  { value: "MORNING", label: "Morning" },
  { value: "AFTERNOON", label: "Afternoon" },
];

const SEMESTER_FILTER_ITEMS = [
  { value: "all", label: "All semesters" },
  ...SEMESTER_NUMBERS.map((n) => ({ value: String(n), label: `Semester ${n}` })),
];

const STATUS_ITEMS = [
  { value: "all", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
];

function emptyValues(defaultIntakeYear: number): ClassInput {
  return {
    name: "",
    programId: "",
    intakeYear: defaultIntakeYear,
    section: "",
    studyMode: undefined,
    period: undefined,
    currentSemesterNumber: undefined,
    roomId: undefined,
  };
}

const PERIOD_LABELS: Record<"MORNING" | "AFTERNOON", string> = {
  MORNING: "Morning",
  AFTERNOON: "Afternoon",
};

// Preview only — the server recomputes this itself from programId +
// intakeYear and never trusts a client-submitted value. Only shown once
// the intake year is a real 4-digit number (avoids a misleading preview
// mid-keystroke, e.g. after typing just "2").
function previewBatchCode(
  programCode: string | undefined,
  intakeYear: number | undefined
): string | null {
  if (!programCode || !intakeYear || String(intakeYear).length !== 4) {
    return null;
  }
  return `${programCode}${String(intakeYear).slice(-2)}`;
}

export function ClassesClient({
  classes,
  allClasses,
  programs,
  rooms,
  defaultIntakeYear,
  editClass,
  total,
  page,
  pageSize,
}: {
  // The current (filtered + paginated) page of rows for the table.
  classes: ClassWithProgram[];
  // Every class, unfiltered — the "Bulk update period" and "Swap rooms"
  // dialogs filter this themselves and must see all of them, not just the
  // visible page. Room is included so "Swap rooms" can offer only classes
  // that already have one.
  allClasses: ClassWithProgram[];
  programs: Program[];
  rooms: RoomWithCampus[];
  defaultIntakeYear: number;
  // Deep-link support: the Timetable Builder's "this class has no room
  // assigned" block links here with ?tab=classes&editClassId=<id> so the
  // admin lands directly in that class's edit dialog. Resolved server-side
  // (it may be filtered out / on another page), so it arrives as the row
  // itself rather than an id to look up in `classes`.
  editClass: ClassWithProgram | null;
  total: number;
  page: number;
  pageSize: number;
}) {
  const router = useRouter();
  const table = useUrlTableState();
  const [isPending, startTransition] = useTransition();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ClassWithProgram | null>(null);
  const [bulkPeriodOpen, setBulkPeriodOpen] = useState(false);
  const [swapRoomsOpen, setSwapRoomsOpen] = useState(false);
  const [changingRoomFor, setChangingRoomFor] = useState<ClassWithProgram | null>(null);
  const [changeRoomOpen, setChangeRoomOpen] = useState(false);
  const [changeRoomValue, setChangeRoomValue] = useState("");

  const form = useForm<ClassInput>({
    resolver: zodResolver(classSchema),
    defaultValues: emptyValues(defaultIntakeYear),
  });

  const programId = form.watch("programId");
  const intakeYear = form.watch("intakeYear");
  const section = form.watch("section");
  const studyMode = form.watch("studyMode");
  const selectedProgram = programs.find((p) => p.id === programId);
  const batchCode = previewBatchCode(selectedProgram?.code, intakeYear);
  const composedName =
    batchCode && section && studyMode
      ? `${batchCode}-${section}-${studyMode}`
      : null;

  function openCreate() {
    setEditing(null);
    form.reset(emptyValues(defaultIntakeYear));
    setDialogOpen(true);
  }

  function openEdit(cls: ClassWithProgram) {
    setEditing(cls);
    form.reset({
      name: cls.name,
      programId: cls.programId,
      // The batch's ORIGINAL intake year, not recomputed from "now" — this
      // is what keeps batchCode stable across a later edit in a different
      // current year.
      intakeYear: cls.intakeYear ?? undefined,
      section: cls.section ?? "",
      studyMode: cls.studyMode ?? undefined,
      period: cls.period ?? undefined,
      currentSemesterNumber: cls.currentSemesterNumber ?? undefined,
      roomId: cls.roomId ?? undefined,
    });
    setDialogOpen(true);
  }

  function openChangeRoom(cls: ClassWithProgram) {
    setChangingRoomFor(cls);
    setChangeRoomValue(cls.roomId ?? "");
    setChangeRoomOpen(true);
  }

  // Period is FT-only and NOT inherited from anything — clearing it
  // whenever study mode moves away from FT keeps a stale Morning/Afternoon
  // pick from silently riding along once the field is hidden again.
  useEffect(() => {
    if (studyMode !== "FT") form.setValue("period", undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studyMode]);

  // Deep-link support (see the `editClass` prop comment above) — opens
  // straight into that class's edit dialog, then strips the param from the
  // URL so a later refresh doesn't reopen it.
  useEffect(() => {
    if (!editClass) return;
    openEdit(editClass);
    router.replace("/admin/structure?tab=classes");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editClass?.id]);

  async function onSubmit(values: ClassInput) {
    try {
      if (editing) {
        const { roomChange } = await updateClass(editing.id, values);
        if (roomChange) {
          toast.success(
            `Class updated — ${roomChange.movedSessions} session${
              roomChange.movedSessions === 1 ? "" : "s"
            } moved to ${roomChange.newRoomName}.`
          );
        } else {
          toast.success("Class updated.");
        }
      } else {
        await createClass(values);
        toast.success("Class created.");
      }
      setDialogOpen(false);
      startTransition(() => router.refresh());
    } catch (error) {
      toast.error(
        getActionErrorMessage(
          error,
          "Something went wrong. That name may already exist in this program."
        )
      );
    }
  }

  async function onToggleActive(cls: ClassWithProgram) {
    try {
      if (cls.deletedAt) {
        await reactivateClass(cls.id);
        toast.success("Class reactivated.");
      } else {
        await deactivateClass(cls.id);
        toast.success("Class deactivated.");
      }
      startTransition(() => router.refresh());
    } catch (error) {
      toast.error(
        getActionErrorMessage(error, "Something went wrong. Please try again.")
      );
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Classes"
        description="Manage classes within programs."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => setSwapRoomsOpen(true)} disabled={isPending}>
              Swap rooms
            </Button>
            <Button variant="outline" onClick={() => setBulkPeriodOpen(true)} disabled={isPending}>
              Bulk update period
            </Button>
            <Button onClick={openCreate} disabled={isPending}>
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Plus className="size-4" />
              )}
              Add class
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-3">
        <TableSearchInput
          value={table.search}
          onChange={table.setSearch}
          placeholder="Search by name, batch, or section…"
          className="w-full sm:w-72"
        />
        <div className="w-52">
          <SearchableSelect
            value={table.getFilter("programId")}
            onValueChange={(value) => table.setFilter("programId", value)}
            items={[
              { value: "", label: "All programs" },
              ...programs.map((p) => ({ value: p.id, label: p.name })),
            ]}
            placeholder="Program"
            searchPlaceholder="Search programs…"
            className="w-full"
          />
        </div>
        <div className="w-36">
          <Select
            value={table.getFilter("mode") || "all"}
            onValueChange={(value) =>
              table.setFilter("mode", value === "all" ? "" : (value ?? ""))
            }
            items={MODE_ITEMS}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Mode" />
            </SelectTrigger>
            <SelectContent>
              {MODE_ITEMS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="w-40">
          <Select
            value={table.getFilter("period") || "all"}
            onValueChange={(value) =>
              table.setFilter("period", value === "all" ? "" : (value ?? ""))
            }
            items={PERIOD_FILTER_ITEMS}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Period" />
            </SelectTrigger>
            <SelectContent>
              {PERIOD_FILTER_ITEMS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="w-40">
          <Select
            value={table.getFilter("semesterNumber") || "all"}
            onValueChange={(value) =>
              table.setFilter(
                "semesterNumber",
                value === "all" ? "" : (value ?? "")
              )
            }
            items={SEMESTER_FILTER_ITEMS}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Semester" />
            </SelectTrigger>
            <SelectContent>
              {SEMESTER_FILTER_ITEMS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="w-40">
          <Select
            value={table.getFilter("status") || "all"}
            onValueChange={(value) =>
              table.setFilter("status", value === "all" ? "" : (value ?? ""))
            }
            items={STATUS_ITEMS}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              {STATUS_ITEMS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="rounded-lg border border-border">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Program</TableHead>
              <TableHead>Batch</TableHead>
              <TableHead>Section</TableHead>
              <TableHead>Mode</TableHead>
              <TableHead>Period</TableHead>
              <TableHead>Semester</TableHead>
              <TableHead>Room</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {classes.map((cls, i) => (
              <TableRow
                key={cls.id}
                className={i % 2 === 1 ? "bg-muted/30" : undefined}
              >
                <TableCell className="font-medium">{cls.name}</TableCell>
                <TableCell>{cls.program.name}</TableCell>
                <TableCell>{cls.batchCode ?? "—"}</TableCell>
                <TableCell>{cls.section ?? "—"}</TableCell>
                <TableCell>{cls.studyMode ?? "—"}</TableCell>
                <TableCell>
                  {cls.studyMode === "FT" ? (
                    cls.period ? (
                      PERIOD_LABELS[cls.period]
                    ) : (
                      <span className="text-amber-700 dark:text-amber-400">Not set</span>
                    )
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell>{cls.currentSemesterNumber ?? "—"}</TableCell>
                <TableCell>
                  {cls.room ? (
                    `${cls.room.name} — ${cls.room.campus.name}`
                  ) : (
                    <span className="text-muted-foreground">Not set</span>
                  )}
                </TableCell>
                <TableCell>
                  <Badge variant={cls.deletedAt ? "outline" : "published"}>
                    {cls.deletedAt ? "Inactive" : "Active"}
                  </Badge>
                </TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={<Button variant="ghost" size="icon-sm" />}
                    >
                      <MoreHorizontal className="size-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => openEdit(cls)}>
                        Edit
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => openChangeRoom(cls)}>
                        Change room
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => onToggleActive(cls)}>
                        {cls.deletedAt ? "Reactivate" : "Deactivate"}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
            {classes.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={10}
                  className="text-center text-muted-foreground"
                >
                  {allClasses.length === 0
                    ? "No classes yet."
                    : "No classes match these filters."}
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

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit class" : "Add class"}</DialogTitle>
          </DialogHeader>
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit(onSubmit)}
              className="flex flex-col gap-4"
            >
              <FormField
                control={form.control}
                name="programId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Program</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      items={programs.map((program) => ({
                        value: program.id,
                        label: program.name,
                      }))}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select a program" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {programs.map((program) => (
                          <SelectItem key={program.id} value={program.id}>
                            {program.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="intakeYear"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Intake year</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          placeholder="e.g. 2026"
                          value={field.value ?? ""}
                          onChange={(e) =>
                            field.onChange(
                              e.target.value ? Number(e.target.value) : undefined
                            )
                          }
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="section"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Section</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. A" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {batchCode && (
                <p className="text-sm text-muted-foreground">
                  Batch code:{" "}
                  <span className="font-medium text-foreground">{batchCode}</span>
                </p>
              )}

              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="studyMode"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Study mode</FormLabel>
                      <Select
                        value={field.value ?? ""}
                        onValueChange={field.onChange}
                        items={[
                          { value: "FT", label: "Full-time" },
                          { value: "PT", label: "Part-time" },
                        ]}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Select" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="FT">Full-time</SelectItem>
                          <SelectItem value="PT">Part-time</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {studyMode === "FT" && (
                  <FormField
                    control={form.control}
                    name="period"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Period</FormLabel>
                        <Select
                          value={field.value ?? ""}
                          onValueChange={field.onChange}
                          items={[
                            { value: "MORNING", label: "Morning (Subax)" },
                            { value: "AFTERNOON", label: "Afternoon (Galab)" },
                          ]}
                        >
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Select" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="MORNING">Morning (Subax)</SelectItem>
                            <SelectItem value="AFTERNOON">Afternoon (Galab)</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="currentSemesterNumber"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Current semester</FormLabel>
                      <Select
                        value={field.value ? String(field.value) : ""}
                        onValueChange={(value) =>
                          field.onChange(value ? Number(value) : undefined)
                        }
                        items={SEMESTER_NUMBERS.map((n) => ({
                          value: String(n),
                          label: `Semester ${n}`,
                        }))}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Select" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {SEMESTER_NUMBERS.map((n) => (
                            <SelectItem key={n} value={String(n)}>
                              Semester {n}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {composedName ? (
                <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
                  <span className="text-muted-foreground">Class name: </span>
                  <span className="font-medium">{composedName}</span>
                </div>
              ) : (
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Name</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. CS-Year2-A" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              <FormField
                control={form.control}
                name="roomId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Default room{" "}
                      <span className="text-muted-foreground font-normal">
                        (optional here — required before this class can have a
                        timetable built or generated)
                      </span>
                    </FormLabel>
                    <SearchableSelect
                      value={field.value ?? ""}
                      onValueChange={field.onChange}
                      items={rooms.map((r) => ({
                        value: r.id,
                        label: `${r.name} — ${r.campus.name}`,
                        keywords: [r.campus.name],
                      }))}
                      placeholder="No room set"
                      searchPlaceholder="Search rooms or campuses…"
                      className="w-full"
                    />
                    <FormMessage />
                  </FormItem>
                )}
              />

              <Button
                type="submit"
                disabled={form.formState.isSubmitting}
                className="mt-2"
              >
                {editing ? "Save changes" : "Create class"}
              </Button>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      <BulkPeriodDialog
        open={bulkPeriodOpen}
        onOpenChange={setBulkPeriodOpen}
        classes={allClasses}
        programs={programs}
      />

      <SwapRoomsDialog
        open={swapRoomsOpen}
        onOpenChange={setSwapRoomsOpen}
        classes={allClasses}
      />

      <ChangeRoomDialog
        cls={changingRoomFor}
        rooms={rooms}
        roomId={changeRoomValue}
        onRoomIdChange={setChangeRoomValue}
        open={changeRoomOpen}
        onOpenChange={setChangeRoomOpen}
      />
    </div>
  );
}
