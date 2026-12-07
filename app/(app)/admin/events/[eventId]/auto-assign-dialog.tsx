"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { Loader2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getActionErrorMessage } from "@/lib/action-error";
import { autoAssignEventContent, previewAutoAssign, type AutoAssignPreview } from "../actions";

// Gives every open day a Video + Poster and hands each piece to the right
// person by title (video -> video editors, poster -> designer, …), least
// busy first; day leads go to the coordinators.
export function AutoAssignButton({ eventId, disabled }: { eventId: string; disabled?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [overwrite, setOverwrite] = useState(false);
  const [preview, setPreview] = useState<AutoAssignPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading flag for the fetch below
    setLoading(true);
    previewAutoAssign(eventId, overwrite)
      .then((p) => !cancelled && setPreview(p))
      .catch((error) => {
        if (cancelled) return;
        toast.error(getActionErrorMessage(error, "Could not prepare the plan."));
        setOpen(false);
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [open, overwrite, eventId]);

  async function apply() {
    setSaving(true);
    try {
      const r = await autoAssignEventContent(eventId, overwrite);
      toast.success(
        `Done — ${r.addedPieces} new piece(s) added, ${r.assignedPieces} assigned, ${r.assignedLeads} day lead(s) set.`
      );
      setOpen(false);
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not auto-assign."));
    } finally {
      setSaving(false);
    }
  }

  const nothingToDo =
    preview && preview.addedPieces === 0 && preview.assignedPieces === 0 && preview.assignedLeads === 0;

  return (
    <>
      <Button variant="outline" disabled={disabled} onClick={() => setOpen(true)}>
        <Wand2 className="size-4" />
        Auto-assign
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Auto-assign by title</DialogTitle>
            <DialogDescription>
              Every day that isn&apos;t done gets a Video and a Poster. Each piece goes to whoever&apos;s
              title fits (Video → video editors, Poster → graphic designer, TikTok/Reel → TikTok
              creative), least busy first. Coordinators lead the days. Finished work is never touched.
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-start gap-2">
            <Checkbox id="aa-overwrite" checked={overwrite} onCheckedChange={(v) => setOverwrite(!!v)} />
            <Label htmlFor="aa-overwrite" className="text-sm leading-snug font-normal">
              Re-assign everything that is still open (otherwise only fill the gaps)
            </Label>
          </div>

          {loading || !preview ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Preparing…
            </div>
          ) : (
            <div className="flex flex-col gap-3 text-sm">
              <p>
                <strong>{preview.addedPieces}</strong> new piece(s) to add ·{" "}
                <strong>{preview.assignedPieces}</strong> to assign ·{" "}
                <strong>{preview.assignedLeads}</strong> day lead(s)
              </p>
              {preview.unassignable > 0 && (
                <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  {preview.unassignable} piece(s) have nobody whose title fits — they stay unassigned.
                </p>
              )}
              <div className="rounded-lg border border-border">
                <p className="border-b border-border px-3 py-2 text-xs font-semibold text-muted-foreground">
                  Open pieces per person afterwards
                </p>
                <ul className="divide-y divide-border">
                  {preview.perMember.map((m) => (
                    <li key={m.memberId} className="flex items-center justify-between px-3 py-1.5">
                      <span>
                        {m.name} <span className="text-xs text-muted-foreground">— {m.title}</span>
                      </span>
                      <span className="font-semibold tabular-nums">{m.openPieces}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={apply} disabled={saving || loading || !preview || !!nothingToDo}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              {nothingToDo ? "Nothing to change" : "Apply"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
