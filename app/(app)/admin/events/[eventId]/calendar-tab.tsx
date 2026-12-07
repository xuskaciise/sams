"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BulkImportDialog } from "@/components/admin/bulk-import-dialog";
import { EventStatusBadge } from "@/components/events/status-badge";
import { getActionErrorMessage } from "@/lib/action-error";
import {
  EVENT_CONTENT_STATUSES,
  EVENT_PLATFORMS,
  EVENT_STATUS_LABEL,
  EVENT_WORK_TYPE_LABEL,
  formatSomaliDay,
  isoDay,
  type EventContentStatusValue,
} from "@/lib/events";
import { cn } from "@/lib/utils";
import { downloadBase64 } from "@/lib/download";
import { ContentDetails } from "@/components/events/content-details";
import { DeliverableList, DeliverablesEditor, type DeliverableDraft } from "@/components/events/deliverables";
import { createContentItem, deleteContentItem, updateContentItem } from "../actions";
import { AutoAssignButton } from "./auto-assign-dialog";
import {
  confirmContentImport,
  downloadContentImportTemplate,
  exportContentCalendar,
  previewContentImport,
  type ContentImportRow,
} from "../content-import-actions";
import type { ContentItemInput } from "../schema";
import type { EventDetail } from "../queries";

type Item = EventDetail["contentItems"][number];
const NONE = "none";

const IMPORT_COLUMNS = [
  { key: "date", label: "Date" },
  { key: "title", label: "Title" },
  { key: "platform", label: "Platform / Format" },
  { key: "status", label: "Xaalad" },
];

function emptyItem(date: string): ContentItemInput {
  return {
    date,
    title: "",
    contentType: "",
    platform: "",
    assigneeId: "",
    status: "PLANNED",
    notes: "",
    purpose: "",
    script: "",
    posterText: "",
    caption: "",
    cta: "",
    hashtags: "",
    assetsNeeded: "",
    deliverables: [],
  };
}

function toInput(item: Item): ContentItemInput {
  return {
    date: isoDay(new Date(item.date)),
    title: item.title,
    contentType: item.contentType ?? "",
    platform: item.platform ?? "",
    assigneeId: item.assigneeId ?? "",
    status: item.status,
    notes: item.notes ?? "",
    purpose: item.purpose ?? "",
    script: item.script ?? "",
    posterText: item.posterText ?? "",
    caption: item.caption ?? "",
    cta: item.cta ?? "",
    hashtags: item.hashtags ?? "",
    assetsNeeded: item.assetsNeeded ?? "",
    deliverables: item.deliverables.map((d) => ({
      id: d.id,
      type: d.type,
      quantity: d.quantity,
      platforms: d.platforms.filter((p): p is (typeof EVENT_PLATFORMS)[number] =>
        (EVENT_PLATFORMS as readonly string[]).includes(p)
      ),
      assigneeId: d.assigneeId ?? "",
      note: d.note ?? "",
    })),
  };
}

export function CalendarTab({ event }: { event: EventDetail }) {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<EventContentStatusValue | "ALL">("ALL");
  const [dialog, setDialog] = useState<{ id: string | null; values: ContentItemInput } | null>(null);
  const [saving, setSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: event.contentItems.length };
    for (const s of EVENT_CONTENT_STATUSES) c[s] = 0;
    for (const i of event.contentItems) c[i.status]++;
    return c;
  }, [event.contentItems]);

  const groups = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const item of event.contentItems) {
      if (statusFilter !== "ALL" && item.status !== statusFilter) continue;
      const key = isoDay(new Date(item.date));
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    }
    return [...map.entries()];
  }, [event.contentItems, statusFilter]);

  const today = new Date().toISOString().slice(0, 10);
  const defaultDate = isoDay(new Date(event.startsAt)) > today ? today : isoDay(new Date(event.startsAt));

  function set<K extends keyof ContentItemInput>(key: K, value: ContentItemInput[K]) {
    setDialog((d) => (d ? { ...d, values: { ...d.values, [key]: value } } : d));
  }

  async function save() {
    if (!dialog) return;
    setSaving(true);
    try {
      if (dialog.id) await updateContentItem(dialog.id, dialog.values);
      else await createContentItem(event.id, dialog.values);
      toast.success(dialog.id ? "Saved." : "Added to the calendar.");
      setDialog(null);
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not save. Check the date and title."));
    } finally {
      setSaving(false);
    }
  }

  async function remove(item: Item) {
    if (!window.confirm(`Delete "${item.title}"?`)) return;
    try {
      await deleteContentItem(item.id);
      toast.success("Deleted.");
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not delete."));
    }
  }

  const filters: (EventContentStatusValue | "ALL")[] = ["ALL", ...EVENT_CONTENT_STATUSES];
  const memberOptions = event.members.map((m) => ({ id: m.id, name: m.user.fullName, title: m.title }));
  const memberItems = {
    [NONE]: "Unassigned",
    ...Object.fromEntries(memberOptions.map((m) => [m.id, `${m.name} — ${m.title}`])),
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {filters.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setStatusFilter(f)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                statusFilter === f
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              )}
            >
              {f === "ALL" ? "Dhammaan (All)" : EVENT_STATUS_LABEL[f]}
              <span className="ml-1.5 opacity-70">{counts[f]}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={event.contentItems.length === 0}
            onClick={async () => {
              try {
                const { base64, fileName } = await exportContentCalendar(event.id);
                downloadBase64(base64, fileName, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
              } catch (error) {
                toast.error(getActionErrorMessage(error, "Could not export."));
              }
            }}
          >
            <Download className="size-4" />
            Export Excel
          </Button>
          <AutoAssignButton
            eventId={event.id}
            disabled={event.contentItems.length === 0 || event.members.length === 0}
          />
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <FileSpreadsheet className="size-4" />
            Import Excel
          </Button>
          <Button onClick={() => setDialog({ id: null, values: emptyItem(defaultDate) })}>
            <Plus className="size-4" />
            Add day
          </Button>
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-14 text-center text-sm text-muted-foreground">
          {event.contentItems.length === 0
            ? "The content calendar is empty. Add days one by one, or import your Excel sheet."
            : "Nothing with this status."}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map(([day, items]) => (
            <div key={day} className="grid gap-3 md:grid-cols-[130px_1fr]">
              <div className="flex items-baseline gap-2 md:flex-col md:gap-0 md:pt-3">
                <span className="text-sm font-semibold" style={{ color: event.primaryColor }}>
                  {formatSomaliDay(day)}
                </span>
                <span className="text-xs text-muted-foreground">{day}</span>
              </div>
              <div className="flex flex-col gap-2">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className={cn(
                      "group flex flex-col gap-2 rounded-xl border border-border bg-card p-4 shadow-sm transition-shadow hover:shadow-md sm:flex-row sm:items-start sm:justify-between",
                      item.status === "DONE" && "bg-green-50/40"
                    )}
                    style={{ borderLeft: `4px solid ${item.status === "DONE" ? "#22c55e" : event.primaryColor}` }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {item.status === "DONE" && <CheckCircle2 className="size-4 text-green-600" />}
                        <p className="font-medium">{item.title}</p>
                      </div>
                      {item.purpose && (
                        <p className="mt-0.5 text-sm text-muted-foreground">{item.purpose}</p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {item.contentType && (
                          <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground/80">
                            {item.contentType}
                          </span>
                        )}
                        {item.platform && <span>{item.platform}</span>}
                        <span>
                          {item.assignee ? `👤 ${item.assignee.user.fullName}` : "Unassigned"}
                        </span>
                        {item.script && (
                          <span className="flex items-center gap-1">
                            <FileText className="size-3" /> Storyboard
                          </span>
                        )}
                        {item.posterText && (
                          <span className="flex items-center gap-1">
                            <ImageIcon className="size-3" /> Shaashad
                          </span>
                        )}
                      </div>
                      {item.status === "DONE" && (item.workType || item.workNote) && (
                        <p className="mt-2 text-xs text-green-800">
                          ✓ {item.workType ? EVENT_WORK_TYPE_LABEL[item.workType] : "Done"}
                          {item.workNote ? ` — ${item.workNote}` : ""}
                          {item.completedBy ? ` · ${item.completedBy.fullName}` : ""}
                        </p>
                      )}
                      {item.notes && <p className="mt-1.5 text-xs text-muted-foreground">{item.notes}</p>}
                      <DeliverableList items={item.deliverables} />
                      <ContentDetails item={item} />
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <EventStatusBadge status={item.status} />
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setDialog({ id: item.id, values: toInput(item) })}
                      >
                        <Pencil className="size-4" />
                        <span className="sr-only">Edit</span>
                      </Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => remove(item)}>
                        <Trash2 className="size-4 text-destructive" />
                        <span className="sr-only">Delete</span>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{dialog?.id ? "Edit calendar day" : "Add to the calendar"}</DialogTitle>
          </DialogHeader>
          {dialog && (
            <div className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
                <div className="flex flex-col gap-1.5">
                  <Label>Date</Label>
                  <Input type="date" value={dialog.values.date} onChange={(e) => set("date", e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Mawduuca</Label>
                  <Input
                    value={dialog.values.title}
                    onChange={(e) => set("title", e.target.value)}
                    placeholder="e.g. Teaser video announcing the event"
                  />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label>Content type</Label>
                  <Input
                    list="content-type-suggestions"
                    value={dialog.values.contentType ?? ""}
                    onChange={(e) => set("contentType", e.target.value)}
                    placeholder="Video, Poster, Reel…"
                  />
                  <datalist id="content-type-suggestions">
                    {Object.values(EVENT_WORK_TYPE_LABEL).map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Platform / Format</Label>
                  <Input
                    value={dialog.values.platform ?? ""}
                    onChange={(e) => set("platform", e.target.value)}
                    placeholder="Instagram Reel 9:16 · 30 ilbiriqsi"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Mas&apos;uulka maalinta (lead)</Label>
                  <Select
                    items={memberItems}
                    value={dialog.values.assigneeId || NONE}
                    onValueChange={(v) => set("assigneeId", !v || v === NONE ? "" : v)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Unassigned</SelectItem>
                      {event.members.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.user.fullName} — {m.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Status</Label>
                  <Select
                    items={EVENT_STATUS_LABEL}
                    value={dialog.values.status}
                    onValueChange={(v) => set("status", (v ?? "PLANNED") as EventContentStatusValue)}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {EVENT_CONTENT_STATUSES.map((s) => (
                        <SelectItem key={s} value={s}>
                          {EVENT_STATUS_LABEL[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex flex-col gap-2 rounded-xl border border-primary/20 bg-brand-soft/40 p-3">
                <div>
                  <Label>Waxa la samaynayo (what to make)</Label>
                  <p className="text-xs text-muted-foreground">
                    Each piece has its own quantity, platforms and owner — the day is done when every piece is ticked.
                  </p>
                </div>
                <DeliverablesEditor
                  value={dialog.values.deliverables as DeliverableDraft[]}
                  onChange={(next) =>
                    set(
                      "deliverables",
                      next.map((d) => ({ ...d, quantity: d.quantity }))
                    )
                  }
                  members={memberOptions}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Ujeeddada post-ka</Label>
                <Input value={dialog.values.purpose ?? ""} onChange={(e) => set("purpose", e.target.value)} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label>Fikradda muuqaalka / Storyboard</Label>
                  <Textarea
                    rows={6}
                    value={dialog.values.script ?? ""}
                    onChange={(e) => set("script", e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Qoraalka shaashadda / Codka</Label>
                  <Textarea
                    rows={6}
                    value={dialog.values.posterText ?? ""}
                    onChange={(e) => set("posterText", e.target.value)}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Caption</Label>
                <Textarea rows={5} value={dialog.values.caption ?? ""} onChange={(e) => set("caption", e.target.value)} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label>CTA</Label>
                  <Input value={dialog.values.cta ?? ""} onChange={(e) => set("cta", e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Hashtags</Label>
                  <Input value={dialog.values.hashtags ?? ""} onChange={(e) => set("hashtags", e.target.value)} />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Agabka / Xogta loo baahan yahay</Label>
                <Textarea
                  rows={2}
                  value={dialog.values.assetsNeeded ?? ""}
                  onChange={(e) => set("assetsNeeded", e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Notes</Label>
                <Textarea rows={2} value={dialog.values.notes ?? ""} onChange={(e) => set("notes", e.target.value)} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BulkImportDialog<ContentImportRow>
        open={importOpen}
        onOpenChange={setImportOpen}
        title="Import content calendar"
        description="Upload your content calendar sheet as-is (Taariikh, Mawduuca, Storyboard, Caption, Hashtags, Xaalad…). Download the template to see every column."
        columns={IMPORT_COLUMNS}
        onDownloadTemplate={downloadContentImportTemplate}
        onPreview={(fd) => previewContentImport(event.id, fd)}
        onConfirm={async (rows, fileName) => {
          const res = await confirmContentImport(event.id, rows, fileName);
          router.refresh();
          return res;
        }}
      />
    </div>
  );
}
