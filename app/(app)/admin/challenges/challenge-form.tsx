"use client";

import { useState } from "react";
import { Code2, Folder, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CODING_LANGUAGES, LANGUAGE_META, MAX_TASK_ASSETS, type CodingFile, type CodingLanguageValue } from "@/lib/coding";
import { addToAssets, readImageFiles } from "@/lib/read-images";
import { toast } from "@/lib/toast";
import { SampleOutputEditor } from "@/components/coding/sample-output-editor";
import { MAX_LOGO_BYTES } from "@/lib/events";
import { challengeSchema, type ChallengeInput } from "./schema";

export interface ChallengeFormValues {
  title: string;
  courseId: string;
  language: CodingLanguageValue;
  instructions: string;
  imageDataUrl: string;
  sampleFiles: CodingFile[];
  assetFiles: CodingFile[];
  startsLocal: string;
  durationMinutes: string;
  maxScore: string;
}

export const EMPTY_CHALLENGE_FORM: ChallengeFormValues = {
  title: "",
  courseId: "",
  language: "HTML_CSS",
  instructions: "",
  imageDataUrl: "",
  sampleFiles: [],
  assetFiles: [],
  startsLocal: "",
  durationMinutes: "60",
  maxScore: "100",
};

const LANGUAGE_ITEMS = Object.fromEntries(CODING_LANGUAGES.map((l) => [l, LANGUAGE_META[l].label]));

export function ChallengeForm({
  initial,
  courses,
  submitLabel,
  started,
  onSubmit,
  onCancel,
}: {
  initial: ChallengeFormValues;
  courses: { id: string; name: string; code: string }[];
  submitLabel: string;
  // Someone has already started coding: language and start time are fixed.
  started?: boolean;
  onSubmit: (input: ChallengeInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ChallengeFormValues>(k: K, v: ChallengeFormValues[K]) =>
    setValues((s) => ({ ...s, [k]: v }));

  function pickImage(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp|gif|svg\+xml)$/.test(file.type)) {
      setErrors((e) => ({ ...e, imageDataUrl: "Choose a PNG, JPG, WEBP, GIF or SVG image." }));
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setErrors((e) => ({ ...e, imageDataUrl: "The picture must be under 600KB." }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      set("imageDataUrl", String(reader.result));
      setErrors((e) => {
        const next = { ...e };
        delete next.imageDataUrl;
        return next;
      });
    };
    reader.readAsDataURL(file);
  }

  const [sampleOpen, setSampleOpen] = useState(false);
  const [assetError, setAssetError] = useState<string | null>(null);
  const meta = LANGUAGE_META[values.language];
  const hasSample = values.sampleFiles.some((f) => f.content.trim() !== "");

  async function addAssets(list: FileList | null) {
    if (!list) return;
    setAssetError(null);
    const { images, rejected } = await readImageFiles(list);
    const { assets, capped } = addToAssets(values.assetFiles, images);
    const problems = [
      rejected.length ? `Not added (image types only, max 500KB each): ${rejected.join(", ")}` : "",
      capped ? `At most ${MAX_TASK_ASSETS} images.` : "",
    ].filter(Boolean);
    if (problems.length) setAssetError(problems.join(" "));
    set("assetFiles", assets);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const input: ChallengeInput = {
      ...values,
      courseId: values.courseId || null,
      // Only what the language can use is sent (switching language keeps the draft).
      sampleFiles: meta.run === "none" ? [] : values.sampleFiles,
      assetFiles: meta.run === "web" ? values.assetFiles : [],
    };
    const parsed = challengeSchema.safeParse(input);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await onSubmit(input);
    } finally {
      setBusy(false);
    }
  }

  const err = (k: string) => errors[k] && <p className="text-xs text-destructive">{errors[k]}</p>;

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ch-title">Challenge name</Label>
        <Input
          id="ch-title"
          value={values.title}
          onChange={(e) => set("title", e.target.value)}
          placeholder="e.g. E-Commerce Landing Page Challenge"
        />
        {err("title")}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label>Subject</Label>
          <SearchableSelect
            value={values.courseId}
            onValueChange={(v) => set("courseId", v)}
            items={courses.map((c) => ({ value: c.id, label: `${c.name} (${c.code})`, keywords: [c.code] }))}
            placeholder="Pick a course (e.g. E-Commerce)"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>Language</Label>
          <Select
            items={LANGUAGE_ITEMS}
            value={values.language}
            disabled={started}
            onValueChange={(v) => v && set("language", v as CodingLanguageValue)}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CODING_LANGUAGES.map((l) => (
                <SelectItem key={l} value={l}>
                  {LANGUAGE_META[l].label}
                  {LANGUAGE_META[l].run === "none" ? " (editor only)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ch-start">Starts at</Label>
          <Input
            id="ch-start"
            type="datetime-local"
            value={values.startsLocal}
            disabled={started}
            onChange={(e) => set("startsLocal", e.target.value)}
          />
          {err("startsLocal")}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ch-duration">Time (minutes)</Label>
          <Input
            id="ch-duration"
            type="number"
            min={5}
            value={values.durationMinutes}
            onChange={(e) => set("durationMinutes", e.target.value)}
          />
          {err("durationMinutes")}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ch-max">Highest score</Label>
          <Input
            id="ch-max"
            type="number"
            min={1}
            value={values.maxScore}
            onChange={(e) => set("maxScore", e.target.value)}
          />
          {err("maxScore")}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ch-instructions">What must they build?</Label>
        <Textarea
          id="ch-instructions"
          rows={7}
          value={values.instructions}
          onChange={(e) => set("instructions", e.target.value)}
          placeholder={"Build a product page for an online shop:\n- a header with the shop name and a cart icon\n- 3 product cards (picture, name, price, Add to cart)\n- a footer"}
        />
        <p className="text-xs text-muted-foreground">Contestants see this only when the challenge starts.</p>
        {err("instructions")}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label>Picture of the expected result (optional)</Label>
        {values.imageDataUrl ? (
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={values.imageDataUrl} alt="" className="max-h-40 rounded-lg border border-border" />
            <Button type="button" variant="outline" size="sm" onClick={() => set("imageDataUrl", "")}>
              <Trash2 /> Remove
            </Button>
          </div>
        ) : (
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground hover:bg-muted/50">
            <ImagePlus className="size-4" /> Upload a picture
            <input type="file" accept="image/*" className="hidden" onChange={(e) => pickImage(e.target.files?.[0])} />
          </label>
        )}
        {err("imageDataUrl")}
      </div>

      {meta.run === "web" && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <Label>Images for the contestants (optional)</Label>
            <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted">
              <ImagePlus className="size-3.5" /> Add images
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                multiple
                className="hidden"
                onChange={(e) => {
                  void addAssets(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          <div className="rounded-xl border border-border">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground">
              <Folder className="size-4 text-amber-500" />
              <span className="font-mono font-medium text-foreground">assets/</span>
              <span>· every team gets this folder (read-only) — use e.g. src=&quot;assets/logo.png&quot;</span>
            </div>
            {values.assetFiles.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                No images yet — add the logos, product photos or icons the teams should use.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2 p-2 sm:grid-cols-4">
                {values.assetFiles.map((f) => (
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
                      onClick={() => set("assetFiles", values.assetFiles.filter((a) => a.name !== f.name))}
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
        <Label>Expected design — example code (optional)</Label>
        {meta.run === "none" ? (
          <p className="text-xs text-muted-foreground">Not available for {meta.label} — it can&apos;t run in the browser.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border px-4 py-3">
            <Code2 className="size-5 text-primary" />
            <div className="min-w-0 flex-1 text-sm">
              {hasSample ? (
                <>
                  <span className="font-medium">Example added</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {values.sampleFiles.filter((f) => f.content.trim()).map((f) => f.name).join(", ")}
                  </span>
                </>
              ) : (
                <span className="text-muted-foreground">
                  Paste your finished code — the teams see its result in an &quot;Expected design&quot; tab when the challenge starts.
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
          language={values.language}
          files={values.sampleFiles}
          assets={values.assetFiles}
          onAssetsChange={(next) => set("assetFiles", next)}
          onSave={(files) => set("sampleFiles", files)}
        />
      </div>

      {started && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Contestants have already started, so the language and the start time can&apos;t change. You can still give
          more time.
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} {submitLabel}
        </Button>
      </div>
    </form>
  );
}
