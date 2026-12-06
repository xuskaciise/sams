import { cn } from "@/lib/utils";
import { EVENT_STATUS_LABEL, type EventContentStatusValue } from "@/lib/events";

const STYLE: Record<EventContentStatusValue, string> = {
  PLANNED: "bg-slate-100 text-slate-700 ring-slate-200",
  AWAITING_ASSETS: "bg-amber-50 text-amber-800 ring-amber-200",
  AWAITING_CONFIRMATION: "bg-sky-50 text-sky-800 ring-sky-200",
  DONE: "bg-green-50 text-green-800 ring-green-200",
};

const DOT: Record<EventContentStatusValue, string> = {
  PLANNED: "bg-slate-400",
  AWAITING_ASSETS: "bg-amber-500",
  AWAITING_CONFIRMATION: "bg-sky-500",
  DONE: "bg-green-500",
};

export function EventStatusBadge({
  status,
  className,
}: {
  status: EventContentStatusValue;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
        STYLE[status],
        className
      )}
    >
      <span className={cn("size-1.5 rounded-full", DOT[status])} />
      {EVENT_STATUS_LABEL[status]}
    </span>
  );
}
