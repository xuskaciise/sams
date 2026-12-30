"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Crown, Loader2, Lock, Minus, Plus, School, Trash2, UserPlus, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getActionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import {
  addChallengeContestant,
  addChallengeTeam,
  removeChallengeContestant,
  removeChallengeTeam,
  setChallengeTeamLeader,
  updateChallengeTeam,
} from "../actions";
import type { ChallengeDetail } from "../queries";

type Team = ChallengeDetail["teams"][number];

export function ClassesTab({
  challenge,
  classes,
}: {
  challenge: ChallengeDetail;
  classes: { id: string; name: string; students: number }[];
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [classId, setClassId] = useState("");
  const [max, setMax] = useState("3");
  const [busy, setBusy] = useState(false);

  const taken = new Set(challenge.teams.map((t) => t.classId));
  const classItems = classes
    .filter((c) => !taken.has(c.id))
    .map((c) => ({ value: c.id, label: `${c.name} (${c.students} students)`, keywords: [c.name] }));

  async function addClass() {
    if (!classId) return toast.error("Pick a class.");
    setBusy(true);
    try {
      await addChallengeTeam({ challengeId: challenge.id, classId, maxContestants: Number(max) });
      toast.success("Class added — now pick its contestants.");
      setAdding(false);
      setClassId("");
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not add the class."));
    } finally {
      setBusy(false);
    }
  }

  const totalSeats = challenge.teams.reduce((n, t) => n + t.maxContestants, 0);
  const filled = challenge.teams.reduce((n, t) => n + t.contestants.length, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {challenge.teams.length} {challenge.teams.length === 1 ? "class" : "classes"} · {filled} of {totalSeats}{" "}
          contestants picked
        </p>
        <Button onClick={() => setAdding(true)}>
          <Plus /> Add a class
        </Button>
      </div>

      {challenge.teams.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-card px-6 py-12 text-center">
          <School className="size-8 text-muted-foreground" />
          <p className="font-medium">No classes yet</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Add the classes that compete (for example CMS24-A and CMS24-B) and how many students each sends.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {challenge.teams.map((t) => (
            <TeamCard key={t.id} team={t} />
          ))}
        </div>
      )}

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add a class</DialogTitle>
            <DialogDescription>The class competes with the other classes in this challenge.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label>Class</Label>
              <SearchableSelect value={classId} onValueChange={setClassId} items={classItems} placeholder="Search a class…" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="team-max">How many students does it send?</Label>
              <Input id="team-max" type="number" min={1} max={50} value={max} onChange={(e) => setMax(e.target.value)} />
              <p className="text-xs text-muted-foreground">Give every class the same number for a fair total.</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setAdding(false)}>
                Cancel
              </Button>
              <Button onClick={addClass} disabled={busy}>
                {busy && <Loader2 className="animate-spin" />} Add class
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function TeamCard({ team }: { team: Team }) {
  const router = useRouter();
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const inTeam = new Set(team.contestants.map((c) => c.studentId));
  const full = team.contestants.length >= team.maxContestants;
  const started = team.contestants.some((c) => c.started);
  const leader = team.contestants.find((c) => c.isLeader);

  async function run(key: string, fn: () => Promise<unknown>, ok: string, fail: string) {
    setBusy(key);
    try {
      await fn();
      if (ok) toast.success(ok);
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, fail));
    } finally {
      setBusy(null);
    }
  }

  async function add(studentId: string) {
    setPick(studentId);
    await run("add", () => addChallengeContestant(team.id, studentId), "", "Could not add the student.");
    setPick("");
  }

  return (
    <div className="flex flex-col rounded-xl border border-border bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <School className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold">{team.className}</p>
            <p className={cn("text-xs", full ? "text-emerald-700" : "text-muted-foreground")}>
              {team.contestants.length} of {team.maxContestants} contestants{full ? " — complete" : ""}
            </p>
            <p className="text-xs text-muted-foreground">
              {leader ? (
                <>
                  Signs in: <span className="font-medium text-foreground">{leader.studentNo}</span> (leader)
                </>
              ) : (
                "Add a student — the first one becomes the leader."
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="icon-sm"
            variant="outline"
            aria-label="One fewer"
            disabled={busy !== null || team.maxContestants <= Math.max(1, team.contestants.length)}
            onClick={() => run("max", () => updateChallengeTeam(team.id, team.maxContestants - 1), "", "Could not change it.")}
          >
            <Minus />
          </Button>
          <span className="w-7 text-center text-sm font-semibold tabular-nums">{team.maxContestants}</span>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label="One more"
            disabled={busy !== null || team.maxContestants >= 50}
            onClick={() => run("max", () => updateChallengeTeam(team.id, team.maxContestants + 1), "", "Could not change it.")}
          >
            <Plus />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Remove class"
            disabled={busy !== null || started}
            title={started ? "Its contestants have started" : "Remove this class"}
            onClick={() => {
              if (!window.confirm(`Remove ${team.className} and its contestants from the challenge?`)) return;
              run("remove", () => removeChallengeTeam(team.id), `${team.className} removed.`, "Could not remove the class.");
            }}
          >
            <Trash2 className="text-destructive" />
          </Button>
        </div>
      </div>

      <ul className="flex flex-col divide-y divide-border">
        {team.contestants.map((c, i) => (
          <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
            <span
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                c.isLeader ? "bg-amber-100 text-amber-700" : "bg-muted"
              )}
            >
              {c.isLeader ? <Crown className="size-3.5" /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                {c.fullName}
                {c.isLeader && (
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Leader</span>
                )}
              </p>
              <p className="text-xs text-muted-foreground">{c.studentNo}</p>
            </div>
            {!c.isLeader && !leader?.started && (
              <Button
                size="sm"
                variant="ghost"
                className="text-xs"
                disabled={busy !== null}
                title="Only the leader's ID opens the team's editor"
                onClick={() =>
                  run("lead", () => setChallengeTeamLeader(c.id), `${c.fullName} now leads ${team.className}.`, "Could not change the leader.")
                }
              >
                <Crown /> Make leader
              </Button>
            )}
            {c.started ? (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Lock className="size-3" /> Started
              </span>
            ) : (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Remove ${c.fullName}`}
                disabled={busy !== null}
                onClick={() => run("rm", () => removeChallengeContestant(c.id), "", "Could not remove the student.")}
              >
                <X />
              </Button>
            )}
          </li>
        ))}
        {team.contestants.length === 0 && (
          <li className="px-4 py-4 text-sm text-muted-foreground">No contestants yet — search a student ID below.</li>
        )}
      </ul>

      <div className="mt-auto border-t border-border p-3">
        {full ? (
          <p className="text-center text-xs text-muted-foreground">All seats are filled. Use + to add one more seat.</p>
        ) : (
          <div className="flex items-center gap-2">
            <UserPlus className="size-4 shrink-0 text-muted-foreground" />
            <div className="flex-1">
              <SearchableSelect
                value={pick}
                onValueChange={(v) => v && add(v)}
                disabled={busy !== null}
                items={team.pool
                  .filter((s) => !inTeam.has(s.id))
                  .map((s) => ({ value: s.id, label: `${s.studentNo} — ${s.fullName}`, keywords: [s.studentNo] }))}
                placeholder={`Search a student ID in ${team.className}…`}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
