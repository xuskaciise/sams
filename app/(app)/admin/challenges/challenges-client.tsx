"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Code2, Plus, Trophy, Users } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/layout/page-header";
import { getActionErrorMessage } from "@/lib/action-error";
import { LANGUAGE_META } from "@/lib/coding";
import { challengePhase } from "@/lib/challenge";
import { createChallenge } from "./actions";
import { ChallengeForm, EMPTY_CHALLENGE_FORM } from "./challenge-form";
import type { ChallengeListRow } from "./queries";

const when = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(
    new Date(d)
  );

export function PhaseBadge({ startsAt, endsAt }: { startsAt: Date | string; endsAt: Date | string }) {
  const phase = challengePhase(startsAt, endsAt);
  if (phase === "LIVE")
    return (
      <Badge className="gap-1.5 bg-emerald-600 text-white">
        <span className="size-1.5 animate-pulse rounded-full bg-white" /> Live now
      </Badge>
    );
  if (phase === "UPCOMING") return <Badge variant="draft">Upcoming</Badge>;
  return <Badge variant="outline">Finished</Badge>;
}

export function ChallengesClient({
  challenges,
  courses,
}: {
  challenges: ChallengeListRow[];
  courses: { id: string; name: string; code: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Coding Challenges"
        description="Classes compete: pick the subject, the classes and their contestants, then score the code."
        action={
          <Button onClick={() => setOpen(true)}>
            <Plus /> New challenge
          </Button>
        }
      />

      {challenges.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Trophy className="size-6" />
          </span>
          <p className="font-semibold">No coding challenges yet</p>
          <p className="max-w-md text-sm text-muted-foreground">
            Create one, add the classes that compete and how many students each sends, then share the link.
          </p>
          <Button onClick={() => setOpen(true)}>
            <Plus /> New challenge
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {challenges.map((c) => (
            <Link
              key={c.id}
              href={`/admin/challenges/${c.id}`}
              className="group flex flex-col gap-3 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/40"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Code2 className="size-5" />
                </span>
                <PhaseBadge startsAt={c.startsAt} endsAt={c.endsAt} />
              </div>
              <div>
                <p className="font-semibold group-hover:text-primary">{c.title}</p>
                <p className="text-sm text-muted-foreground">
                  {c.subject ?? "No subject"} · {LANGUAGE_META[c.language].label}
                </p>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <CalendarClock className="size-3.5" /> {when(c.startsAt)}
                </span>
                <span className="flex items-center gap-1">
                  <Users className="size-3.5" /> {c.contestants} contestants · {c.submitted} submitted
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {c.classes.length === 0 ? (
                  <span className="text-xs text-amber-700">No classes added yet</span>
                ) : (
                  c.classes.map((name) => (
                    <span key={name} className="rounded-md bg-muted px-2 py-0.5 text-xs">
                      {name}
                    </span>
                  ))
                )}
              </div>
            </Link>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>New coding challenge</DialogTitle>
            <DialogDescription>Next you&apos;ll add the classes that compete and their contestants.</DialogDescription>
          </DialogHeader>
          <ChallengeForm
            initial={EMPTY_CHALLENGE_FORM}
            courses={courses}
            submitLabel="Create challenge"
            onCancel={() => setOpen(false)}
            onSubmit={async (input) => {
              try {
                const { id } = await createChallenge(input);
                toast.success("Challenge created — now add the classes and contestants.");
                setOpen(false);
                router.push(`/admin/challenges/${id}`);
              } catch (error) {
                toast.error(getActionErrorMessage(error, "Could not create the challenge."));
              }
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
