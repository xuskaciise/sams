"use client";

import type { CSSProperties, ReactNode } from "react";
import { toast as sonner, type ExternalToast } from "sonner";
import { Trash2 } from "lucide-react";

// The ONE place every app toast goes through (import { toast } from
// "@/lib/toast", never straight from "sonner"). It gives each kind a short
// bold heading with the caller's text underneath, a type-specific duration
// (errors stay longer) and a "deleted" look for removals. Styling lives in
// app/globals.css (.sams-toast) and components/ui/sonner.tsx.

type Message = ReactNode;
type Kind = "success" | "deleted" | "error" | "warning" | "info";

const HEADING: Record<Kind, string> = {
  success: "Saved",
  deleted: "Deleted",
  error: "Something went wrong",
  warning: "Heads up",
  info: "Note",
};

const DURATION: Record<Kind, number> = {
  success: 4000,
  deleted: 4000,
  error: 6500,
  warning: 5500,
  info: 4500,
};

// "Room deleted.", "Removed from the team.", "Deactivated." …
const DELETE_PATTERN = /\b(delet|remov|deactivat|cleared|dropped|revoked|unassign)/i;

// "Event saved." -> heading "Saved"; "Copied." -> "Done". A message that is
// already one or two words is shown as the heading on its own.
function successHeading(message: Message): string {
  if (typeof message !== "string") return HEADING.success;
  if (/signed in|welcome/i.test(message)) return "Welcome back";
  if (/\b(sav|updat)/i.test(message)) return "Saved";
  if (/\b(creat|add|register|generat|import)/i.test(message)) return "Created";
  if (/\b(sent|queued|shar|publish)/i.test(message)) return "Sent";
  return "Done";
}

function errorHeading(message: Message): string {
  if (typeof message !== "string") return HEADING.error;
  if (/locked/i.test(message)) return "Account locked";
  if (/(username|email).*password|password.*(username|email)/i.test(message)) return "Sign-in failed";
  if (/expired|inactivity|session/i.test(message)) return "Session expired";
  if (/invalid|incorrect|wrong|must be|required|format/i.test(message)) return "Check your input";
  if (/permission|not allowed|forbidden|access/i.test(message)) return "Not allowed";
  if (/already|exists|taken|duplicate|conflict/i.test(message)) return "Already exists";
  if (/not found/i.test(message)) return "Not found";
  return HEADING.error;
}

function show(kind: Kind, message: Message, data?: ExternalToast) {
  const options: ExternalToast = {
    duration: DURATION[kind],
    ...data,
    style: { "--sams-duration": `${data?.duration ?? DURATION[kind]}ms`, ...data?.style } as CSSProperties,
  };
  const short = typeof message === "string" && message.split(/\s+/).length <= 2;

  // Caller already supplied a description: their message IS the heading.
  const [title, description] =
    data?.description || short
      ? [message, data?.description]
      : [
          kind === "success"
            ? successHeading(message)
            : kind === "error"
              ? errorHeading(message)
              : HEADING[kind],
          message,
        ];

  switch (kind) {
    case "deleted":
      return sonner.success(title, {
        ...options,
        description,
        icon: <Trash2 className="size-[18px]" />,
        className: ["sams-toast-deleted", data?.className].filter(Boolean).join(" "),
      });
    case "success":
      return sonner.success(title, { ...options, description });
    case "error":
      return sonner.error(title, { ...options, description });
    case "warning":
      return sonner.warning(title, { ...options, description });
    case "info":
      return sonner.info(title, { ...options, description });
  }
}

function success(message: Message, data?: ExternalToast) {
  const kind = typeof message === "string" && DELETE_PATTERN.test(message) ? "deleted" : "success";
  return show(kind, message, data);
}

export const toast = Object.assign((message: Message, data?: ExternalToast) => show("info", message, data), {
  success,
  deleted: (message: Message, data?: ExternalToast) => show("deleted", message, data),
  error: (message: Message, data?: ExternalToast) => show("error", message, data),
  warning: (message: Message, data?: ExternalToast) => show("warning", message, data),
  info: (message: Message, data?: ExternalToast) => show("info", message, data),
  loading: sonner.loading,
  promise: sonner.promise,
  dismiss: sonner.dismiss,
  message: sonner.message,
});
