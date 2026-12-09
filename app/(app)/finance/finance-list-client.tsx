"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { Loader2, Plus, Users, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { PageHeader } from "@/components/layout/page-header";
import { formatMoney } from "@/lib/finance";
import { createFinanceGroup, getLeaderCandidates } from "./actions";
import { financeErrorMessage } from "./messages";
import type { FinanceListData } from "./queries";

export function FinanceListClient({ groups, classes, canManage }: FinanceListData) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [classId, setClassId] = useState("");
  const [leaderId, setLeaderId] = useState("");
  const [candidates, setCandidates] = useState<
    { id: string; studentNo: string; fullName: string }[]
  >([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [saving, setSaving] = useState(false);

  async function onClassChange(id: string) {
    setClassId(id);
    setLeaderId("");
    setCandidates([]);
    if (!id) return;
    setLoadingCandidates(true);
    try {
      setCandidates(await getLeaderCandidates(id));
    } catch (error) {
      toast.error(financeErrorMessage(error));
    } finally {
      setLoadingCandidates(false);
    }
  }

  async function onCreate() {
    setSaving(true);
    try {
      const res = await createFinanceGroup({
        name,
        classId,
        leaderStudentId: leaderId,
      });
      if (!res.leaderHasAccount) {
        toast.error(
          "Group created, but this leader has no login account yet. Generate their account from Student Accounts so they can sign in."
        );
      } else {
        toast.success("Group created. The leader will see it when they sign in.");
      }
      setOpen(false);
      setName("");
      setClassId("");
      setLeaderId("");
      router.push(`/finance/${res.id}`);
      router.refresh();
    } catch (error) {
      toast.error(financeErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Finance"
        description="Collect money from students in a group — track who has paid and who still owes."
        action={
          canManage ? (
            <Button onClick={() => setOpen(true)} disabled={classes.length === 0}>
              <Plus className="size-4" />
              New group
            </Button>
          ) : undefined
        }
      />

      {canManage && classes.length === 0 && (
        <p className="text-sm text-muted-foreground">
          You have no assigned classes yet, so you can&apos;t create a group.
        </p>
      )}

      {groups.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No groups yet</CardTitle>
            <CardDescription>
              {canManage
                ? "Create a group for one of your classes and choose a student as its leader."
                : "When your lecturer makes you a group leader, the group will appear here."}
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {groups.map((g) => {
            const pct =
              g.expected > 0
                ? Math.min(100, Math.round((g.collected / g.expected) * 100))
                : 0;
            return (
              <Link key={g.id} href={`/finance/${g.id}`} className="group">
                <Card className="h-full transition-colors group-hover:bg-muted/40">
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between gap-2">
                      {g.name}
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </CardTitle>
                    <CardDescription>
                      {g.className} · Leader: {g.leaderName}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    <div className="flex items-center gap-4 text-sm text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Users className="size-4" />
                        {g.memberCount} members
                      </span>
                      <span>{g.collectionCount} collections</span>
                    </div>
                    <div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
                        <span>
                          Collected {formatMoney(g.collected)} of{" "}
                          {formatMoney(g.expected)}
                        </span>
                        <span className={g.outstanding > 0 ? "text-destructive" : ""}>
                          Owed {formatMoney(g.outstanding)}
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New finance group</DialogTitle>
            <DialogDescription>
              Name the group, pick the class, and choose the student who will
              lead it. The leader signs in with their student account.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="fin-group-name">Group name</Label>
              <Input
                id="fin-group-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Claude AI subscription"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>Class</Label>
              <SearchableSelect
                value={classId}
                onValueChange={onClassChange}
                items={classes.map((c) => ({ value: c.id, label: c.name }))}
                placeholder="Select a class"
                searchPlaceholder="Search classes…"
                className="w-full"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>Group leader</Label>
              <SearchableSelect
                value={leaderId}
                onValueChange={setLeaderId}
                items={candidates.map((s) => ({
                  value: s.id,
                  label: `${s.studentNo} — ${s.fullName}`,
                  keywords: [s.studentNo, s.fullName],
                }))}
                placeholder={
                  loadingCandidates
                    ? "Loading students…"
                    : classId
                      ? "Select the leader"
                      : "Select a class first"
                }
                searchPlaceholder="Search students…"
                disabled={!classId || loadingCandidates}
                className="w-full"
              />
            </div>
            <Button
              onClick={onCreate}
              disabled={saving || !name.trim() || !classId || !leaderId}
            >
              {saving && <Loader2 className="size-4 animate-spin" />}
              Create group
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
