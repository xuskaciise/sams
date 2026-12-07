"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { Crown, KeyRound, Loader2, MoreHorizontal, Pencil, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { getActionErrorMessage } from "@/lib/action-error";
import { EVENT_MEMBER_TEMP_PASSWORD } from "@/lib/events";
import {
  addEventMember,
  removeEventMember,
  resetEventMemberPassword,
  updateEventMemberTitle,
  setEventMemberCoordinator,
} from "../actions";
import { memberSchema } from "../schema";
import type { EventDetail } from "../queries";

const TITLE_SUGGESTIONS = [
  "Event Lead",
  "Content Creator",
  "Videographer",
  "Graphic Designer",
  "Photographer",
  "Social Media Manager",
  "Script Writer",
  "Coordinator",
];

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function TeamTab({ event }: { event: EventDetail }) {
  const router = useRouter();
  const [form, setForm] = useState({ fullName: "", phoneNumber: "", title: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<{ name: string; username: string; fresh: boolean } | null>(null);
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const parsed = memberSchema.safeParse(form);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.message;
      setErrors(next);
      return;
    }
    setAdding(true);
    try {
      const res = await addEventMember(event.id, form);
      setCreated({ name: form.fullName, username: res.username, fresh: res.accountCreated });
      setForm({ fullName: "", phoneNumber: "", title: "" });
      setErrors({});
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not add this person."));
    } finally {
      setAdding(false);
    }
  }

  async function toggleCoordinator(memberId: string, value: boolean) {
    try {
      await setEventMemberCoordinator(memberId, value);
      toast.success(value ? "Now a coordinator — they can see the team report." : "No longer a coordinator.");
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not update."));
    }
  }

  async function saveTitle() {
    if (!editing) return;
    try {
      await updateEventMemberTitle(editing.id, { title: editing.title });
      toast.success("Title updated.");
      setEditing(null);
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not update the title."));
    }
  }

  async function remove(memberId: string, name: string) {
    if (!window.confirm(`Remove ${name} from this event? Their calendar items become unassigned.`)) return;
    try {
      await removeEventMember(memberId);
      toast.success(`${name} removed.`);
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not remove this person."));
    }
  }

  async function reset(memberId: string, name: string) {
    if (!window.confirm(`Reset ${name}'s password to "${EVENT_MEMBER_TEMP_PASSWORD}"? They will have to change it at login.`)) return;
    try {
      await resetEventMemberPassword(memberId);
      toast.success(`Password reset to "${EVENT_MEMBER_TEMP_PASSWORD}".`);
      router.refresh();
    } catch (error) {
      toast.error(getActionErrorMessage(error, "Could not reset the password."));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <form
        onSubmit={add}
        className="rounded-2xl border border-border bg-card p-5 shadow-sm"
      >
        <div className="mb-4 flex items-center gap-2">
          <UserPlus className="size-4 text-primary" />
          <p className="text-sm font-semibold">Add someone to the team</p>
        </div>
        <div className="grid gap-4 md:grid-cols-[1.2fr_1fr_1fr_auto] md:items-start">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="m-name">Full name</Label>
            <Input
              id="m-name"
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              placeholder="e.g. Hodan Ahmed"
              aria-invalid={!!errors.fullName}
            />
            {errors.fullName && <p className="text-xs text-destructive">{errors.fullName}</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="m-phone">
              Phone number <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input
              id="m-phone"
              inputMode="tel"
              value={form.phoneNumber}
              onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
              placeholder="252634001234"
              aria-invalid={!!errors.phoneNumber}
            />
            {errors.phoneNumber && <p className="text-xs text-destructive">{errors.phoneNumber}</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="m-title">Title</Label>
            <Input
              id="m-title"
              list="event-title-suggestions"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. Videographer"
              aria-invalid={!!errors.title}
            />
            <datalist id="event-title-suggestions">
              {TITLE_SUGGESTIONS.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
            {errors.title && <p className="text-xs text-destructive">{errors.title}</p>}
          </div>
          <Button type="submit" disabled={adding} className="md:mt-[22px]">
            {adding ? <Loader2 className="size-4 animate-spin" /> : <UserPlus className="size-4" />}
            Add
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          They sign in with their phone number (or, if you leave it empty, a username made from their
          name — e.g. <span className="font-mono">amoore</span>) and the password{" "}
          <span className="rounded bg-muted px-1.5 py-0.5 font-mono font-semibold text-foreground">
            {EVENT_MEMBER_TEMP_PASSWORD}
          </span>
          , and are asked to choose their own password straight away.
        </p>
      </form>

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <Table>
          <TableHeader className="bg-muted/40">
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Login</TableHead>
              <TableHead>Title</TableHead>
              <TableHead>Account</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {event.members.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                  No one on the team yet.
                </TableCell>
              </TableRow>
            )}
            {event.members.map((m) => {
              const eventOnly = m.user.userRoles.every((ur) => ur.role.name === "EVENT_MEMBER");
              return (
                <TableRow key={m.id}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <span
                        className="flex size-8 items-center justify-center rounded-full text-xs font-semibold"
                        style={{ background: event.primaryColor, color: "#fff" }}
                      >
                        {initials(m.user.fullName)}
                      </span>
                      <span className="font-medium">{m.user.fullName}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className="font-mono text-xs font-semibold">{m.user.username}</span>
                    {m.phoneNumber && m.phoneNumber !== m.user.username && (
                      <span className="block text-xs text-muted-foreground">{m.phoneNumber}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {m.title}
                    {m.isCoordinator && (
                      <Badge variant="outline" className="ml-2 gap-1 border-amber-300 text-amber-800">
                        <Crown className="size-3" /> Coordinator
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    {!m.user.isActive ? (
                      <Badge variant="outline">Deactivated</Badge>
                    ) : m.user.mustChangePw ? (
                      <Badge variant="draft">Not signed in yet</Badge>
                    ) : (
                      <Badge variant="published">Active</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" />}>
                        <MoreHorizontal className="size-4" />
                        <span className="sr-only">Actions</span>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setEditing({ id: m.id, title: m.title })}>
                          <Pencil className="size-4" />
                          Edit title
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => toggleCoordinator(m.id, !m.isCoordinator)}>
                          <Crown className="size-4" />
                          {m.isCoordinator ? "Remove coordinator" : "Make coordinator (sees the report)"}
                        </DropdownMenuItem>
                        {eventOnly && (
                          <DropdownMenuItem onClick={() => reset(m.id, m.user.fullName)}>
                            <KeyRound className="size-4" />
                            Reset password to {EVENT_MEMBER_TEMP_PASSWORD}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          variant="destructive"
                          onClick={() => remove(m.id, m.user.fullName)}
                        >
                          <Trash2 className="size-4" />
                          Remove from event
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!created} onOpenChange={(o) => !o && setCreated(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{created?.fresh ? "Account created" : "Added to the team"}</DialogTitle>
            <DialogDescription>
              {created?.fresh
                ? `Share these sign-in details with ${created?.name}.`
                : `${created?.name} already had an account — they keep their current password.`}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 rounded-xl bg-muted/50 p-4 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Username</span>
              <span className="font-mono font-semibold">{created?.username}</span>
            </div>
            {created?.fresh && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Password</span>
                <span className="font-mono font-semibold">{EVENT_MEMBER_TEMP_PASSWORD}</span>
              </div>
            )}
          </div>
          {created?.fresh && (
            <p className="text-xs text-muted-foreground">
              At first sign-in they must choose a new password.
            </p>
          )}
          <DialogFooter>
            <Button onClick={() => setCreated(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit title</DialogTitle>
          </DialogHeader>
          <Input
            list="event-title-suggestions"
            value={editing?.title ?? ""}
            onChange={(e) => editing && setEditing({ ...editing, title: e.target.value })}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button onClick={saveTitle}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
