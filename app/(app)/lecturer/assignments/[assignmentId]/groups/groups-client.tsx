"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import {
  ArrowLeft,
  Copy,
  Crown,
  ExternalLink,
  Link2,
  Lock,
  LockOpen,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  UsersRound,
} from "lucide-react";
import type { Student, StudentGroup, GroupMember } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { getActionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import {
  createGroup,
  updateGroup,
  deleteGroup,
  addGroupMember,
  removeGroupMember,
  getOrCreateSignupLink,
  setSignupLinkOpen,
  regenerateSignupLink,
} from "./actions";

type GroupWithMembers = StudentGroup & {
  members: (GroupMember & { student: Student })[];
};
type EnrollmentWithStudent = { id: string; student: Student };
type SignupLink = { token: string; isOpen: boolean };

function errorText(error: unknown) {
  if (error instanceof Error) {
    if (error.message === "ALREADY_IN_GROUP") return "That student is already in a group for this course.";
    if (error.message === "GROUP_NAME_TAKEN") return "A group with this name already exists.";
    if (error.message === "HAS_PUBLISHED_RESULTS")
      return "This group has published results, so it can't be deleted.";
  }
  return getActionErrorMessage(error, "Something went wrong. Please try again.");
}

export function GroupsClient({
  assignmentId,
  groups,
  enrollments,
  courseName,
  className,
  semesterName,
  origin,
  initialLink,
}: {
  assignmentId: string;
  groups: GroupWithMembers[];
  enrollments: EnrollmentWithStudent[];
  courseName: string;
  className: string;
  semesterName: string;
  origin: string;
  initialLink: SignupLink | null;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const refresh = () => startTransition(() => router.refresh());

  const [editing, setEditing] = useState<GroupWithMembers | "new" | null>(null);
  const [form, setForm] = useState({ name: "", capacity: "", leader: "" });
  const [saving, setSaving] = useState(false);
  const [busyGroupId, setBusyGroupId] = useState<string | null>(null);
  const [addSelections, setAddSelections] = useState<Record<string, string>>({});
  const [link, setLink] = useState<SignupLink | null>(initialLink);
  const [linkBusy, setLinkBusy] = useState(false);

  const groupedStudentIds = new Set(groups.flatMap((g) => g.members.map((m) => m.studentId)));
  const unassigned = enrollments.filter((e) => !groupedStudentIds.has(e.student.id));
  const studentItem = (s: Student) => ({ value: s.id, label: `${s.studentNo} — ${s.fullName}` });
  const url = link ? `${origin}/g/${link.token}` : "";

  function openCreate() {
    setForm({ name: `Group ${groups.length + 1}`, capacity: "", leader: "" });
    setEditing("new");
  }
  function openEdit(g: GroupWithMembers) {
    setForm({ name: g.name, capacity: g.capacity ? String(g.capacity) : "", leader: g.leaderStudentId ?? "" });
    setEditing(g);
  }

  // Leader choices: anyone not in a group yet, plus this group's own members.
  const leaderItems =
    editing && editing !== "new"
      ? [...editing.members.map((m) => studentItem(m.student)), ...unassigned.map((e) => studentItem(e.student))]
      : unassigned.map((e) => studentItem(e.student));

  async function onSave() {
    if (!form.name.trim() || !editing) return;
    const input = {
      name: form.name.trim(),
      capacity: form.capacity.trim() ? Number(form.capacity) : null,
      leaderStudentId: form.leader || null,
    };
    setSaving(true);
    try {
      if (editing === "new") {
        await createGroup(assignmentId, input);
        toast.success("Group created.");
      } else {
        await updateGroup(assignmentId, editing.id, input);
        toast.success("Group saved.");
      }
      setEditing(null);
      refresh();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setSaving(false);
    }
  }

  async function onDeleteGroup(groupId: string) {
    if (!window.confirm("Delete this group and remove all its members?")) return;
    setBusyGroupId(groupId);
    try {
      await deleteGroup(assignmentId, groupId);
      toast.deleted("Group deleted.");
      refresh();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusyGroupId(null);
    }
  }

  async function onAddMember(groupId: string) {
    const studentId = addSelections[groupId];
    if (!studentId) return;
    setBusyGroupId(groupId);
    try {
      await addGroupMember(assignmentId, groupId, studentId);
      toast.success("Member added.");
      setAddSelections((prev) => ({ ...prev, [groupId]: "" }));
      refresh();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusyGroupId(null);
    }
  }

  async function onRemoveMember(groupId: string, memberId: string) {
    setBusyGroupId(groupId);
    try {
      await removeGroupMember(assignmentId, memberId);
      toast.deleted("Member removed.");
      refresh();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusyGroupId(null);
    }
  }

  async function linkAction(fn: () => Promise<SignupLink>, done?: string) {
    setLinkBusy(true);
    try {
      setLink(await fn());
      if (done) toast.success(done);
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setLinkBusy(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(url);
    toast.success("Link copied.");
  }

  const shareText = `${courseName} — ${className}: choose your group here. Enter your student ID and pick a group:\n${url}`;

  return (
    <div className="flex flex-col gap-6">
      <Link
        href={`/lecturer/assignments/${assignmentId}`}
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Back to the class
      </Link>

      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-xs md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold">Groups</h1>
          <p className="text-sm text-muted-foreground">
            {courseName} · {className} · {semesterName}
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-md bg-muted px-2 py-1">
              <b>{groups.length}</b> groups
            </span>
            <span className="rounded-md bg-muted px-2 py-1">
              <b>{enrollments.length - unassigned.length}</b> of {enrollments.length} students in a group
            </span>
          </div>
        </div>
        <Button onClick={openCreate}>
          <Plus className="size-4" /> Create group
        </Button>
      </section>

      {/* Sign-up link */}
      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 shadow-xs">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Link2 className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Let students choose their group</h2>
            <p className="text-sm text-muted-foreground">
              Share this link. A student enters their student ID and picks a group that still has space. Only
              students of this class can join, and each student can join one group.
            </p>
          </div>
          {link && (
            <span
              className={cn(
                "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                link.isOpen ? "bg-green-100 text-green-800" : "bg-muted text-muted-foreground"
              )}
            >
              {link.isOpen ? "Open" : "Closed"}
            </span>
          )}
        </div>

        {!link ? (
          <Button
            className="w-fit"
            disabled={linkBusy || groups.length === 0}
            onClick={() => linkAction(() => getOrCreateSignupLink(assignmentId), "Link ready.")}
          >
            <Link2 className="size-4" /> Create link
          </Button>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex gap-2">
              <Input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
              <Button onClick={copy} disabled={!link.isOpen}>
                <Copy className="size-4" /> Copy
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                nativeButton={false}
                render={<a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer" />}
              >
                <MessageCircle className="size-4" /> Share on WhatsApp
              </Button>
              <Button
                size="sm"
                variant="outline"
                nativeButton={false}
                render={<a href={url} target="_blank" rel="noreferrer" />}
              >
                <ExternalLink className="size-4" /> Open
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={linkBusy}
                onClick={() =>
                  linkAction(
                    () => setSignupLinkOpen(assignmentId, !link.isOpen),
                    link.isOpen ? "Link closed. Students can't join now." : "Link open again."
                  )
                }
              >
                {link.isOpen ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
                {link.isOpen ? "Close" : "Open again"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={linkBusy}
                onClick={() => {
                  if (window.confirm("Make a new link? The old link will stop working.")) {
                    linkAction(() => regenerateSignupLink(assignmentId), "New link ready.");
                  }
                }}
              >
                <RefreshCw className="size-4" /> New link
              </Button>
            </div>
          </div>
        )}
        {groups.length === 0 && !link && (
          <p className="text-xs text-muted-foreground">Create at least one group first.</p>
        )}
      </section>

      {/* Groups */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((group) => {
          const full = group.capacity != null && group.members.length >= group.capacity;
          const pct = group.capacity ? Math.min(100, (group.members.length / group.capacity) * 100) : 0;
          return (
            <article key={group.id} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h3 className="truncate font-semibold">{group.name}</h3>
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <UsersRound className="size-3.5" />
                    {group.members.length}
                    {group.capacity ? ` / ${group.capacity}` : ""} students
                    {full && <span className="ml-1 rounded bg-amber-100 px-1.5 font-medium text-amber-800">Full</span>}
                  </p>
                </div>
                <Button variant="ghost" size="icon-sm" disabled={busyGroupId === group.id} onClick={() => openEdit(group)}>
                  <Pencil className="size-4" />
                  <span className="sr-only">Edit group</span>
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={busyGroupId === group.id}
                  onClick={() => onDeleteGroup(group.id)}
                >
                  <Trash2 className="size-4" />
                  <span className="sr-only">Delete group</span>
                </Button>
              </div>
              {group.capacity != null && (
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className={cn("h-full rounded-full", full ? "bg-amber-500" : "bg-primary")} style={{ width: `${pct}%` }} />
                </div>
              )}

              <ul className="flex flex-col gap-1">
                {group.members
                  .slice()
                  .sort((a, b) => Number(b.studentId === group.leaderStudentId) - Number(a.studentId === group.leaderStudentId))
                  .map((member) => {
                    const leader = member.studentId === group.leaderStudentId;
                    return (
                      <li key={member.id} className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-muted/50">
                        {leader ? (
                          <Crown className="size-4 shrink-0 text-amber-500" aria-label="Leader" />
                        ) : (
                          <span className="size-4 shrink-0" />
                        )}
                        <span className="min-w-0 flex-1 truncate">
                          {member.student.fullName}{" "}
                          <span className="text-muted-foreground">({member.student.studentNo})</span>
                        </span>
                        {leader && <span className="text-[11px] font-medium text-amber-700">Leader</span>}
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          disabled={busyGroupId === group.id}
                          onClick={() => onRemoveMember(group.id, member.id)}
                        >
                          <Trash2 className="size-3" />
                          <span className="sr-only">Remove member</span>
                        </Button>
                      </li>
                    );
                  })}
                {group.members.length === 0 && <li className="px-2 text-sm text-muted-foreground">No members yet.</li>}
              </ul>

              <div className="mt-auto flex gap-2">
                <SearchableSelect
                  value={addSelections[group.id] ?? ""}
                  onValueChange={(value) => setAddSelections((prev) => ({ ...prev, [group.id]: value }))}
                  items={unassigned.map((e) => studentItem(e.student))}
                  placeholder="Add student…"
                  searchPlaceholder="Search by ID or name…"
                  className="w-full"
                />
                <Button
                  variant="outline"
                  disabled={busyGroupId === group.id || !addSelections[group.id]}
                  onClick={() => onAddMember(group.id)}
                >
                  <UserPlus className="size-4" />
                </Button>
              </div>
            </article>
          );
        })}
        {groups.length === 0 && (
          <div className="col-span-full rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
            No groups yet. Press <b>Create group</b> to make the first one.
          </div>
        )}
      </div>

      {unassigned.length > 0 && groups.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-4">
          <h2 className="mb-2 text-sm font-semibold">Not in a group yet ({unassigned.length})</h2>
          <div className="flex flex-wrap gap-1.5">
            {unassigned.map((e) => (
              <span key={e.id} className="rounded-md bg-muted px-2 py-1 text-xs">
                {e.student.fullName} <span className="text-muted-foreground">{e.student.studentNo}</span>
              </span>
            ))}
          </div>
        </section>
      )}

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Create group" : "Edit group"}</DialogTitle>
            <DialogDescription>Students can join from the link until the group is full.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="group-name">Group name</Label>
              <Input
                id="group-name"
                placeholder="e.g. Group A"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="group-capacity">Most students</Label>
              <Input
                id="group-capacity"
                type="number"
                min={1}
                max={500}
                placeholder="No limit"
                value={form.capacity}
                onChange={(e) => setForm((f) => ({ ...f, capacity: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">Leave empty for no limit. The leader counts as one.</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Leader</Label>
              <SearchableSelect
                value={form.leader}
                onValueChange={(v) => setForm((f) => ({ ...f, leader: v }))}
                items={[{ value: "", label: "No leader" }, ...leaderItems]}
                placeholder="No leader"
                searchPlaceholder="Search by ID or name…"
              />
              <p className="text-xs text-muted-foreground">The leader is added to the group automatically.</p>
            </div>
            <Button onClick={onSave} disabled={saving || !form.name.trim()}>
              {saving ? "Saving…" : editing === "new" ? "Create group" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
