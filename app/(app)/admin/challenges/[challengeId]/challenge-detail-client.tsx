"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Loader2,
  Copy,
  ExternalLink,
  Eye,
  Laptop,
  LockOpen,
  Medal,
  MessageCircle,
  MonitorPlay,
  Pencil,
  Sparkles,
  ShieldAlert,
  Trash2,
  Trophy,
  Users,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getActionErrorMessage } from "@/lib/action-error";
import { LANGUAGE_META, browserLabel } from "@/lib/coding";
import { buildLeaderboard, challengePhase, formatDuration } from "@/lib/challenge";
import { utcToZonedLocal } from "@/lib/events";
import { CAMPUS_TIME_ZONE } from "@/lib/timetable-now";
import { cn } from "@/lib/utils";
import { compareLook } from "@/lib/challenge-look";
import { LOOK_WEIGHT } from "@/lib/challenge-score";
import { measureLook } from "@/components/coding/measure-look";
import {
  autoScoreChallengeTeams,
  deleteChallenge,
  getChallengeMonitor,
  getLookJob,
  saveLookScores,
  resetChallengeComputer,
  setChallengeResultsPublished,
  unlockChallengeContestant,
  updateChallenge,
  type MonitorRow,
} from "../actions";
import { ChallengeForm } from "../challenge-form";
import { PhaseBadge } from "../challenges-client";
import type { ChallengeClassOption, ChallengeDetail } from "../queries";
import { ClassesTab } from "./classes-tab";
import { WorkDialog } from "./work-dialog";

const CAMPUS_TZ = CAMPUS_TIME_ZONE;
const ONLINE_MS = 45_000;

type Tab = "classes" | "live" | "board";

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: CAMPUS_TZ,
  }).format(new Date(iso));

const pct = (n: number) => `${Math.round(n * 100)}%`;

export function ChallengeDetailClient({
  challenge,
  courses,
  classes,
}: {
  challenge: ChallengeDetail;
  courses: { id: string; name: string; code: string }[];
  classes: ChallengeClassOption[];
}) {
  const router = useRouter();
  const [now, setNow] = useState(() => Date.now());
  const phase = challengePhase(challenge.startsAt, challenge.endsAt, new Date(now));
  const [tab, setTab] = useState<Tab>(phase === "UPCOMING" ? "classes" : "live");
  const [editing, setEditing] = useState(false);
  const [link, setLink] = useState("");
  const [monitor, setMonitor] = useState<{ rows: MonitorRow[]; now: string } | null>(null);
  const [workIndex, setWorkIndex] = useState<number | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the origin is only known in the browser
    setLink(`${window.location.origin}/challenge/${challenge.token}`);
  }, [challenge.token]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const refreshMonitor = useCallback(async () => {
    try {
      setMonitor(await getChallengeMonitor(challenge.id));
    } catch {
      /* next poll tries again */
    }
  }, [challenge.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load of the live table
    void refreshMonitor();
    if (phase !== "LIVE") return;
    const t = setInterval(() => {
      if (!document.hidden) void refreshMonitor();
    }, 4000);
    return () => clearInterval(t);
  }, [phase, refreshMonitor]);

  // "Look" score: this browser renders the example and every team's page
  // (scripts off) and compares what they look like. Runs by itself for teams
  // that submitted (or when the challenge is over) and on "Score all".
  const canLook = LANGUAGE_META[challenge.language].run === "web" && challenge.sampleFiles.length > 0;
  const [looking, setLooking] = useState<{ done: number; total: number } | null>(null);
  const lookBusy = useRef(false);
  const lookTried = useRef(new Set<string>());
  const runLook = useCallback(
    async (onlyPending: boolean): Promise<number> => {
      if (!canLook || lookBusy.current) return 0;
      lookBusy.current = true;
      try {
        const job = await getLookJob(challenge.id, onlyPending);
        const teams = onlyPending
          ? job.teams.filter((t) => !lookTried.current.has(`${t.contestantId}:${t.hash}`))
          : job.teams;
        if (teams.length === 0) return 0;
        setLooking({ done: 0, total: teams.length });
        const sample = await measureLook(job.sample);
        const results = [];
        for (const t of teams) {
          lookTried.current.add(`${t.contestantId}:${t.hash}`);
          const look = compareLook(sample, await measureLook(t.files));
          results.push({ contestantId: t.contestantId, hash: t.hash, percent: look.percent, parts: look.parts });
          setLooking((v) => (v ? { ...v, done: v.done + 1 } : v));
        }
        const r = await saveLookScores(challenge.id, results);
        await refreshMonitor();
        return r.saved;
      } finally {
        lookBusy.current = false;
        setLooking(null);
      }
    },
    [canLook, challenge.id, refreshMonitor]
  );

  const monitorRows = monitor?.rows;
  useEffect(() => {
    if (!canLook || !monitorRows) return;
    const due = monitorRows.some((r) => r.lookPending && (r.status !== "CODING" || phase === "ENDED"));
    if (due) void runLook(true).catch(() => undefined);
  }, [canLook, monitorRows, phase, runLook]);

  const teamName = useMemo(() => new Map(challenge.teams.map((t) => [t.id, t.className])), [challenge.teams]);
  const className = useCallback((teamId: string) => teamName.get(teamId) ?? "", [teamName]);

  const rows = useMemo(() => {
    const order = new Map(challenge.teams.map((t, i) => [t.id, i]));
    return [...(monitor?.rows ?? [])].sort(
      (a, b) => (order.get(a.teamId) ?? 0) - (order.get(b.teamId) ?? 0) || a.fullName.localeCompare(b.fullName)
    );
  }, [monitor, challenge.teams]);

  const board = useMemo(
    () =>
      buildLeaderboard(
        challenge.teams.map((t) => ({ id: t.id, className: t.className })),
        rows.map((r) => ({
          id: r.id,
          teamId: r.teamId,
          studentNo: r.studentNo,
          fullName: r.fullName,
          score: r.score,
          submittedAt: r.submittedAt,
        }))
      ),
    [challenge.teams, rows]
  );

  const counts = {
    coding: rows.filter((r) => r.status === "CODING").length,
    submitted: rows.filter((r) => r.status === "SUBMITTED").length,
    locked: rows.filter((r) => r.status === "LOCKED").length,
    notStarted: rows.filter((r) => r.status === "NOT_STARTED").length,
    scored: rows.filter((r) => r.score !== null).length,
  };

  const toStart = new Date(challenge.startsAt).getTime() - now;
  const toEnd = new Date(challenge.endsAt).getTime() - now;
  const started = challenge.teams.some((t) => t.contestants.some((c) => c.started));

  async function act(fn: () => Promise<unknown>, ok: string, fail: string) {
    try {
      await fn();
      toast.success(ok);
      await refreshMonitor();
      router.refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, fail));
    }
  }

  const shareText = `${challenge.title}\nCoding challenge — open this link on a computer and type your student ID:\n${link}`;

  return (
    <div className="flex flex-col gap-6">
      <Link href="/admin/challenges" className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All challenges
      </Link>

      <div className="flex flex-col gap-5 rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold">{challenge.title}</h1>
              <PhaseBadge startsAt={challenge.startsAt} endsAt={challenge.endsAt} />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {challenge.subject ?? "No subject"} · {LANGUAGE_META[challenge.language].label} · {fmt(challenge.startsAt)} –{" "}
              {fmt(challenge.endsAt).split(", ").pop()}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="rounded-lg bg-muted px-3 py-1.5 text-right">
              <p className="text-[11px] text-muted-foreground">
                {phase === "UPCOMING" ? "Starts in" : phase === "LIVE" ? "Time left" : "Finished"}
              </p>
              <p className="font-mono text-lg font-semibold tabular-nums" suppressHydrationWarning>
                {phase === "UPCOMING" ? formatDuration(toStart) : phase === "LIVE" ? formatDuration(toEnd) : "—"}
              </p>
            </div>
            <Button size="sm" nativeButton={false} render={<Link href={`/admin/challenges/${challenge.id}/screen`} />}>
              <MonitorPlay /> Live screen
            </Button>
            <Button variant="outline" size="icon" aria-label="Edit challenge" onClick={() => setEditing(true)}>
              <Pencil />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Delete challenge"
              onClick={async () => {
                if (!window.confirm(`Delete "${challenge.title}"? Its link stops working.`)) return;
                try {
                  await deleteChallenge(challenge.id);
                  toast.deleted("Challenge deleted.");
                  router.push("/admin/challenges");
                } catch (e) {
                  toast.error(getActionErrorMessage(e, "Could not delete it."));
                }
              }}
            >
              <Trash2 className="text-destructive" />
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-3 rounded-lg border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Contestants&apos; link</p>
            <p className="truncate font-mono text-xs text-muted-foreground">{link}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Each class signs in with its team leader&apos;s student ID, on one computer. The editor runs in full screen.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                await navigator.clipboard.writeText(link);
                toast.success("Link copied.");
              }}
            >
              <Copy /> Copy
            </Button>
            <Button
              size="sm"
              variant="outline"
              nativeButton={false}
              render={<a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer" />}
            >
              <MessageCircle /> WhatsApp
            </Button>
            <Button size="sm" variant="outline" nativeButton={false} render={<a href={link} target="_blank" rel="noreferrer" />}>
              <ExternalLink /> Open
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Stat icon={Users} label="Teams" value={rows.length} />
          <Stat icon={MonitorPlay} label="Coding now" value={counts.coding} tone="sky" />
          <Stat icon={Trophy} label="Submitted" value={counts.submitted} tone="emerald" />
          <Stat icon={ShieldAlert} label="Locked" value={counts.locked} tone="red" />
          <Stat icon={Medal} label="Scored" value={`${counts.scored}/${rows.length}`} tone="amber" />
        </div>
      </div>

      <div className="flex gap-1 rounded-lg border border-border bg-card p-1">
        {(
          [
            ["classes", "Classes & contestants"],
            ["live", phase === "LIVE" ? "Live & scoring" : "Work & scoring"],
            ["board", "Leaderboard"],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cn(
              "flex-1 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              tab === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "classes" && <ClassesTab challenge={challenge} classes={classes} />}

      {tab === "live" && (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          {challenge.sampleFiles.length > 0 && rows.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
              <p className="min-w-60 flex-1 text-sm text-muted-foreground">
                Work is scored automatically when a team submits: how the page looks (
                {Math.round(LOOK_WEIGHT * 100)}%, checked by opening it here) and how the code matches (
                {Math.round((1 - LOOK_WEIGHT) * 100)}%). Scores you give by hand are kept.
              </p>
              <Button
                size="sm"
                variant="outline"
                disabled={!!looking}
                onClick={() =>
                  act(
                    async () => {
                      await autoScoreChallengeTeams(challenge.id);
                      await runLook(false);
                    },
                    "Every team's page was compared with the expected design.",
                    "Could not score automatically."
                  )
                }
              >
                {looking ? <Loader2 className="animate-spin" /> : <Sparkles />}
                {looking ? `Checking pages ${looking.done}/${looking.total}…` : "Score all automatically"}
              </Button>
            </div>
          )}
          {rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">
              No teams yet. Add classes and their students under Classes &amp; contestants.
            </p>
          ) : (
            challenge.teams.map((t) => {
              const mine = rows.filter((r) => r.teamId === t.id);
              if (mine.length === 0) return null;
              return (
                <div key={t.id}>
                  <div className="border-b border-border bg-muted/50 px-4 py-2 text-sm font-semibold">{t.className}</div>
                  <ul className="divide-y divide-border">
                    {mine.map((r) => {
                      const online = r.lastSeenAt && new Date(monitor!.now).getTime() - new Date(r.lastSeenAt).getTime() < ONLINE_MS;
                      return (
                        <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                          <span
                            className={cn(
                              "size-2.5 shrink-0 rounded-full",
                              r.status === "CODING" && online ? "bg-emerald-500" : "bg-slate-300"
                            )}
                            title={online ? "Online" : "Offline"}
                          />
                          <div className="min-w-40 flex-1">
                            <p className="text-sm font-medium">
                              {r.fullName} <span className="text-xs font-normal text-amber-700">(leader)</span>
                            </p>
                            {r.members.length > 0 && (
                              <p className="text-xs text-muted-foreground">With {r.members.map((m) => m.fullName).join(", ")}</p>
                            )}
                            <p className="text-xs text-muted-foreground">
                              {r.studentNo}
                              {r.userAgent && (
                                <>
                                  {" · "}
                                  <Laptop className="inline size-3" /> {browserLabel(r.userAgent)}
                                </>
                              )}
                              {r.codeChars > 0 && ` · ${r.codeChars.toLocaleString()} characters`}
                            </p>
                          </div>
                          <StatusBadge row={r} />
                          {r.pasteAttempts > 0 && (
                            <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs text-amber-800" title="Blocked paste attempts">
                              {r.pasteAttempts} paste attempt{r.pasteAttempts === 1 ? "" : "s"}
                            </span>
                          )}
                          {r.violations > 0 && (
                            <span
                              className={cn(
                                "rounded-md px-2 py-0.5 text-xs",
                                r.status === "LOCKED" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"
                              )}
                              title={r.lastViolationAt ? fmt(r.lastViolationAt) : undefined}
                            >
                              {r.violations} warning{r.violations === 1 ? "" : "s"} · {r.lastViolation}
                            </span>
                          )}
                          <span className="w-36 text-right text-sm font-semibold tabular-nums">
                            {r.score === null ? <span className="text-muted-foreground">—</span> : `${r.score}/${challenge.maxScore}`}
                            {r.score !== null && (
                              <span
                                className={cn(
                                  "block text-[11px] font-medium",
                                  r.judged ? "text-muted-foreground" : "text-indigo-700"
                                )}
                                title={
                                  r.autoParts
                                    ? [
                                        r.look
                                          ? `Page look ${r.look.percent}% — layout ${pct(r.look.parts.layout)}, text ${pct(r.look.parts.text)}, colours ${pct(r.look.parts.colors)}`
                                          : "Page look: not checked yet",
                                        `Code ${r.codePercent ?? "—"}% — structure ${pct(r.autoParts.structure)}, content ${pct(r.autoParts.content)}, style ${pct(r.autoParts.style)}, details ${pct(r.autoParts.details)}`,
                                      ].join("\n")
                                    : undefined
                                }
                              >
                                {r.judged ? (r.autoScore !== null ? `Judge · auto ${r.autoScore}` : "Judge") : "Automatic"}
                              </span>
                            )}
                            {r.score !== null && !r.judged && r.autoParts && (
                              <span className="block text-[10px] font-normal whitespace-nowrap text-muted-foreground">
                                {r.look ? `look ${Math.round(r.look.percent)}% · code ${r.codePercent ?? "—"}%` : canLook && r.lookPending ? "checking look…" : `code ${r.codePercent ?? "—"}%`}
                              </span>
                            )}
                          </span>
                          <div className="flex items-center gap-1">
                            {r.status === "LOCKED" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  if (!window.confirm(`Unlock ${r.fullName}? Their warnings start again from zero.`)) return;
                                  act(() => unlockChallengeContestant(r.id), `${r.fullName} can continue.`, "Could not unlock.");
                                }}
                              >
                                <LockOpen /> Unlock
                              </Button>
                            )}
                            {r.hasComputer && r.status === "CODING" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                title="Let them continue on another computer"
                                onClick={() => {
                                  if (!window.confirm(`Let ${r.fullName} continue on another computer?`)) return;
                                  act(() => resetChallengeComputer(r.id), "They can open it on a new computer now.", "Could not reset.");
                                }}
                              >
                                <Laptop /> New computer
                              </Button>
                            )}
                            <Button size="sm" disabled={r.status === "NOT_STARTED"} onClick={() => setWorkIndex(rows.indexOf(r))}>
                              <Eye /> {phase === "LIVE" && r.status === "CODING" ? "Watch" : "Score"}
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === "board" && (
        <div className="mx-auto w-full max-w-2xl">
          <div className="rounded-xl border border-border bg-card">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <p className="font-semibold">Classes</p>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={challenge.resultsPublished}
                  onChange={(e) =>
                    act(
                      () => setChallengeResultsPublished(challenge.id, e.target.checked),
                      e.target.checked ? "Results are now on the contestants' page." : "Results hidden.",
                      "Could not change it."
                    )
                  }
                />
                Show on the contestants&apos; page
              </label>
            </div>
            <ol className="divide-y divide-border">
              {board.classes.map((c) => (
                <li key={c.teamId} className="flex items-center gap-3 px-4 py-3">
                  <RankBadge rank={c.rank} />
                  <div className="flex-1">
                    <p className="font-medium">{c.className}</p>
                    <p className="text-xs text-muted-foreground">
                      {teamLine(rows.find((r) => r.teamId === c.teamId))}
                    </p>
                  </div>
                  <span className="text-lg font-bold tabular-nums">{c.total}</span>
                </li>
              ))}
            </ol>
            {counts.scored < rows.length && (
              <p className="border-t border-border px-4 py-2 text-xs text-amber-700">
                {`${rows.length - counts.scored} team${rows.length - counts.scored === 1 ? " isn't" : "s aren't"} scored yet — they count as 0.`}
              </p>
            )}
          </div>
        </div>
      )}

      {workIndex !== null && rows[workIndex] && (
        <WorkDialog
          key={rows[workIndex].id}
          rows={rows}
          index={workIndex}
          className={className}
          maxScore={challenge.maxScore}
          onIndex={setWorkIndex}
          onClose={() => setWorkIndex(null)}
          onScored={refreshMonitor}
        />
      )}

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Edit challenge</DialogTitle>
            <DialogDescription>To give more time, raise the minutes.</DialogDescription>
          </DialogHeader>
          <ChallengeForm
            initial={{
              title: challenge.title,
              courseId: challenge.courseId ?? "",
              language: challenge.language,
              instructions: challenge.instructions,
              imageDataUrl: challenge.imageDataUrl ?? "",
              sampleFiles: challenge.sampleFiles,
              assetFiles: challenge.assetFiles,
              startsLocal: utcToZonedLocal(new Date(challenge.startsAt), CAMPUS_TZ),
              durationMinutes: String(
                Math.round((new Date(challenge.endsAt).getTime() - new Date(challenge.startsAt).getTime()) / 60000)
              ),
              maxScore: String(challenge.maxScore),
            }}
            courses={courses}
            started={started}
            submitLabel="Save changes"
            onCancel={() => setEditing(false)}
            onSubmit={async (input) => {
              try {
                await updateChallenge(challenge.id, input);
                toast.success("Saved.");
                setEditing(false);
                router.refresh();
              } catch (e) {
                toast.error(getActionErrorMessage(e, "Could not save the changes."));
              }
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  tone = "primary",
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number | string;
  tone?: "primary" | "sky" | "emerald" | "red" | "amber";
}) {
  const tones = {
    primary: "bg-primary/10 text-primary",
    sky: "bg-sky-100 text-sky-700",
    emerald: "bg-emerald-100 text-emerald-700",
    red: "bg-red-100 text-red-700",
    amber: "bg-amber-100 text-amber-700",
  };
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5">
      <span className={cn("flex size-8 items-center justify-center rounded-md", tones[tone])}>
        <Icon className="size-4" />
      </span>
      <div>
        <p className="text-lg leading-tight font-semibold tabular-nums">{value}</p>
        <p className="text-xs text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

function StatusBadge({ row }: { row: MonitorRow }) {
  if (row.status === "SUBMITTED") return <Badge variant="published">Submitted</Badge>;
  if (row.status === "LOCKED")
    return (
      <Badge variant="destructive" className="gap-1">
        <ShieldAlert className="size-3" /> Locked
      </Badge>
    );
  if (row.status === "CODING") return <Badge className="bg-sky-100 text-sky-800">Coding</Badge>;
  return <Badge variant="outline">Not started</Badge>;
}

function teamLine(row: MonitorRow | undefined) {
  if (!row) return "No students yet";
  const names = [row.fullName, ...row.members.map((m) => m.fullName)];
  return `${names.join(", ")}${row.score === null ? " · not scored yet" : ""}`;
}

function RankBadge({ rank }: { rank: number }) {
  const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : null;
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold">
      {medal ?? rank}
    </span>
  );
}
