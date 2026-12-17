"use client";

import { useEffect, useState } from "react";
import { Code2, X } from "lucide-react";
import { cn } from "@/lib/utils";

const SHOW_MS = 9000;

// One earlier coding assignment of this course and the mark it got.
export interface PreviousCodingWork {
  title: string;
  // null = not published yet (the student never sees a draft mark)
  mark: number | null;
  maximum: number;
}

// A small card at the bottom when the student enters the editor: how many
// coding assignments they've done in this course and the mark for each.
// Never covers the editor; closes itself (not while the mouse is on it).
export function WelcomeToast({
  firstName,
  previous,
  marksHidden,
}: {
  firstName: string;
  previous: PreviousCodingWork[];
  marksHidden: boolean;
}) {
  const [open, setOpen] = useState(true);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (!open || hovered) return;
    const t = setTimeout(() => setOpen(false), SHOW_MS);
    return () => clearTimeout(t);
  }, [open, hovered]);

  if (!open) return null;
  const count = previous.length;

  return (
    <div
      role="status"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="sams-gate-in fixed inset-x-3 bottom-9 z-40 rounded-xl border border-white/10 bg-[#252526] text-slate-200 shadow-2xl sm:right-auto sm:left-4 sm:w-80"
    >
      <div className="flex items-start gap-3 p-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300">
          <Code2 className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white">Welcome, {firstName}</p>
          <p className="text-xs text-slate-400">
            {count === 0
              ? "This is your first coding assignment in this course. Good luck!"
              : `You've done ${count} coding assignment${count === 1 ? "" : "s"} in this course.`}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close"
          className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
        >
          <X className="size-3.5" />
        </button>
      </div>
      {count > 0 && (
        <ul className="max-h-36 overflow-auto border-t border-white/10 px-3 py-1.5 text-xs">
          {previous.map((p, i) => (
            <li key={i} className="flex items-center justify-between gap-3 py-1">
              <span className="truncate text-slate-300">{p.title}</span>
              {!marksHidden && (
                <span
                  className={cn(
                    "shrink-0 font-mono",
                    p.mark === null ? "text-slate-500" : "font-semibold text-emerald-300",
                  )}
                >
                  {p.mark === null ? "No mark yet" : `${p.mark} / ${p.maximum}`}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
