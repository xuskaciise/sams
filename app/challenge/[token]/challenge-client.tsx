"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Code2,
  Expand,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  School,
  ShieldCheck,
  Trophy,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { LANGUAGE_META } from "@/lib/coding";
import { VIOLATION_LOCK_AT, formatDuration } from "@/lib/challenge";
import type { ChallengePublicInfo, PublicStandings } from "@/lib/challenge-server";
import { preloadMonaco } from "@/components/coding/code-editor";
import { enterChallenge, getChallengeResults, startChallenge, type ChallengeWorkspace, type SeatInfo } from "./actions";
import { ResultsReveal } from "@/components/challenge/results-reveal";
import { Arena } from "./arena";

const SESSION_STORE = "sams_challenge_session";
const studentStore = (token: string) => `sams_challenge_student:${token}`;

// One random key per browser: the seat is bound to the computer it started on.
function browserSessionKey(): string {
  let key = localStorage.getItem(SESSION_STORE);
  if (!key || !/^[A-Za-z0-9_-]{20,80}$/.test(key)) {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    key = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    localStorage.setItem(SESSION_STORE, key);
  }
  return key;
}

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso)
  );

type Stage =
  | { kind: "id" }
  | { kind: "seat"; seat: SeatInfo; note?: string }
  | { kind: "work"; seat: SeatInfo; ws: ChallengeWorkspace };

const FAIL_TEXT: Record<string, string> = {
  INVALID: "Type your student ID.",
  NO_MATCH: "This student ID isn't on the list of contestants for this challenge. Check it, or ask the organiser.",
  NOT_LEADER: "Only your team leader's ID opens the editor — your class codes together on one computer.",
  LOCKED_OUT: "Too many tries from this network. Wait a few minutes and try again.",
};

export function ChallengeClient({
  token,
  info,
  standings,
}: {
  token: string;
  info: ChallengePublicInfo;
  standings: PublicStandings | null;
}) {
  const [stage, setStage] = useState<Stage>({ kind: "id" });
  const [studentNo, setStudentNo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const sessionKey = useRef("");
  const [arenaKey, setArenaKey] = useState("");
  // Results: polled after the end so they open by themselves the moment the
  // organiser shows them (once per tab; "See the results" opens them again).
  const [results, setResults] = useState<PublicStandings | null>(standings);
  const [revealOpen, setRevealOpen] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const enter = useCallback(
    async (id: string, note?: string) => {
      setBusy(true);
      setError(null);
      try {
        const r = await enterChallenge({ token, studentNo: id, sessionKey: sessionKey.current });
        if (!r.ok) {
          setError(
            r.reason === "LOCKED_OUT" && r.retryInMinutes
              ? `${FAIL_TEXT.LOCKED_OUT} (${r.retryInMinutes} min)`
              : r.reason === "NOT_LEADER" && r.leaderName
                ? `${FAIL_TEXT.NOT_LEADER} Ask ${r.leaderName} to sign in with their ID.`
                : FAIL_TEXT[r.reason]
          );
          sessionStorage.removeItem(studentStore(token));
          setStage({ kind: "id" });
          return;
        }
        sessionStorage.setItem(studentStore(token), id);
        setStage({ kind: "seat", seat: r.seat, note });
        preloadMonaco();
      } catch {
        setError("No connection. Check the internet and try again.");
      } finally {
        setBusy(false);
      }
    },
    [token]
  );

  // A reload on the same tab comes straight back to the seat screen.
  useEffect(() => {
    sessionKey.current = browserSessionKey();
    const saved = sessionStorage.getItem(studentStore(token));
    if (saved) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restore the ID typed before the reload
      setStudentNo(saved);
      void enter(saved);
    }
  }, [token, enter]);

  // While waiting for the start (or for an unlock), look again by itself.
  const seat = stage.kind === "seat" ? stage.seat : null;
  const startsIn = seat ? new Date(seat.startsAt).getTime() - now : 0;
  useEffect(() => {
    if (!seat) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the start time arrived: ask the server again
    if (seat.phase === "UPCOMING" && startsIn <= 0) void enter(studentNo);
  }, [seat, startsIn, studentNo, enter]);
  useEffect(() => {
    if (!seat || seat.state !== "LOCKED") return;
    const t = setInterval(async () => {
      const r = await enterChallenge({ token, studentNo, sessionKey: sessionKey.current }).catch(() => null);
      if (r?.ok && r.seat.state !== "LOCKED") setStage({ kind: "seat", seat: r.seat, note: "The organiser unlocked your editor. You can continue." });
    }, 8000);
    return () => clearInterval(t);
  }, [seat, token, studentNo]);

  const ended = new Date(info.endsAt).getTime() <= now;
  const working = stage.kind === "work";
  useEffect(() => {
    if (!ended || working) return;
    let stop = false;
    const poll = async () => {
      if (document.hidden) return;
      const r = await getChallengeResults(token).catch(() => undefined);
      if (!stop && r !== undefined) setResults(r);
    };
    void poll();
    const t = setInterval(poll, 10_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [ended, working, token]);
  useEffect(() => {
    if (!results || working) return;
    const key = `sams_challenge_revealed:${token}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the results were just published: show them
    setRevealOpen(true);
  }, [results, working, token]);

  async function goFullscreenAndStart() {
    if (!seat) return;
    if (!document.fullscreenEnabled) {
      toast.error("This browser can't open full screen. Use Chrome, Edge or Firefox on a computer.");
      return;
    }
    setBusy(true);
    try {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      // Chrome/Edge: Esc must be HELD to leave full screen, so a quick Esc
      // (closing a suggestion box) doesn't count as leaving.
      await (navigator as Navigator & { keyboard?: { lock?: (k: string[]) => Promise<void> } }).keyboard
        ?.lock?.(["Escape"])
        .catch(() => undefined);
    } catch {
      setBusy(false);
      toast.error("Allow full screen to start — the challenge only runs in full screen.");
      return;
    }
    try {
      const r = await startChallenge({ token, studentNo, sessionKey: sessionKey.current });
      if (!r.ok) {
        if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
        if ("seat" in r) setStage({ kind: "seat", seat: r.seat });
        else setError(FAIL_TEXT[r.reason]);
        return;
      }
      if (r.workspace.locked) {
        if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
        setStage({ kind: "seat", seat: r.seat });
        return;
      }
      setArenaKey(sessionKey.current);
      setStage({ kind: "work", seat: r.seat, ws: r.workspace });
    } catch {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
      toast.error("No connection. Check the internet and try again.");
    } finally {
      setBusy(false);
    }
  }

  function signOut() {
    sessionStorage.removeItem(studentStore(token));
    setStudentNo("");
    setStage({ kind: "id" });
  }

  if (stage.kind === "work") {
    return (
      <Arena
        token={token}
        studentNo={studentNo}
        sessionKey={arenaKey}
        seat={stage.seat}
        initial={stage.ws}
        onExit={(kind, note) =>
          setStage({
            kind: "seat",
            note,
            seat:
              kind === "TIME_UP"
                ? { ...stage.seat, phase: "ENDED", state: "CODING" }
                : { ...stage.seat, state: kind },
          })
        }
      />
    );
  }

  const meta = LANGUAGE_META[info.language];
  const infoStartsIn = new Date(info.startsAt).getTime() - now;
  const infoEndsIn = new Date(info.endsAt).getTime() - now;
  const reveal = results && (
    <ResultsReveal
      title={info.title}
      maxScore={results.maxScore}
      classes={results.classes}
      highlight={stage.kind === "seat" ? stage.seat.className : null}
      onClose={() => setRevealOpen(false)}
    />
  );

  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col px-4 py-6 sm:py-10">
      <header className="mb-8 flex items-center justify-between gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/siu_wordmark.png" alt="SIU" className="h-9 w-auto" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/fect_logo.png" alt="FECT" className="h-11 w-auto" />
      </header>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="bg-[#294898] px-6 py-6 text-white sm:px-8">
          <p className="flex items-center gap-2 text-sm text-white/75">
            <Trophy className="size-4" /> Coding challenge{info.subject ? ` · ${info.subject}` : ""}
          </p>
          <h1 className="mt-1 font-[family-name:var(--font-display)] text-2xl font-bold sm:text-3xl">{info.title}</h1>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-white/85">
            <span className="flex items-center gap-1.5">
              <CalendarClock className="size-4" /> {when(info.startsAt)}
            </span>
            <span className="flex items-center gap-1.5">
              <Code2 className="size-4" /> {meta.label}
            </span>
            {info.classes.length > 0 && (
              <span className="flex items-center gap-1.5">
                <School className="size-4" /> {info.classes.join(" vs ")}
              </span>
            )}
          </div>
        </div>

        <div className="px-6 py-6 sm:px-8">
          {stage.kind === "id" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (studentNo.trim()) void enter(studentNo.trim());
              }}
              className="flex flex-col gap-4"
            >
              <Countdown startsIn={infoStartsIn} endsIn={infoEndsIn} />
              <label className="flex flex-col gap-2">
                <span className="text-sm font-medium">Team leader&apos;s student ID</span>
                <input
                  value={studentNo}
                  onChange={(e) => setStudentNo(e.target.value)}
                  autoFocus
                  autoComplete="off"
                  placeholder="e.g. CMS2401"
                  className="h-12 rounded-xl border border-slate-300 px-4 text-lg font-semibold tracking-wide outline-none focus:border-[#294898] focus:ring-4 focus:ring-[#294898]/15"
                />
              </label>
              {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <button
                type="submit"
                disabled={busy || !studentNo.trim()}
                className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#294898] font-semibold text-white transition hover:bg-[#1d3578] disabled:opacity-50"
              >
                {busy && <Loader2 className="size-4 animate-spin" />} Continue
              </button>
              {infoEndsIn <= 0 && results && <Standings standings={results} onOpen={() => setRevealOpen(true)} />}
            </form>
          )}

          {stage.kind === "seat" && (
            <SeatScreen
              seat={stage.seat}
              note={stage.note}
              now={now}
              busy={busy}
              standings={results}
              onOpenResults={() => setRevealOpen(true)}
              onStart={goFullscreenAndStart}
              onSignOut={signOut}
            />
          )}
        </div>
      </section>

      <p className="mt-6 text-center text-xs text-slate-500">Faculty of Engineering &amp; Computer Technology · SIU</p>
      {revealOpen && reveal}
    </div>
  );
}

function Countdown({ startsIn, endsIn }: { startsIn: number; endsIn: number }) {
  if (startsIn > 0)
    return (
      <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3">
        <span className="flex items-center gap-2 text-sm text-slate-600">
          <Clock className="size-4" /> Starts in
        </span>
        <span className="font-mono text-xl font-bold tabular-nums text-[#294898]" suppressHydrationWarning>{formatDuration(startsIn)}</span>
      </div>
    );
  if (endsIn > 0)
    return (
      <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-4 py-3">
        <span className="flex items-center gap-2 text-sm font-medium text-emerald-800">
          <span className="size-2 animate-pulse rounded-full bg-emerald-500" /> Live now — time left
        </span>
        <span className="font-mono text-xl font-bold tabular-nums text-emerald-800" suppressHydrationWarning>{formatDuration(endsIn)}</span>
      </div>
    );
  return <div className="rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-600">This challenge has finished.</div>;
}

const RULES = [
  "The editor opens in full screen. Stay in it until you submit.",
  "Don't switch tabs, windows or apps, and don't leave full screen.",
  "Pasting code from anywhere else is blocked. Copy and paste inside your own files works.",
  `The first time you leave, you get one warning. The second time, your editor locks.`,
  "Your work saves by itself. Press Submit when you're done.",
];

function SeatScreen({
  seat,
  note,
  now,
  busy,
  standings,
  onOpenResults,
  onStart,
  onSignOut,
}: {
  seat: SeatInfo;
  note?: string;
  now: number;
  busy: boolean;
  standings: PublicStandings | null;
  onOpenResults: () => void;
  onStart: () => void;
  onSignOut: () => void;
}) {
  const startsIn = new Date(seat.startsAt).getTime() - now;
  const endsIn = new Date(seat.endsAt).getTime() - now;
  const fsOk = typeof document !== "undefined" && document.fullscreenEnabled;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-full bg-[#294898]/10 text-lg font-bold text-[#294898]">
          {seat.fullName.charAt(0)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 font-semibold">
            {seat.fullName}
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Team leader</span>
          </p>
          <p className="text-sm text-slate-500">
            Competing for <span className="font-semibold text-slate-700">{seat.className}</span>
            {seat.members.length > 0 && <> · with {seat.members.join(", ")}</>}
          </p>
        </div>
        <button onClick={onSignOut} className="flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
          <LogOut className="size-4" /> Not you?
        </button>
      </div>

      {note && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{note}</p>}

      {seat.state === "SUBMITTED" ? (
        <Done title="Your work is submitted" text="Well done. The organisers will score it after the challenge.">
          {standings && <Standings standings={standings} onOpen={onOpenResults} />}
        </Done>
      ) : seat.state === "LOCKED" ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-5 py-8 text-center">
          <Lock className="size-9 text-red-600" />
          <p className="text-lg font-semibold text-red-800">Your editor is locked</p>
          <p className="max-w-md text-sm text-red-700">
            You left the challenge a second time. Your work up to that moment is saved. Tell the organiser — only they can
            unlock it. This page checks again by itself.
          </p>
        </div>
      ) : seat.state === "OTHER_COMPUTER" ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-8 text-center">
          <Laptop className="size-9 text-amber-600" />
          <p className="text-lg font-semibold text-amber-900">You started on another computer</p>
          <p className="max-w-md text-sm text-amber-800">
            Go back to that computer. If it stopped working, ask the organiser to let you continue on this one.
          </p>
        </div>
      ) : seat.phase === "UPCOMING" ? (
        <>
          <Countdown startsIn={startsIn} endsIn={endsIn} />
          <Rules />
          <p className="text-center text-sm text-slate-500">The start button appears here when the time comes.</p>
        </>
      ) : seat.phase === "ENDED" || endsIn <= 0 ? (
        <Done title="Time is over" text="Your last saved work is what the organisers will score.">
          {standings && <Standings standings={standings} onOpen={onOpenResults} />}
        </Done>
      ) : (
        <>
          <Countdown startsIn={startsIn} endsIn={endsIn} />
          <Rules />
          {seat.state === "CODING" && (
            <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              You left the challenge page. Going back counts as{" "}
              {seat.violations + 1 >= VIOLATION_LOCK_AT ? "your second time — your editor will lock." : "your one warning."}
            </p>
          )}
          {!fsOk ? (
            <p className="rounded-lg bg-red-50 px-3 py-3 text-sm text-red-700">
              This device can&apos;t open full screen. Use a computer with Chrome, Edge or Firefox.
            </p>
          ) : (
            <button
              onClick={onStart}
              disabled={busy}
              className="flex h-14 items-center justify-center gap-2 rounded-xl bg-[#2fa866] text-lg font-semibold text-white transition hover:bg-[#268a54] disabled:opacity-60"
            >
              {busy ? <Loader2 className="size-5 animate-spin" /> : <Expand className="size-5" />}
              {seat.state === "CODING" ? "Go back to full screen" : "Enter full screen and start"}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function Rules() {
  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <p className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <ShieldCheck className="size-4 text-[#294898]" /> Rules
      </p>
      <ul className="flex flex-col gap-2 text-sm text-slate-600">
        {RULES.map((r) => (
          <li key={r} className="flex gap-2">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[#294898]" /> {r}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Done({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-center gap-2 rounded-xl bg-emerald-50 px-5 py-8 text-center">
        <CheckCircle2 className="size-10 text-emerald-600" />
        <p className="text-lg font-semibold text-emerald-900">{title}</p>
        <p className="text-sm text-emerald-800">{text}</p>
      </div>
      {children}
    </div>
  );
}

function Standings({ standings, onOpen }: { standings: PublicStandings; onOpen: () => void }) {
  const medal = (r: number) => (r === 1 ? "🥇" : r === 2 ? "🥈" : r === 3 ? "🥉" : r);
  return (
    <div>
      <div className="rounded-xl border border-slate-200">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
          <p className="text-sm font-semibold">Results</p>
          <button
            onClick={onOpen}
            className="flex items-center gap-1.5 rounded-lg bg-[#294898] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1d3578]"
          >
            <Trophy className="size-3.5" /> See the results
          </button>
        </div>
        <ol className="divide-y divide-slate-100">
          {standings.classes.map((c) => (
            <li key={c.className} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="w-6 text-center">{medal(c.rank)}</span>
              <span className="flex-1 font-medium">{c.className}</span>
              <span className="text-right tabular-nums">
                <span className="block font-bold">{c.percent}%</span>
                <span className="block text-xs text-slate-500">
                  {c.total} / {standings.maxScore}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
