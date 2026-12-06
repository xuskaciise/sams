"use client";

import { Check, Plus, Trash2, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  EVENT_PLATFORMS,
  EVENT_WORK_TYPES,
  EVENT_WORK_TYPE_LABEL,
  type EventWorkTypeValue,
} from "@/lib/events";

export interface DeliverableDraft {
  id?: string;
  type: EventWorkTypeValue;
  quantity: number;
  platforms: (typeof EVENT_PLATFORMS)[number][];
  assigneeId: string;
  note: string;
}

export interface MemberOption {
  id: string;
  name: string;
  title: string;
}

const NONE = "none";
const shortType = (t: EventWorkTypeValue) => EVENT_WORK_TYPE_LABEL[t].split(" (")[0];

export function DeliverablesEditor({
  value,
  onChange,
  members,
}: {
  value: DeliverableDraft[];
  onChange: (next: DeliverableDraft[]) => void;
  members: MemberOption[];
}) {
  const typeItems = Object.fromEntries(EVENT_WORK_TYPES.map((t) => [t, shortType(t)]));
  const memberItems = {
    [NONE]: "Cidna (unassigned)",
    ...Object.fromEntries(members.map((m) => [m.id, `${m.name} — ${m.title}`])),
  };

  function update(i: number, patch: Partial<DeliverableDraft>) {
    onChange(value.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  }

  return (
    <div className="flex flex-col gap-2">
      {value.length === 0 && (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
          Nothing to make yet — add e.g. 2× Video, 1× Poster, 1× Reel, each with its owner.
        </p>
      )}
      {value.map((d, i) => (
        <div key={d.id ?? `new-${i}`} className="rounded-xl border border-border bg-card p-3 shadow-xs">
          <div className="grid gap-2 sm:grid-cols-[80px_1fr_1.4fr_auto] sm:items-center">
            <Input
              type="number"
              min={1}
              max={50}
              value={d.quantity}
              onChange={(e) => update(i, { quantity: Math.max(1, Number(e.target.value) || 1) })}
              aria-label="Quantity"
            />
            <Select
              items={typeItems}
              value={d.type}
              onValueChange={(v) => v && update(i, { type: v as EventWorkTypeValue })}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EVENT_WORK_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {shortType(t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              items={memberItems}
              value={d.assigneeId || NONE}
              onValueChange={(v) => update(i, { assigneeId: !v || v === NONE ? "" : v })}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Cidna (unassigned)</SelectItem>
                {members.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name} — {m.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <Trash2 className="size-4 text-destructive" />
              <span className="sr-only">Remove</span>
            </Button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {EVENT_PLATFORMS.map((p) => {
              const on = d.platforms.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() =>
                    update(i, {
                      platforms: on ? d.platforms.filter((x) => x !== p) : [...d.platforms, p],
                    })
                  }
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border text-muted-foreground hover:text-foreground"
                  )}
                >
                  {p}
                </button>
              );
            })}
          </div>
          <Input
            className="mt-2"
            value={d.note}
            onChange={(e) => update(i, { note: e.target.value })}
            placeholder="Faahfaahin (optional) — e.g. 30 ilbiriqsi, 9:16"
          />
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit"
        onClick={() =>
          onChange([...value, { type: "VIDEO", quantity: 1, platforms: [], assigneeId: "", note: "" }])
        }
      >
        <Plus className="size-4" />
        Add something to make
      </Button>
    </div>
  );
}

export interface DeliverableView {
  id: string;
  type: EventWorkTypeValue;
  quantity: number;
  platforms: string[];
  note: string | null;
  assigneeId: string | null;
  assignee: { user: { fullName: string } } | null;
  doneAt: Date | string | null;
  doneBy: { fullName: string } | null;
  doneNote: string | null;
}

// Read-only on the admin side; with `onToggle` each row gets a tick box
// (member side). `meMemberId` highlights the caller's own pieces.
export function DeliverableList({
  items,
  meMemberId,
  onToggle,
  busyId,
}: {
  items: DeliverableView[];
  meMemberId?: string;
  onToggle?: (d: DeliverableView) => void;
  busyId?: string | null;
}) {
  if (items.length === 0) return null;
  return (
    <ul className="mt-2.5 flex flex-col gap-1.5">
      {items.map((d) => {
        const done = !!d.doneAt;
        const mine = !!meMemberId && d.assigneeId === meMemberId;
        return (
          <li
            key={d.id}
            className={cn(
              "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-2.5 py-1.5 text-xs",
              done ? "border-green-200 bg-green-50/70" : mine ? "border-primary/30 bg-brand-soft/60" : "border-border bg-muted/20"
            )}
          >
            {onToggle ? (
              <button
                type="button"
                disabled={busyId === d.id}
                onClick={() => onToggle(d)}
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors disabled:opacity-50",
                  done ? "border-green-500 bg-green-500 text-white" : "border-slate-300 hover:border-green-500"
                )}
                title={done ? "Un-tick" : "Tick as done"}
              >
                {done && <Check className="size-3" strokeWidth={3} />}
              </button>
            ) : (
              <span
                className={cn(
                  "flex size-4 shrink-0 items-center justify-center rounded-full",
                  done ? "bg-green-500 text-white" : "border border-slate-300"
                )}
              >
                {done && <Check className="size-2.5" strokeWidth={3} />}
              </span>
            )}
            <span className={cn("font-semibold", done && "text-green-900")}>
              {d.quantity}× {shortType(d.type)}
            </span>
            {d.platforms.length > 0 && (
              <span className="text-muted-foreground">{d.platforms.join(", ")}</span>
            )}
            <span className={cn("flex items-center gap-1", mine ? "font-semibold text-primary" : "text-muted-foreground")}>
              <User className="size-3" />
              {d.assignee ? (mine ? "Adiga" : d.assignee.user.fullName) : "Cidna"}
            </span>
            {d.note && <span className="text-muted-foreground italic">{d.note}</span>}
            {done && (
              <span className="ml-auto text-green-800">
                ✓ {d.doneBy?.fullName ?? ""}
                {d.doneNote ? ` — ${d.doneNote}` : ""}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
