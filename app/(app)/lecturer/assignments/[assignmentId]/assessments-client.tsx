"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "@/lib/toast";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Code2,
  FileClock,
  ImagePlus,
  FileText,
  Folder,
  FolderPlus,
  Flag,
  FolderKanban,
  GraduationCap,
  ListChecks,
  Loader2,
  Lock,
  PenLine,
  Pencil,
  Plus,
  Presentation,
  Trash2,
  Trophy,
  User,
  UsersRound,
} from "lucide-react";
import type { Assessment, AssessmentType } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  CODING_LANGUAGES,
  LANGUAGE_META,
  MAX_IMAGE_BYTES,
  MAX_TASK_ASSETS,
  isImageFile,
  isPastDeadline,
  safeUploadName,
  type CodingFile,
  type CodingLanguageValue,
} from "@/lib/coding";
import { SampleOutputEditor } from "@/components/coding/sample-output-editor";
import { MAX_LOGO_BYTES } from "@/lib/events";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getActionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { assessmentSchema, type AssessmentInput } from "./schema";
import { createAssessment, updateAssessment, deleteAssessment } from "./actions";

type AssessmentRow = Omit<Assessment, "maximumMarks"> & {
  maximumMarks: number;
  assessmentType: AssessmentType;
  resultCount: number;
  coding: {
    instructionTitle: string;
    instructions: string;
    imageDataUrl: string;
    sampleFiles: CodingFile[];
    assetFiles: CodingFile[];
    language: CodingLanguageValue;
    deadlineLocal: string;
    deadline: string;
    requirePhone: boolean;
    submissionCount: number;
  } | null;
};

const PHASES = [
  { value: "MIDTERM", label: "Midterm", icon: Flag },
  { value: "FINAL", label: "Final", icon: Trophy },
] as const;

function TypeIcon({ name, className }: { name: string; className?: string }) {
  const n = name.toLowerCase();
  if (n.includes("quiz")) return <ListChecks className={className} />;
  if (n.includes("project")) return <FolderKanban className={className} />;
  if (n.includes("present")) return <Presentation className={className} />;
  if (n.includes("assign") || n.includes("home")) return <FileText className={className} />;
  if (n.includes("exam") || n.includes("test") || n.includes("mid") || n.includes("final"))
    return <PenLine className={className} />;
  return <ClipboardList className={className} />;
}

const STATUS_META = {
  DRAFT: { label: "Draft", icon: FileClock, className: "bg-amber-100 text-amber-800" },
  PUBLISHED: { label: "Published", icon: CheckCircle2, className: "bg-emerald-100 text-emerald-800" },
  CLOSED: { label: "Closed", icon: Lock, className: "bg-slate-100 text-slate-600" },
} as const;

const EMPTY_FORM: AssessmentInput = {
  title: "",
  assessmentTypeId: "",
  maximumMarks: 100,
  mode: "INDIVIDUAL",
  examPhase: "MIDTERM",
  kind: "NORMAL",
  instructionTitle: "",
  instructions: "",
  imageDataUrl: "",
  sampleFiles: [],
  assetFiles: [],
  language: "HTML_CSS_JS",
  deadline: "",
  requirePhone: false,
};

export function AssessmentsClient({
  assignmentId,
  assessments,
  assessmentTypes,
  courseName,
  courseCode,
  className,
  semesterName,
  studyMode,
  semesterClosed,
  studentCount,
  defaultDeadlineLocal,
}: {
  assignmentId: string;
  assessments: AssessmentRow[];
  assessmentTypes: AssessmentType[];
  courseName: string;
  courseCode: string;
  className: string;
  semesterName: string;
  studyMode: "FT" | "PT" | null;
  semesterClosed: boolean;
  studentCount: number;
  defaultDeadlineLocal: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<AssessmentRow | null>(null);

  const form = useForm<AssessmentInput>({
    resolver: zodResolver(assessmentSchema),
    defaultValues: EMPTY_FORM,
  });

  const kind = form.watch("kind");
  const imageDataUrl = form.watch("imageDataUrl");
  const sampleFiles = form.watch("sampleFiles");
  const codingLanguage = form.watch("language");
  const [sampleOpen, setSampleOpen] = useState(false);
  const hasSample = sampleFiles.some((f) => f.content.trim() !== "");
  const assetFiles = form.watch("assetFiles");
  const [assetError, setAssetError] = useState<string | null>(null);

  function addAssets(list: FileList | null) {
    if (!list) return;
    setAssetError(null);
    const picked = Array.from(list);
    const tooBig = picked.filter((f) => f.size > MAX_IMAGE_BYTES).map((f) => f.name);
    if (tooBig.length) setAssetError(`Too big (max 500KB each): ${tooBig.join(", ")}`);
    const ok = picked.filter((f) => f.size <= MAX_IMAGE_BYTES && isImageFile(safeUploadName(f.name)));
    Promise.all(
      ok.map(
        (file) =>
          new Promise<CodingFile>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve({ name: safeUploadName(file.name), content: String(reader.result) });
            reader.readAsDataURL(file);
          })
      )
    ).then((loaded) => {
      const current = form.getValues("assetFiles");
      const names = new Set(current.map((f) => f.name.toLowerCase()));
      const next = [...current];
      for (const img of loaded) {
        let name = `assets/${img.name}`;
        for (let i = 2; names.has(name.toLowerCase()); i++) name = `assets/${img.name.replace(/(\.[^.]+)$/, `-${i}$1`)}`;
        names.add(name.toLowerCase());
        next.push({ name, content: img.content });
      }
      if (next.length > MAX_TASK_ASSETS) setAssetError(`At most ${MAX_TASK_ASSETS} images.`);
      form.setValue("assetFiles", next.slice(0, MAX_TASK_ASSETS), { shouldDirty: true });
    });
  }
  const [imageError, setImageError] = useState<string | null>(null);

  function openCreate() {
    setEditing(null);
    setImageError(null);
    form.reset({ ...EMPTY_FORM, deadline: defaultDeadlineLocal });
    setDialogOpen(true);
  }

  function pickImage(file: File | undefined) {
    setImageError(null);
    if (!file) return;
    if (!file.type.startsWith("image/")) return setImageError("Choose an image file (PNG, JPG, WEBP, GIF or SVG).");
    if (file.size > MAX_LOGO_BYTES) return setImageError("The picture must be under 600KB.");
    const reader = new FileReader();
    reader.onload = () => form.setValue("imageDataUrl", String(reader.result), { shouldDirty: true });
    reader.readAsDataURL(file);
  }

  function openEdit(assessment: AssessmentRow) {
    setEditing(assessment);
    setImageError(null);
    const c = assessment.coding;
    form.reset({
      ...EMPTY_FORM,
      title: assessment.title,
      assessmentTypeId: assessment.assessmentTypeId,
      maximumMarks: assessment.maximumMarks,
      mode: assessment.mode,
      examPhase: assessment.examPhase,
      kind: assessment.kind,
      ...(c
        ? {
            instructionTitle: c.instructionTitle,
            instructions: c.instructions,
            imageDataUrl: c.imageDataUrl,
            sampleFiles: c.sampleFiles,
            assetFiles: c.assetFiles,
            language: c.language,
            deadline: c.deadlineLocal,
            requirePhone: c.requirePhone,
          }
        : {}),
    });
    setDialogOpen(true);
  }

  async function onSubmit(values: AssessmentInput) {
    try {
      if (editing) {
        await updateAssessment(editing.id, values);
        toast.success("Assessment updated.");
      } else {
        await createAssessment(assignmentId, values);
        toast.success("Assessment created.");
      }
      setDialogOpen(false);
      startTransition(() => router.refresh());
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Something went wrong. Please try again."));
    }
  }

  async function onDelete(assessment: AssessmentRow) {
    const warning =
      assessment.status === "PUBLISHED" && assessment.resultCount > 0
        ? `Delete "${assessment.title}"?\n\nIt is PUBLISHED — ${assessment.resultCount} student mark(s) will disappear from students' results. This is recorded in the audit log.`
        : `Delete "${assessment.title}"?`;
    if (!window.confirm(warning)) return;
    try {
      await deleteAssessment(assessment.id);
      toast.success("Assessment deleted.");
      startTransition(() => router.refresh());
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Something went wrong. Please try again."));
    }
  }

  const drafts = assessments.filter((a) => a.status === "DRAFT").length;
  const published = assessments.length - drafts;
  const totalMarks = assessments.reduce((n, a) => n + a.maximumMarks, 0);

  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/lecturer"
        className="flex w-fit items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-primary"
      >
        <ArrowLeft className="size-4" /> My Courses
      </Link>

      {/* Header */}
      <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
        <div className="h-1 bg-gradient-to-r from-[#204788] via-[#3b6fc4] to-[#73E89C]" />
        <div className="flex flex-col gap-5 p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <BookOpen className="size-7" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-semibold tracking-tight">{courseName}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                <span className="font-mono">{courseCode}</span>
                <span>·</span>
                <span className="font-medium text-foreground">{className}</span>
                {studyMode && (
                  <span
                    className={cn(
                      "rounded-md px-1.5 py-0.5 text-[11px] font-semibold",
                      studyMode === "FT" ? "bg-sky-100 text-sky-800" : "bg-violet-100 text-violet-800"
                    )}
                  >
                    {studyMode === "FT" ? "Fulltime" : "Parttime"}
                  </span>
                )}
                <span>·</span>
                <span>{semesterName}</span>
                {semesterClosed && (
                  <span className="flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-xs">
                    <Lock className="size-3" /> Closed
                  </span>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                variant="outline"
                nativeButton={false}
                render={<Link href={`/lecturer/assignments/${assignmentId}/groups`} />}
              >
                <UsersRound className="size-4" /> Groups
              </Button>
              <Button onClick={openCreate} disabled={isPending || semesterClosed}>
                {isPending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                Add assessment
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat icon={GraduationCap} label="Students" value={studentCount} tone="bg-emerald-50 text-emerald-700" />
            <Stat icon={ClipboardList} label="Assessments" value={assessments.length} tone="bg-blue-50 text-blue-700" />
            <Stat icon={CheckCircle2} label="Published" value={published} tone="bg-sky-50 text-sky-700" />
            <Stat
              icon={FileClock}
              label="Drafts"
              value={drafts}
              tone={drafts ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600"}
              sub={totalMarks ? `${totalMarks} marks total` : undefined}
            />
          </div>
        </div>
      </section>

      {/* Assessments by part */}
      {assessments.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <ClipboardList className="size-7" />
          </div>
          <div className="font-semibold">No assessments yet</div>
          <p className="max-w-sm text-sm text-muted-foreground">
            Add a quiz, assignment, project or exam, then enter each student&apos;s mark.
          </p>
          {!semesterClosed && (
            <Button onClick={openCreate} className="mt-1">
              <Plus className="size-4" /> Add the first assessment
            </Button>
          )}
        </div>
      ) : (
        PHASES.map(({ value, label, icon: PhaseIcon }) => {
          const rows = assessments.filter((a) => a.examPhase === value);
          if (rows.length === 0) return null;
          return (
            <section key={value} className="flex flex-col gap-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                <PhaseIcon className="size-4 text-primary" />
                {label}
                <span className="rounded-full bg-muted px-2 text-xs tabular-nums">{rows.length}</span>
              </h2>
              <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
                {rows.map((a) => (
                  <AssessmentRowView
                    key={a.id}
                    a={a}
                    studentCount={studentCount}
                    onEdit={() => openEdit(a)}
                    onDelete={() => onDelete(a)}
                  />
                ))}
              </div>
            </section>
          );
        })
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className={cn("max-h-[92dvh] overflow-y-auto", kind === "CODING" ? "sm:max-w-2xl" : "sm:max-w-lg")}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                {editing ? <Pencil className="size-4" /> : <Plus className="size-4" />}
              </span>
              {editing ? "Edit assessment" : "Add assessment"}
            </DialogTitle>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
              <FormField
                control={form.control}
                name="kind"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Assessment kind</FormLabel>
                    <div className="grid grid-cols-2 gap-2">
                      <OptionCard
                        selected={field.value === "NORMAL"}
                        disabled={!!editing}
                        onClick={() => field.onChange("NORMAL")}
                        icon={ClipboardList}
                        title="Normal"
                        text="You enter the marks"
                      />
                      <OptionCard
                        selected={field.value === "CODING"}
                        disabled={!!editing}
                        onClick={() => {
                          field.onChange("CODING");
                          form.setValue("mode", "INDIVIDUAL");
                          if (!form.getValues("deadline")) form.setValue("deadline", defaultDeadlineLocal);
                        }}
                        icon={Code2}
                        title="Coding"
                        text="Students code in the browser"
                      />
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="title"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Title</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. Quiz 1" autoFocus {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
                <FormField
                  control={form.control}
                  name="assessmentTypeId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Type</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        items={assessmentTypes.map((t) => ({ value: t.id, label: t.name }))}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Select a type" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {assessmentTypes.map((t) => (
                            <SelectItem key={t.id} value={t.id}>
                              <TypeIcon name={t.name} className="size-4 text-muted-foreground" />
                              {t.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="maximumMarks"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Max marks</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          {...field}
                          onChange={(e) => field.onChange(e.target.valueAsNumber)}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={form.control}
                name="mode"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Mode</FormLabel>
                    <div className="grid grid-cols-2 gap-2">
                      <OptionCard
                        selected={field.value === "INDIVIDUAL"}
                        disabled={!!editing}
                        onClick={() => field.onChange("INDIVIDUAL")}
                        icon={User}
                        title="Individual"
                        text="One mark per student"
                      />
                      <OptionCard
                        selected={field.value === "GROUP"}
                        disabled={!!editing || kind === "CODING"}
                        onClick={() => field.onChange("GROUP")}
                        icon={UsersRound}
                        title="Group"
                        text="Mark by student group"
                      />
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="examPhase"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Part</FormLabel>
                    <div className="grid grid-cols-2 gap-2">
                      <OptionCard
                        selected={field.value === "MIDTERM"}
                        onClick={() => field.onChange("MIDTERM")}
                        icon={Flag}
                        title="Midterm"
                      />
                      <OptionCard
                        selected={field.value === "FINAL"}
                        onClick={() => field.onChange("FINAL")}
                        icon={Trophy}
                        title="Final"
                      />
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {kind === "CODING" && (
                <div className="flex flex-col gap-4 rounded-xl border border-primary/25 bg-primary/[0.03] p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-primary">
                    <Code2 className="size-4" /> Coding assignment
                  </div>
                  <FormField
                    control={form.control}
                    name="instructionTitle"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Instruction title</FormLabel>
                        <FormControl>
                          <Input placeholder="e.g. Build a personal portfolio page" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="instructions"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>What students must build</FormLabel>
                        <FormControl>
                          <Textarea
                            rows={6}
                            placeholder={"1. Create a header with your name\n2. Add a navigation bar…"}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div className="flex flex-col gap-2">
                    <span className="text-sm font-medium">Picture (optional)</span>
                    {imageDataUrl ? (
                      <div className="relative w-fit">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={imageDataUrl} alt="Assignment picture" className="max-h-48 rounded-lg border border-border" />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="absolute top-2 right-2 bg-card"
                          onClick={() => form.setValue("imageDataUrl", "", { shouldDirty: true })}
                        >
                          <Trash2 className="size-3.5" /> Remove
                        </Button>
                      </div>
                    ) : (
                      <label className="flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border-2 border-dashed border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary">
                        <ImagePlus className="size-6" />
                        Upload a screenshot or design to copy
                        <span className="text-xs">PNG, JPG, WEBP, GIF or SVG · up to 600KB</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            pickImage(e.target.files?.[0]);
                            e.target.value = "";
                          }}
                        />
                      </label>
                    )}
                    {imageError && <p className="text-xs text-destructive">{imageError}</p>}
                  </div>
                  {LANGUAGE_META[codingLanguage].run === "web" && (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">
                          Images for students{" "}
                          <span className="font-normal text-muted-foreground">(optional)</span>
                        </span>
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium shadow-xs hover:border-primary/40 hover:text-primary">
                          <FolderPlus className="size-3.5" /> Add images
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                            multiple
                            className="hidden"
                            onChange={(e) => {
                              addAssets(e.target.files);
                              e.target.value = "";
                            }}
                          />
                        </label>
                      </div>
                      <div className="rounded-xl border border-border bg-card">
                        <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground">
                          <Folder className="size-4 text-amber-500" />
                          <span className="font-mono font-medium text-foreground">assets/</span>
                          <span>· students get this folder (read-only) — use e.g. src=&quot;assets/logo.png&quot;</span>
                        </div>
                        {assetFiles.length === 0 ? (
                          <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                            No images yet — add logos, photos or icons the students need.
                          </p>
                        ) : (
                          <div className="grid grid-cols-2 gap-2 p-2 sm:grid-cols-3">
                            {assetFiles.map((f) => (
                              <div key={f.name} className="group relative overflow-hidden rounded-lg border border-border">
                                <div className="flex h-20 items-center justify-center bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#fff_0%_50%)] bg-[length:16px_16px]">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={f.content} alt={f.name} className="max-h-full max-w-full object-contain" />
                                </div>
                                <button
                                  type="button"
                                  title="Copy path"
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(f.name);
                                    toast.success(`Copied ${f.name}`);
                                  }}
                                  className="block w-full truncate px-2 py-1 text-left font-mono text-[11px] hover:bg-muted"
                                >
                                  {f.name.replace(/^assets\//, "")}
                                </button>
                                <button
                                  type="button"
                                  title="Remove"
                                  onClick={() =>
                                    form.setValue(
                                      "assetFiles",
                                      assetFiles.filter((a) => a.name !== f.name),
                                      { shouldDirty: true }
                                    )
                                  }
                                  className="absolute top-1 right-1 rounded-md bg-white/90 p-1 text-destructive opacity-0 shadow-sm transition-opacity group-hover:opacity-100"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      {assetError && <p className="text-xs text-destructive">{assetError}</p>}
                    </div>
                  )}
                  <div className="flex flex-col gap-2">
                    <span className="text-sm font-medium">Example output (optional)</span>
                    {LANGUAGE_META[codingLanguage].run === "none" ? (
                      <p className="text-xs text-muted-foreground">
                        Not available for {LANGUAGE_META[codingLanguage].label} — it can&apos;t run in the browser.
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
                        <Code2 className="size-5 text-primary" />
                        <div className="min-w-0 flex-1 text-sm">
                          {hasSample ? (
                            <>
                              <span className="font-medium">Example added</span>
                              <span className="text-muted-foreground"> · {sampleFiles.filter((f) => f.content.trim()).map((f) => f.name).join(", ")}</span>
                            </>
                          ) : (
                            <span className="text-muted-foreground">
                              Paste your finished code — students see its output (and can open it in a new tab).
                            </span>
                          )}
                        </div>
                        <Button type="button" size="sm" variant="outline" onClick={() => setSampleOpen(true)}>
                          <Code2 className="size-3.5" /> {hasSample ? "Edit code" : "Open code editor"}
                        </Button>
                      </div>
                    )}
                    <SampleOutputEditor
                      open={sampleOpen}
                      onOpenChange={setSampleOpen}
                      language={codingLanguage}
                      files={sampleFiles}
                      assets={assetFiles}
                      onSave={(files) => form.setValue("sampleFiles", files, { shouldDirty: true })}
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="language"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Language</FormLabel>
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                            items={CODING_LANGUAGES.map((l) => ({ value: l, label: LANGUAGE_META[l].label }))}
                            disabled={!!editing?.coding?.submissionCount}
                          >
                            <FormControl>
                              <SelectTrigger className="w-full">
                                <SelectValue />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {CODING_LANGUAGES.map((l) => (
                                <SelectItem key={l} value={l}>
                                  {LANGUAGE_META[l].label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <p className="text-xs text-muted-foreground">
                            {LANGUAGE_META[field.value].run === "web"
                              ? "Students get a live browser preview."
                              : LANGUAGE_META[field.value].run === "console"
                                ? "Students can run it and see console output."
                                : "Editor only — can't run in the browser."}
                          </p>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="deadline"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Deadline</FormLabel>
                          <FormControl>
                            <Input type="datetime-local" {...field} />
                          </FormControl>
                          <p className="text-xs text-muted-foreground">Editing locks automatically after this.</p>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  <FormField
                    control={form.control}
                    name="requirePhone"
                    render={({ field }) => (
                      <FormItem>
                        <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-card p-3">
                          <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(!!v)} className="mt-0.5" />
                          <span className="text-sm">
                            <span className="font-medium">Also ask for the last 4 phone digits</span>
                            <span className="block text-xs text-muted-foreground">
                              Off = student ID only. Student IDs are easy to guess, so turn this on to stop classmates
                              opening (and editing) each other&apos;s work.
                            </span>
                          </span>
                        </label>
                      </FormItem>
                    )}
                  />
                </div>
              )}
              <Button type="submit" disabled={form.formState.isSubmitting} className="mt-2 h-10">
                {form.formState.isSubmitting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : editing ? (
                  <CheckCircle2 className="size-4" />
                ) : (
                  <Plus className="size-4" />
                )}
                {editing ? "Save changes" : "Create assessment"}
              </Button>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  tone,
  sub,
}: {
  icon: React.ElementType;
  label: string;
  value: number;
  tone: string;
  sub?: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-background/60 p-3">
      <div className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", tone)}>
        <Icon className="size-5" />
      </div>
      <div className="min-w-0">
        <div className="text-xl leading-none font-semibold tabular-nums">{value}</div>
        <div className="mt-1 text-xs leading-tight text-muted-foreground">
          {label}
          {sub && <span className="block">{sub}</span>}
        </div>
      </div>
    </div>
  );
}

function OptionCard({
  selected,
  disabled,
  onClick,
  icon: Icon,
  title,
  text,
}: {
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
  icon: React.ElementType;
  title: string;
  text?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        "flex items-center gap-3 rounded-xl border p-3 text-left transition-all",
        selected
          ? "border-primary bg-primary/[0.06] shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_14%,transparent)]"
          : "border-input bg-card hover:border-foreground/25",
        disabled && "cursor-not-allowed opacity-60"
      )}
    >
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-lg",
          selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
        )}
      >
        <Icon className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{title}</span>
        {text && <span className="block text-xs text-muted-foreground">{text}</span>}
      </span>
    </button>
  );
}

function AssessmentRowView({
  a,
  studentCount,
  onEdit,
  onDelete,
}: {
  a: AssessmentRow;
  studentCount: number;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const status = STATUS_META[a.status];
  const StatusIcon = status.icon;
  const pct = studentCount ? Math.min(100, Math.round((a.resultCount / studentCount) * 100)) : 0;
  const canChange = a.status !== "CLOSED";
  const href = `/lecturer/assessments/${a.id}`;

  return (
    <div className="group flex flex-col gap-3 border-b border-border/70 p-4 transition-colors last:border-0 hover:bg-primary/[0.03] md:flex-row md:items-center md:gap-4">
      <Link href={href} className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition-transform group-hover:scale-105">
          {a.coding ? <Code2 className="size-5" /> : <TypeIcon name={a.assessmentType.name} className="size-5" />}
        </div>
        <div className="min-w-0">
          <div className="truncate font-semibold text-foreground group-hover:text-primary">{a.title}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span>{a.assessmentType.name}</span>
            <span>·</span>
            {a.coding && (
              <>
                <span className="flex items-center gap-1 rounded-md bg-indigo-100 px-1.5 py-0.5 font-semibold text-indigo-700">
                  <Code2 className="size-3" /> {LANGUAGE_META[a.coding.language].label}
                </span>
                <span>·</span>
                <span className={cn(isPastDeadline(a.coding.deadline) && "text-red-600")}>
                  Due {new Date(a.coding.deadline).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                </span>
                <span>·</span>
              </>
            )}
            <span className="flex items-center gap-1">
              {a.mode === "GROUP" ? <UsersRound className="size-3.5" /> : <User className="size-3.5" />}
              {a.mode === "GROUP" ? "Group" : "Individual"}
            </span>
          </div>
        </div>
      </Link>

      <div className="flex items-center gap-4 md:w-auto">
        <div className="flex flex-col items-center rounded-xl bg-muted/50 px-3 py-1.5">
          <span className="text-base leading-tight font-semibold tabular-nums">{a.maximumMarks}</span>
          <span className="text-[10px] text-muted-foreground uppercase">max</span>
        </div>

        <div className="flex w-36 flex-col gap-1">
          <div className="flex justify-between text-xs">
            <span className="text-muted-foreground">Marked</span>
            <span className="font-medium tabular-nums">
              {a.resultCount}/{studentCount}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full transition-[width] duration-700", pct === 100 ? "bg-emerald-500" : "bg-primary")}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <span className={cn("flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold", status.className)}>
          <StatusIcon className="size-3.5" />
          {status.label}
        </span>

        <div className="ml-auto flex items-center gap-1">
          <IconAction label="Enter marks" onClick={undefined} href={href} primary>
            <PenLine className="size-4" />
          </IconAction>
          <IconAction label={canChange ? "Edit" : "Closed — can't be edited"} onClick={onEdit} disabled={!canChange}>
            <Pencil className="size-4" />
          </IconAction>
          <IconAction
            label={canChange ? "Delete" : "Closed — can't be deleted"}
            onClick={onDelete}
            disabled={!canChange}
            danger
          >
            <Trash2 className="size-4" />
          </IconAction>
        </div>
      </div>
    </div>
  );
}

function IconAction({
  label,
  onClick,
  href,
  disabled,
  danger,
  primary,
  children,
}: {
  label: string;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  danger?: boolean;
  primary?: boolean;
  children: React.ReactNode;
}) {
  const className = cn(
    "flex size-9 items-center justify-center rounded-lg border transition-all",
    primary
      ? "border-primary/20 bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground"
      : danger
        ? "border-border text-muted-foreground hover:border-red-200 hover:bg-red-50 hover:text-red-600"
        : "border-border text-muted-foreground hover:border-primary/30 hover:bg-primary/5 hover:text-primary",
    disabled && "pointer-events-none opacity-35"
  );
  if (href) {
    return (
      <Link href={href} title={label} aria-label={label} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} disabled={disabled} className={className}>
      {children}
    </button>
  );
}
