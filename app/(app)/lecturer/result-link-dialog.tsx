"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  Power,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/lib/toast";
import { getActionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import {
  getOrCreateResultLink,
  regenerateResultLink,
  setResultLinkEnabled,
  setResultLinkRequirePhone,
  type ResultLinkState,
} from "./result-links-actions";

// The "Results link" button + dialog on a My Courses course card. Opening it
// creates the link on first use; from here the lecturer copies it, shares it
// to WhatsApp (phone-less wa.me link — WhatsApp picks the chat/group),
// regenerates it (old URL stops working) or turns it off.
export function ResultLinkButton({
  courseId,
  semesterId,
  courseName,
  classCount,
  initial,
  compact = false,
  label,
  className,
}: {
  courseId: string;
  semesterId: string;
  courseName: string;
  classCount: number;
  initial: ResultLinkState | null;
  compact?: boolean;
  label?: string;
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<ResultLinkState | null>(initial);
  const [busy, setBusy] = useState<null | "open" | "regen" | "toggle" | "phone">(null);
  const [copied, setCopied] = useState(false);

  const url = link && typeof window !== "undefined" ? `${window.location.origin}/r/${link.token}` : "";

  async function openDialog() {
    setOpen(true);
    if (link) return;
    setBusy("open");
    try {
      setLink(await getOrCreateResultLink({ courseId, semesterId }));
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not create the link. Try again."));
      setOpen(false);
    } finally {
      setBusy(null);
    }
  }

  async function copy() {
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    toast.success("Link copied.");
    setTimeout(() => setCopied(false), 2000);
  }

  async function regenerate() {
    if (!window.confirm("Make a new link? The current link will stop working for anyone who has it.")) return;
    setBusy("regen");
    try {
      setLink(await regenerateResultLink({ courseId, semesterId }));
      toast.success("New link created — share it again.");
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not regenerate. Try again."));
    } finally {
      setBusy(null);
    }
  }

  async function toggle() {
    if (!link) return;
    setBusy("toggle");
    try {
      setLink(await setResultLinkEnabled({ courseId, semesterId, enabled: link.disabled }));
      toast.success(link.disabled ? "Link turned on." : "Link turned off.");
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not update the link. Try again."));
    } finally {
      setBusy(null);
    }
  }

  async function togglePhone() {
    if (!link) return;
    setBusy("phone");
    try {
      setLink(
        await setResultLinkRequirePhone({ courseId, semesterId, requirePhone: !link.requirePhone })
      );
      toast.success(link.requirePhone ? "Student ID alone now opens marks." : "Phone digits are now required.");
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not update the link. Try again."));
    } finally {
      setBusy(null);
    }
  }

  const shareText = `${courseName} — check your marks here (enter your student ID${link?.requirePhone ? " and the last 4 digits of your phone" : ""}): ${url}`;

  return (
    <>
      <Button
        variant="outline"
        size={compact ? "sm" : "default"}
        onClick={openDialog}
        title="Public results link"
        className={cn(
          link && !link.disabled && "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100",
          className
        )}
      >
        <Link2 className="size-4" />
        {label ?? (compact ? "Link" : "Results link")}
        {link && !link.disabled && <span className="size-1.5 rounded-full bg-emerald-500" />}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Link2 className="size-4" />
              </span>
              Public results link
            </DialogTitle>
          </DialogHeader>

          {busy === "open" || !link ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Preparing link…
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                One link for <span className="font-medium text-foreground">{courseName}</span> across all{" "}
                {classCount} class{classCount === 1 ? "" : "es"}. Students open it, enter their student ID
                {link.requirePhone ? " and the last 4 digits of their phone" : ""}, and see their own{" "}
                <b>published</b> marks for every assessment.
              </p>

              <div
                className={cn(
                  "flex items-center gap-2 rounded-xl border p-2 pl-3",
                  link.disabled ? "border-dashed bg-muted/40" : "border-border bg-muted/30"
                )}
              >
                <span className={cn("min-w-0 flex-1 truncate font-mono text-sm", link.disabled && "line-through opacity-60")}>
                  {url}
                </span>
                <Button size="sm" onClick={copy} disabled={link.disabled}>
                  {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  disabled={link.disabled}
                  nativeButton={false}
                  render={<a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer" />}
                >
                  <WhatsAppIcon /> Share on WhatsApp
                </Button>
                <Button
                  variant="outline"
                  disabled={link.disabled}
                  nativeButton={false}
                  render={<a href={url} target="_blank" rel="noreferrer" />}
                >
                  <ExternalLink className="size-4" /> Open page
                </Button>
                <Button variant="outline" onClick={regenerate} disabled={busy !== null}>
                  {busy === "regen" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
                  New link
                </Button>
                <Button
                  variant="outline"
                  onClick={toggle}
                  disabled={busy !== null}
                  className={link.disabled ? "text-emerald-700" : "text-red-600"}
                >
                  {busy === "toggle" ? <Loader2 className="size-4 animate-spin" /> : <Power className="size-4" />}
                  {link.disabled ? "Turn on" : "Turn off"}
                </Button>
              </div>

              <button
                type="button"
                onClick={togglePhone}
                disabled={busy !== null}
                className="flex items-center gap-3 rounded-xl border border-border p-3 text-left transition-colors hover:bg-muted/40"
              >
                <span
                  className={cn(
                    "relative h-6 w-11 shrink-0 rounded-full transition-colors",
                    link.requirePhone ? "bg-primary" : "bg-muted-foreground/30"
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-0.5 size-5 rounded-full bg-white shadow transition-all",
                      link.requirePhone ? "left-[22px]" : "left-0.5"
                    )}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">Require phone digits</span>
                  <span className="block text-xs text-muted-foreground">
                    {link.requirePhone
                      ? "Students must also enter the last 4 digits of their phone — classmates can't see each other's marks."
                      : "Off: the student ID alone opens the marks, so anyone with the link can look up any ID."}
                  </span>
                </span>
                {busy === "phone" && <Loader2 className="size-4 animate-spin" />}
              </button>

              <div className="flex gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
                <ShieldCheck className="size-4 shrink-0" />
                Draft marks never appear — only published ones. Lookups are rate-limited per device.
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 fill-[#25D366]" aria-hidden>
      <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.64.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.7.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35zM12.05 21.5h-.01a9.4 9.4 0 0 1-4.8-1.31l-.34-.2-3.57.93.95-3.48-.22-.36a9.38 9.38 0 0 1-1.44-5.01c0-5.19 4.23-9.41 9.43-9.41 2.52 0 4.88.98 6.66 2.76a9.35 9.35 0 0 1 2.76 6.66c0 5.19-4.23 9.42-9.43 9.42zm8.03-17.45A11.27 11.27 0 0 0 12.05.72C5.8.72.7 5.8.7 12.06c0 2 .52 3.95 1.52 5.67L.6 23.28l5.68-1.49a11.3 11.3 0 0 0 5.76 1.47h.01c6.25 0 11.34-5.08 11.34-11.33 0-3.03-1.18-5.88-3.31-8z" />
    </svg>
  );
}
