"use client";

import { useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CODING_LANGUAGES, LANGUAGE_META, type CodingLanguageValue } from "@/lib/coding";
import { MAX_LOGO_BYTES } from "@/lib/events";
import { challengeSchema, type ChallengeInput } from "./schema";

export interface ChallengeFormValues {
  title: string;
  courseId: string;
  language: CodingLanguageValue;
  instructions: string;
  imageDataUrl: string;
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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const input: ChallengeInput = { ...values, courseId: values.courseId || null };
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
