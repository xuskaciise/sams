"use client";

import { useRef, useState } from "react";
import { CalendarDays, ImagePlus, MapPin, Trash2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { HEX_COLOR_PATTERN, MAX_LOGO_BYTES, readableTextOn } from "@/lib/events";
import { eventSchema, type EventInput } from "./schema";

export interface EventFormValues extends Omit<EventInput, "logo"> {
  // The logo to SHOW in the form (existing or newly picked) — what gets
  // submitted is decided by `logoChanged`.
  logoPreview: string;
}

export const EMPTY_EVENT_FORM: EventFormValues = {
  name: "",
  tagline: "",
  description: "",
  venue: "",
  startsAt: "",
  endsAt: "",
  primaryColor: "#204788",
  accentColor: "#73E89C",
  isPublished: true,
  logoPreview: "",
};

const PRESETS: [string, string][] = [
  ["#204788", "#73E89C"],
  ["#0F172A", "#F59E0B"],
  ["#7C2D12", "#FDBA74"],
  ["#14532D", "#A3E635"],
  ["#4C1D95", "#F472B6"],
  ["#0E7490", "#FDE047"],
];

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const valid = HEX_COLOR_PATTERN.test(value);
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        <label
          className="relative size-9 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-border shadow-sm"
          style={{ background: valid ? value : "#fff" }}
        >
          <input
            type="color"
            value={valid ? value : "#000000"}
            onChange={(e) => onChange(e.target.value.toUpperCase())}
            className="absolute inset-0 cursor-pointer opacity-0"
            aria-label={label}
          />
        </label>
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value.trim())}
          className="font-mono uppercase"
          maxLength={7}
          aria-invalid={!valid}
        />
      </div>
    </div>
  );
}

export function EventForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: EventFormValues;
  submitLabel: string;
  // `logo`: undefined = unchanged, "" = removed, data URL = new logo.
  onSubmit: (input: EventInput) => Promise<void>;
  onCancel?: () => void;
}) {
  const [values, setValues] = useState<EventFormValues>(initial);
  const [logoChanged, setLogoChanged] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function set<K extends keyof EventFormValues>(key: K, value: EventFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  }

  function pickLogo(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrors((e) => ({ ...e, logo: "Choose an image file (PNG, JPG, WEBP or SVG)." }));
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setErrors((e) => ({ ...e, logo: "The logo must be under 600KB." }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      set("logoPreview", String(reader.result));
      setLogoChanged(true);
    };
    reader.readAsDataURL(file);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const { logoPreview, ...rest } = values;
    const input: EventInput = { ...rest, logo: logoChanged ? logoPreview : undefined };
    const parsed = eventSchema.safeParse(input);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        next[key] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(input);
      setLogoChanged(false);
    } finally {
      setSubmitting(false);
    }
  }

  const primary = HEX_COLOR_PATTERN.test(values.primaryColor) ? values.primaryColor : "#204788";
  const accent = HEX_COLOR_PATTERN.test(values.accentColor) ? values.accentColor : "#73E89C";

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ev-name">Event name</Label>
          <Input
            id="ev-name"
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="e.g. SIU Tech Week 2026"
            aria-invalid={!!errors.name}
          />
          {errors.name && <p className="text-xs text-destructive">{errors.name}</p>}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ev-tagline">Tagline</Label>
          <Input
            id="ev-tagline"
            value={values.tagline ?? ""}
            onChange={(e) => set("tagline", e.target.value)}
            placeholder="One line shown under the name on the landing page"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ev-start">Starts</Label>
            <Input
              id="ev-start"
              type="datetime-local"
              value={values.startsAt}
              onChange={(e) => set("startsAt", e.target.value)}
              aria-invalid={!!errors.startsAt}
            />
            {errors.startsAt && <p className="text-xs text-destructive">{errors.startsAt}</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ev-end">Ends (optional)</Label>
            <Input
              id="ev-end"
              type="datetime-local"
              value={values.endsAt ?? ""}
              onChange={(e) => set("endsAt", e.target.value)}
              aria-invalid={!!errors.endsAt}
            />
            {errors.endsAt && <p className="text-xs text-destructive">{errors.endsAt}</p>}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ev-venue">Venue</Label>
          <Input
            id="ev-venue"
            value={values.venue ?? ""}
            onChange={(e) => set("venue", e.target.value)}
            placeholder="e.g. SIU Main Campus, Hall A"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ev-desc">About the event</Label>
          <Textarea
            id="ev-desc"
            rows={5}
            value={values.description ?? ""}
            onChange={(e) => set("description", e.target.value)}
            placeholder="Shown on the public landing page."
          />
        </div>

        <div className="rounded-xl border border-border bg-muted/30 p-4">
          <p className="mb-3 text-sm font-semibold">Branding</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <ColorField
              label="Primary color"
              value={values.primaryColor}
              onChange={(v) => set("primaryColor", v)}
            />
            <ColorField
              label="Accent color"
              value={values.accentColor}
              onChange={(v) => set("accentColor", v)}
            />
          </div>
          {(errors.primaryColor || errors.accentColor) && (
            <p className="mt-2 text-xs text-destructive">
              {errors.primaryColor ?? errors.accentColor}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Presets:</span>
            {PRESETS.map(([p, a]) => (
              <button
                key={p + a}
                type="button"
                onClick={() => {
                  set("primaryColor", p);
                  set("accentColor", a);
                }}
                className="flex h-6 overflow-hidden rounded-full border border-border shadow-sm transition-transform hover:scale-110"
                title={`${p} / ${a}`}
              >
                <span className="w-4" style={{ background: p }} />
                <span className="w-4" style={{ background: a }} />
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-col gap-1.5">
            <Label>Logo</Label>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex size-16 items-center justify-center overflow-hidden rounded-xl border border-dashed border-border bg-white">
                {values.logoPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={values.logoPreview} alt="Logo" className="size-full object-contain p-1" />
                ) : (
                  <ImagePlus className="size-5 text-muted-foreground" />
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  pickLogo(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                {values.logoPreview ? "Change logo" : "Upload logo"}
              </Button>
              {values.logoPreview && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    set("logoPreview", "");
                    setLogoChanged(true);
                  }}
                >
                  <Trash2 className="size-4" />
                  Remove
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">PNG, JPG, WEBP or SVG, up to 600KB.</p>
            {errors.logo && <p className="text-xs text-destructive">{errors.logo}</p>}
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={values.isPublished}
            onCheckedChange={(v) => set("isPublished", v === true)}
          />
          Show the public landing page
        </label>

        <div className="flex justify-end gap-2">
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={submitting}>
            {submitting && <Loader2 className="size-4 animate-spin" />}
            {submitLabel}
          </Button>
        </div>
      </div>

      {/* Live preview */}
      <div className="hidden lg:block">
        <p className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Preview
        </p>
        <div className="sticky top-20 overflow-hidden rounded-2xl border border-border shadow-sm">
          <div
            className="relative flex flex-col items-center gap-3 px-5 pt-8 pb-6 text-center"
            style={{
              background: `linear-gradient(150deg, ${primary}, ${primary}dd 55%, ${accent}aa)`,
              color: readableTextOn(primary),
            }}
          >
            {values.logoPreview ? (
              <span className="flex size-16 items-center justify-center rounded-2xl bg-white p-2 shadow-lg">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={values.logoPreview} alt="" className="max-h-full max-w-full object-contain" />
              </span>
            ) : (
              <span
                className="flex size-16 items-center justify-center rounded-2xl text-2xl font-bold shadow-lg"
                style={{ background: accent, color: readableTextOn(accent) }}
              >
                {(values.name.trim()[0] ?? "E").toUpperCase()}
              </span>
            )}
            <p className="text-lg leading-tight font-bold">{values.name || "Event name"}</p>
            {values.tagline && <p className="text-xs opacity-80">{values.tagline}</p>}
            <span
              className="mt-1 rounded-full px-3 py-1 text-[11px] font-semibold"
              style={{ background: accent, color: readableTextOn(accent) }}
            >
              Landing page
            </span>
          </div>
          <div className="flex flex-col gap-2 bg-white p-4 text-xs text-slate-600">
            <span className="flex items-center gap-2">
              <CalendarDays className="size-3.5" style={{ color: primary }} />
              {values.startsAt ? values.startsAt.replace("T", " · ") : "Date & time"}
            </span>
            <span className="flex items-center gap-2">
              <MapPin className="size-3.5" style={{ color: primary }} />
              {values.venue || "Venue"}
            </span>
          </div>
        </div>
      </div>
    </form>
  );
}
