"use client";

import { useState } from "react";
import { toast } from "@/lib/toast";
import { ChevronDown, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ContentDetailFields {
  script: string | null;
  posterText: string | null;
  caption: string | null;
  cta: string | null;
  hashtags: string | null;
  assetsNeeded: string | null;
}

const SECTIONS: { key: keyof ContentDetailFields; label: string; copy?: boolean; wide?: boolean }[] = [
  { key: "script", label: "Fikradda muuqaalka / Storyboard" },
  { key: "posterText", label: "Qoraalka shaashadda / Codka" },
  { key: "caption", label: "Caption", copy: true, wide: true },
  { key: "cta", label: "CTA" },
  { key: "hashtags", label: "Hashtags", copy: true },
  { key: "assetsNeeded", label: "Agabka / Xogta loo baahan yahay", wide: true },
];

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Copied.");
  } catch {
    toast.error("Could not copy.");
  }
}

// Collapsed by default so a long calendar stays scannable; opens to the
// full sheet columns for that day.
export function ContentDetails({ item }: { item: ContentDetailFields }) {
  const [open, setOpen] = useState(false);
  const present = SECTIONS.filter((s) => item[s.key]?.trim());
  if (present.length === 0) return null;

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
      >
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
        {open ? "Qari faahfaahinta" : `Faahfaahin (${present.map((s) => s.label.split(" /")[0]).join(", ")})`}
      </button>
      {open && (
        <div className="mt-2 grid gap-3 rounded-lg border border-border bg-muted/30 p-3 md:grid-cols-2">
          {present.map((s) => (
            <div key={s.key} className={cn("min-w-0", s.wide && "md:col-span-2")}>
              <div className="mb-1 flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                  {s.label}
                </p>
                {s.copy && (
                  <button
                    type="button"
                    onClick={() => copy(item[s.key] ?? "")}
                    className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    <Copy className="size-3" /> Copy
                  </button>
                )}
              </div>
              <p className="text-[13px] leading-relaxed whitespace-pre-line text-foreground/90">
                {item[s.key]}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
