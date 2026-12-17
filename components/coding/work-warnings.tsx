import { Info, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import type { WorkWarning } from "@/lib/coding-integrity";

const LIGHT = {
  high: "bg-red-600 text-white",
  medium: "bg-amber-100 text-amber-900",
  info: "bg-slate-100 text-slate-600",
};
const DARK = {
  high: "text-red-300",
  medium: "text-amber-300",
  info: "text-slate-400",
};

// Short chips for a table row; hover for the full sentence.
export function WarningChips({ warnings }: { warnings: WorkWarning[] }) {
  return (
    <>
      {warnings.map((w) => (
        <span key={w.title} title={w.detail} className={cn("w-fit rounded px-1.5 py-0.5 font-medium", LIGHT[w.level])}>
          {w.title}
        </span>
      ))}
    </>
  );
}

// The full explanation, under the title bar of Review.
export function WarningList({ warnings }: { warnings: WorkWarning[] }) {
  const high = warnings.some((w) => w.level === "high");
  return (
    <div
      role="status"
      className={cn(
        "max-h-40 shrink-0 overflow-y-auto border-b px-4 py-2.5 text-[13px]",
        high ? "border-red-500/40 bg-red-950/60" : "border-white/10 bg-[#2d2a20]"
      )}
    >
      <ul className="flex flex-col gap-1.5">
        {warnings.map((w) => {
          const Icon = w.level === "info" ? Info : ShieldAlert;
          return (
            <li key={w.title} className="flex items-start gap-2 text-slate-300">
              <Icon className={cn("mt-0.5 size-4 shrink-0", DARK[w.level])} />
              <span>
                <b className={DARK[w.level]}>{w.title}.</b> {w.detail}
              </span>
            </li>
          );
        })}
      </ul>
      {warnings.some((w) => w.level !== "info") && (
        <p className="mt-1.5 pl-6 text-xs text-slate-400">
          These are signs, not proof. Ask the student to explain the code or change something in front of you.
        </p>
      )}
    </div>
  );
}
