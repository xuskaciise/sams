"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, ClipboardX, Crown, Maximize, Minimize, ShieldAlert, Trophy, Users, X } from "lucide-react";
import { ResultsReveal, rankClasses } from "@/components/challenge/results-reveal";
import { LANGUAGE_META, buildWebPreview, isFolderEntry, isImageFile, withAssets, type CodingFile } from "@/lib/coding";
import { VIOLATION_LOCK_AT, challengePhase, formatDuration } from "@/lib/challenge";
import { cn } from "@/lib/utils";
import { getChallengeScreen, getChallengeScreenAssets, type ChallengeScreen, type ScreenTeam } from "../../actions";

const POLL_MS = 4000;
const FRAME_W = 1280;
const FRAME_H = 800;

export function LiveScreen({ challengeId }: { challengeId: string }) {
  const [data, setData] = useState<ChallengeScreen | null>(null);
  const [assets, setAssets] = useState<CodingFile[]>([]);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Server clock minus this computer's clock, so the timer matches the editors.
  const [skew, setSkew] = useState(0);
  const [focus, setFocus] = useState<number | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  // Once the results are shown on the contestants' page they open here too,
  // by themselves; "Show the work" goes back to the classes' pages.
  const [showWork, setShowWork] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await getChallengeScreen(challengeId);
      setSkew(new Date(d.now).getTime() - Date.now());
      setData(d);
      setError(false);
    } catch {
      setError(true);
    }
  }, [challengeId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load, then polling
    void load();
    getChallengeScreenAssets(challengeId).then(setAssets, () => undefined);
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [challengeId, load]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      clearInterval(t);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, []);

  const teams = data?.teams ?? [];
  useEffect(() => {
    if (focus === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFocus(null);
      if (e.key === "ArrowRight") setFocus((i) => (i === null ? i : (i + 1) % teams.length));
      if (e.key === "ArrowLeft") setFocus((i) => (i === null ? i : (i - 1 + teams.length) % teams.length));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focus, teams.length]);

  const serverNow = new Date(now + skew);
  const phase = data ? challengePhase(data.startsAt, data.endsAt, serverNow) : "UPCOMING";
  const left = data ? new Date(data.endsAt).getTime() - serverNow.getTime() : 0;
  const toStart = data ? new Date(data.startsAt).getTime() - serverNow.getTime() : 0;
  const total = data ? new Date(data.endsAt).getTime() - new Date(data.startsAt).getTime() : 1;
  const progress = phase === "LIVE" ? Math.min(100, Math.max(0, 100 - (left / total) * 100)) : phase === "ENDED" ? 100 : 0;
  const web = data ? LANGUAGE_META[data.language].run === "web" : true;
  const showResults = !!data && phase === "ENDED" && data.resultsPublished;
  const ranked = useMemo(
    () => (data ? rankClasses(data.teams.map((t) => ({ className: t.className, total: t.score ?? 0 })), data.maxScore) : []),
    [data]
  );
  const cols =
    teams.length <= 1 ? "grid-cols-1" : teams.length === 2 || teams.length === 4 ? "md:grid-cols-2" : "md:grid-cols-2 xl:grid-cols-3";

  return (
    <div className="fixed inset-0 z-[60] flex flex-col overflow-hidden bg-[#0b1530] text-white">
      <header className="flex shrink-0 items-center gap-4 border-b border-white/10 bg-[#0f1d42] px-5 py-3">
        <Link
          href={`/admin/challenges/${challengeId}`}
          className="rounded-md p-1.5 text-white/60 hover:bg-white/10 hover:text-white"
          aria-label="Back to the challenge"
        >
          <ArrowLeft className="size-5" />
        </Link>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/siu_wordmark_white.png" alt="SIU" className="hidden h-8 w-auto sm:block" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-[family-name:var(--font-display)] text-xl font-bold sm:text-2xl">
            {data?.title ?? "Coding challenge"}
          </p>
          <p className="truncate text-sm text-white/60">
            {[data?.subject, data ? LANGUAGE_META[data.language].label : null, `${teams.length} classes`]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs font-medium text-white/60">
            {phase === "UPCOMING" ? "Starts in" : phase === "LIVE" ? "Time left" : "Finished"}
          </p>
          <p
            className={cn(
              "font-mono text-4xl leading-none font-bold tabular-nums sm:text-5xl",
              phase === "LIVE" && left < 5 * 60_000 ? "animate-pulse text-red-400" : "text-[#73e89c]"
            )}
            suppressHydrationWarning
          >
            {phase === "UPCOMING" ? formatDuration(toStart) : phase === "LIVE" ? formatDuration(left) : "00:00"}
          </p>
        </div>
        {showResults && showWork && (
          <button
            onClick={() => setShowWork(false)}
            className="flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-2 text-sm font-semibold text-amber-950 hover:bg-amber-300"
          >
            <Trophy className="size-4" /> Show results
          </button>
        )}
        <button
          onClick={() =>
            document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen()
          }
          className="flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-sm hover:bg-white/10"
        >
          {fullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
          <span className="hidden md:inline">{fullscreen ? "Exit full screen" : "Full screen"}</span>
        </button>
      </header>
      <div className="h-1.5 shrink-0 bg-white/10">
        <div className="h-full bg-gradient-to-r from-[#73e89c] to-[#2fa866] transition-[width] duration-1000" style={{ width: `${progress}%` }} />
      </div>

      {error && <p className="bg-amber-500/20 px-5 py-1.5 text-sm text-amber-200">Connection lost — showing the last update.</p>}

      <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
        {!data ? (
          <p className="mt-20 text-center text-white/60">Loading…</p>
        ) : teams.length === 0 ? (
          <p className="mt-20 text-center text-white/60">No classes in this challenge yet.</p>
        ) : (
          <div className={cn("grid gap-4", cols)}>
            {teams.map((t, i) => (
              <TeamTile key={t.teamId} team={t} assets={assets} web={web} onOpen={() => setFocus(i)} />
            ))}
          </div>
        )}
      </main>

      {showResults && !showWork && data && (
        <ResultsReveal
          title={data.title}
          maxScore={data.maxScore}
          classes={ranked}
          onClose={() => setShowWork(true)}
          closeLabel="Show the work"
        />
      )}

      {focus !== null && teams[focus] && (
        <div className="fixed inset-0 z-[70] flex flex-col bg-[#0b1530]/97 p-4 backdrop-blur-sm sm:p-6">
          <div className="mb-3 flex items-center gap-3">
            <button onClick={() => setFocus((focus - 1 + teams.length) % teams.length)} className="rounded-lg p-2 hover:bg-white/10" aria-label="Previous class">
              <ChevronLeft className="size-6" />
            </button>
            <div className="min-w-0 flex-1">
              <TeamHeading team={teams[focus]} big />
            </div>
            <Stats team={teams[focus]} />
            <button onClick={() => setFocus((focus + 1) % teams.length)} className="rounded-lg p-2 hover:bg-white/10" aria-label="Next class">
              <ChevronRight className="size-6" />
            </button>
            <button onClick={() => setFocus(null)} className="rounded-lg p-2 hover:bg-white/10" aria-label="Close">
              <X className="size-6" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden rounded-xl bg-white">
            <Output team={teams[focus]} assets={assets} web={web} fill />
          </div>
        </div>
      )}
    </div>
  );
}

function TeamTile({ team, assets, web, onOpen }: { team: ScreenTeam; assets: CodingFile[]; web: boolean; onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      className={cn(
        "group flex flex-col overflow-hidden rounded-2xl border bg-[#13244f] text-left transition hover:-translate-y-0.5 hover:shadow-2xl",
        team.status === "LOCKED" ? "border-red-500/70" : team.pasteAttempts > 0 ? "border-amber-400/60" : "border-white/10"
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <div className="min-w-[16rem] flex-1">
          <TeamHeading team={team} />
        </div>
        <Stats team={team} />
      </div>
      <div className="relative mx-3 overflow-hidden rounded-lg bg-white">
        <Output team={team} assets={assets} web={web} />
        <span className="absolute inset-0" />
      </div>
      <p className="flex items-center gap-1.5 truncate px-4 py-2.5 text-xs text-white/60">
        <Users className="size-3.5 shrink-0" />
        {[team.leader, ...team.members].filter(Boolean).join(", ") || "No students yet"}
      </p>
    </button>
  );
}

function TeamHeading({ team, big }: { team: ScreenTeam; big?: boolean }) {
  const status = {
    NOT_STARTED: { label: "Not started", cls: "bg-white/10 text-white/70" },
    CODING: { label: "Coding", cls: "bg-sky-400/20 text-sky-200" },
    SUBMITTED: { label: "Submitted", cls: "bg-emerald-400/20 text-emerald-200" },
    LOCKED: { label: "Locked", cls: "bg-red-500/25 text-red-200" },
  }[team.status];
  return (
    <div className="min-w-0">
      <p className={cn("flex items-center gap-2 font-[family-name:var(--font-display)] font-bold", big ? "text-3xl" : "text-xl")}>
        <span
          className={cn("size-2.5 shrink-0 rounded-full", team.status === "CODING" && team.online ? "animate-pulse bg-[#73e89c]" : "bg-white/25")}
        />
        <span className="truncate">{team.className}</span>
        <span className={cn("rounded-md px-2 py-0.5 text-xs font-semibold", status.cls)}>{status.label}</span>
      </p>
      {team.leader && (
        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-white/60">
          <Crown className="size-3 text-amber-300" /> {team.leader}
        </p>
      )}
    </div>
  );
}

function Stats({ team }: { team: ScreenTeam }) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <span
        className={cn(
          "flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold tabular-nums",
          team.pasteAttempts > 0 ? "bg-amber-400/20 text-amber-200" : "bg-white/5 text-white/50"
        )}
        title="Paste attempts (blocked)"
      >
        <ClipboardX className="size-4" /> {team.pasteAttempts} paste
      </span>
      <span
        className={cn(
          "flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold tabular-nums",
          team.violations >= VIOLATION_LOCK_AT
            ? "bg-red-500/25 text-red-200"
            : team.violations > 0
              ? "bg-amber-400/20 text-amber-200"
              : "bg-white/5 text-white/50"
        )}
        title={team.lastViolation ? `Warnings — last: ${team.lastViolation}` : "Warnings"}
      >
        <ShieldAlert className="size-4" /> {team.violations}/{VIOLATION_LOCK_AT} warnings
      </span>
    </div>
  );
}

// The team's page as it looks right now: a 1280×800 page scaled to the tile.
function Output({ team, assets, web, fill }: { team: ScreenTeam; assets: CodingFile[]; web: boolean; fill?: boolean }) {
  const doc = useMemo(
    () => (web && team.files.length ? buildWebPreview(withAssets(team.files, assets), "index.html") : null),
    [team.files, assets, web]
  );
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.3);
  useEffect(() => {
    const el = box.current;
    if (!el || fill) return;
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / FRAME_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, [fill]);

  if (team.status === "NOT_STARTED") {
    return <Placeholder fill={fill} text="Waiting for the team to start" />;
  }
  if (!web) {
    const code = team.files.find((f) => !isFolderEntry(f.name) && !isImageFile(f.name));
    return (
      <pre className={cn("overflow-hidden bg-[#1e1e1e] p-4 font-mono text-xs text-slate-200", fill ? "h-full" : "aspect-[16/10]")}>
        {code ? code.content.slice(0, 4000) : "No code yet."}
      </pre>
    );
  }
  if (!doc) return <Placeholder fill={fill} text="No page yet" />;
  if (fill) {
    return <iframe title={team.className} srcDoc={doc} sandbox="allow-scripts" className="h-full w-full border-0 bg-white" />;
  }
  return (
    <div ref={box} className="relative aspect-[16/10] w-full overflow-hidden">
      <iframe
        title={team.className}
        srcDoc={doc}
        sandbox="allow-scripts"
        tabIndex={-1}
        className="pointer-events-none absolute top-0 left-0 origin-top-left border-0 bg-white"
        style={{ width: FRAME_W, height: FRAME_H, transform: `scale(${scale})` }}
      />
    </div>
  );
}

function Placeholder({ text, fill }: { text: string; fill?: boolean }) {
  return (
    <div
      className={cn(
        "flex items-center justify-center bg-slate-100 text-sm font-medium text-slate-400",
        fill ? "h-full" : "aspect-[16/10]"
      )}
    >
      {text}
    </div>
  );
}
