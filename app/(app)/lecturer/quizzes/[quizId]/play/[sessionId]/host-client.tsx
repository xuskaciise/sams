"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, BarChart3, CheckCircle2, Copy, Maximize, Minimize, Square, Users, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { getActionErrorMessage } from "@/lib/action-error";
import { useVisibleInterval } from "@/lib/use-visible-interval";
import { QUESTION_TYPE_LABEL } from "@/lib/quiz";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CHOICE_TONES, EmojiShower, LETTERS, Podium, TimerRing } from "@/components/quiz/quiz-ui";
import { advanceQuiz, endQuizSession, getHostState, removeQuizPlayer, type HostState } from "../../../actions";

const POLL_MS = 1200;

export function HostClient({ initial, joinUrl }: { initial: HostState; joinUrl: string }) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [receivedAt, setReceivedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [full, setFull] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await getHostState(state.sessionId);
      setState(s);
      setReceivedAt(Date.now());
    } catch {
      /* keep the last state; the next poll retries */
    }
  }, [state.sessionId]);

  useVisibleInterval(refresh, state.phase === "FINISHED" ? 60_000 : POLL_MS);

  // Local clock for the countdown between polls.
  useEffect(() => {
    if (state.phase !== "QUESTION") return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [state.phase]);

  const remaining = state.question ? Math.max(0, state.question.remainingMs - (now - receivedAt)) : 0;
  const timeUp = state.phase === "QUESTION" && remaining <= 0;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- poll once the moment the countdown hits zero
    if (timeUp) void refresh();
  }, [timeUp, refresh]);

  useEffect(() => {
    const onChange = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  async function next() {
    setBusy(true);
    try {
      await advanceQuiz(state.sessionId);
      await refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not move on."));
    } finally {
      setBusy(false);
    }
  }

  async function end() {
    if (!window.confirm("End the game now? Students keep the points they already have.")) return;
    try {
      await endQuizSession(state.sessionId);
      await refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not end the game."));
    }
  }

  async function kick(playerId: string, name: string) {
    if (!window.confirm(`Remove ${name}? They can join again with the PIN.`)) return;
    try {
      await removeQuizPlayer({ sessionId: state.sessionId, playerId });
      await refresh();
    } catch (e) {
      toast.error(getActionErrorMessage(e, "Could not remove the student."));
    }
  }

  function toggleFull() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen?.();
  }

  const isLast = state.currentIndex >= state.totalQuestions - 1;

  return (
    <div
      ref={rootRef}
      className={cn(
        "relative flex min-h-[calc(100dvh-8rem)] flex-col overflow-hidden rounded-2xl border border-border bg-[#f5f7fc] site-paper",
        full && "min-h-dvh rounded-none border-0"
      )}
    >
      {/* Top bar */}
      <header className="relative z-10 flex flex-wrap items-center gap-3 border-b border-[#dfe5f3] bg-white/90 px-4 py-3 backdrop-blur sm:px-6">
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-[#1d3578]">{state.quizTitle}</div>
          <div className="truncate text-xs text-slate-500">{state.courseName}</div>
        </div>
        <span className="flex items-center gap-1.5 rounded-full bg-[#e9eef9] px-3 py-1 text-sm font-semibold text-[#1d3578]">
          <Users className="size-4" /> {state.players.length}
        </span>
        {state.phase !== "LOBBY" && state.phase !== "FINISHED" && (
          <span className="rounded-full bg-white px-3 py-1 text-sm font-medium text-slate-600 ring-1 ring-[#dfe5f3]">
            Question {state.currentIndex + 1} / {state.totalQuestions}
          </span>
        )}
        {state.phase !== "LOBBY" && state.phase !== "FINISHED" && (
          <span className="rounded-full bg-white px-3 py-1 font-mono text-sm font-semibold tracking-widest text-[#1d3578] ring-1 ring-[#dfe5f3]">
            PIN {state.pin}
          </span>
        )}
        <Button variant="outline" size="icon-sm" onClick={toggleFull} aria-label={full ? "Exit full screen" : "Full screen"}>
          {full ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
        </Button>
        {state.phase !== "FINISHED" && (
          <Button variant="outline" size="sm" onClick={end} className="text-red-600">
            <Square className="size-3.5" /> End game
          </Button>
        )}
      </header>

      <main className="relative z-10 flex flex-1 flex-col px-4 py-6 sm:px-8">
        {state.phase === "LOBBY" && <Lobby state={state} joinUrl={joinUrl} onKick={kick} />}
        {state.phase === "QUESTION" && state.question && <QuestionScreen state={state} remaining={remaining} />}
        {state.phase === "REVEAL" && state.question && <RevealScreen state={state} />}
        {state.phase === "FINISHED" && <FinalScreen state={state} />}
      </main>

      {state.phase !== "FINISHED" && (
        <footer className="relative z-10 flex items-center justify-end gap-3 border-t border-[#dfe5f3] bg-white/90 px-4 py-3 sm:px-6">
          {state.phase === "QUESTION" && state.question && (
            <span className="mr-auto text-sm text-slate-600">
              <b className="text-[#1d3578] tabular-nums">{state.question.answered}</b> of {state.players.length} answered
            </span>
          )}
          <Button size="lg" onClick={next} disabled={busy}>
            {state.phase === "LOBBY"
              ? "Start the first question"
              : state.phase === "QUESTION"
                ? "Show the answer"
                : isLast
                  ? "Show the winners"
                  : "Next question"}
            <ArrowRight className="size-4" />
          </Button>
        </footer>
      )}

      {state.phase === "FINISHED" && (
        <footer className="relative z-10 flex flex-wrap items-center justify-end gap-3 border-t border-[#dfe5f3] bg-white/90 px-4 py-3 sm:px-6">
          <Button variant="outline" onClick={() => router.push(`/lecturer/quizzes/${state.quizId}`)}>
            Back to the quiz
          </Button>
          <Button nativeButton={false} render={<Link href={`/lecturer/quizzes/${state.quizId}/results/${state.sessionId}`} />}>
            <BarChart3 className="size-4" /> Marks for every student
          </Button>
        </footer>
      )}
    </div>
  );
}

function Lobby({
  state,
  joinUrl,
  onKick,
}: {
  state: HostState;
  joinUrl: string;
  onKick: (id: string, name: string) => void;
}) {
  const display = joinUrl.replace(/^https?:\/\//, "");
  return (
    <div className="flex flex-1 flex-col items-center gap-8">
      <div className="flex w-full max-w-3xl flex-col items-center gap-5 rounded-3xl bg-white px-6 py-8 text-center shadow-[0_24px_60px_-30px_rgb(29_53_120/0.45)] ring-1 ring-[#dfe5f3] sm:flex-row sm:text-left">
        <div className="flex-1">
          <div className="text-sm font-medium text-slate-500">On your phone, open</div>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(joinUrl);
              toast.success("Link copied.");
            }}
            className="mt-1 flex items-center gap-2 font-[family-name:var(--font-display)] text-2xl font-bold text-[#294898] sm:text-3xl"
          >
            {display} <Copy className="size-4 text-slate-400" />
          </button>
          <div className="mt-1 text-sm text-slate-500">then type the game PIN and your student ID.</div>
        </div>
        <div className="rounded-2xl bg-[#1d3578] px-6 py-4 text-white">
          <div className="text-xs font-medium text-[#9fb2e3]">Game PIN</div>
          <div className="font-mono text-5xl font-bold tracking-[0.18em] sm:text-6xl">{state.pin}</div>
        </div>
      </div>

      {state.players.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-slate-500">
          <div className="quiz-bob text-5xl">⏳</div>
          <p>Waiting for students to join…</p>
        </div>
      ) : (
        <div className="w-full">
          <p className="mb-4 text-center text-sm font-medium text-slate-600">
            {state.players.length} student{state.players.length === 1 ? "" : "s"} in the game
          </p>
          <ul className="flex flex-wrap justify-center gap-2.5">
            {state.players.map((p) => (
              <li
                key={p.id}
                className="quiz-pop group relative flex items-center gap-2 rounded-full bg-white py-1.5 pr-4 pl-1.5 shadow-sm ring-1 ring-[#dfe5f3]"
              >
                <span className="flex size-9 items-center justify-center rounded-full bg-[#e9eef9] text-2xl">{p.emoji}</span>
                <span className="text-sm font-semibold text-[#1d3578]">{p.name}</span>
                <button
                  type="button"
                  onClick={() => onKick(p.id, p.name)}
                  aria-label={`Remove ${p.name}`}
                  className="absolute -top-1.5 -right-1.5 hidden size-5 items-center justify-center rounded-full bg-red-600 text-white group-hover:flex"
                >
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function QuestionBody({ q, reveal }: { q: NonNullable<HostState["question"]>; reveal: boolean }) {
  const d = q.data;
  if (d.type === "MULTIPLE_CHOICE" || d.type === "TRUE_FALSE") {
    const labels = d.type === "MULTIPLE_CHOICE" ? d.choices : ["True", "False"];
    const total = (q.distribution ?? []).reduce((s, x) => s + x.count, 0);
    return (
      <div className={cn("grid w-full gap-3", labels.length > 2 ? "sm:grid-cols-2" : "grid-cols-2")}>
        {labels.map((label, i) => {
          const tone = CHOICE_TONES[i % CHOICE_TONES.length];
          const dist = q.distribution?.[i];
          const dim = reveal && dist && !dist.correct;
          return (
            <div
              key={i}
              className={cn(
                "relative flex min-h-20 items-center gap-3 overflow-hidden rounded-2xl px-4 py-3 text-lg font-semibold shadow-sm transition-opacity sm:text-xl",
                tone.bg,
                tone.text,
                dim && "opacity-35"
              )}
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/20 text-base">
                {d.type === "MULTIPLE_CHOICE" ? LETTERS[i] : i === 0 ? "✓" : "✗"}
              </span>
              <span className="flex-1 break-words">{label}</span>
              {reveal && dist && (
                <span className="flex items-center gap-2 text-base">
                  {dist.correct && <CheckCircle2 className="size-6" />}
                  <span className="tabular-nums">{dist.count}</span>
                </span>
              )}
              {reveal && dist && total > 0 && (
                <span className="absolute inset-x-0 bottom-0 h-1.5 bg-white/40" style={{ width: `${(dist.count / total) * 100}%` }} />
              )}
            </div>
          );
        })}
      </div>
    );
  }
  if (d.type === "FILL_BLANK") {
    return (
      <p className="text-center font-[family-name:var(--font-display)] text-2xl font-semibold text-[#1d3578] sm:text-4xl">
        {d.before}
        <span className="mx-2 inline-block min-w-28 border-b-4 border-[#2fa866] align-baseline text-[#2fa866]">
          {reveal ? q.correctAnswer : "\u00a0"}
        </span>
        {d.after}
      </p>
    );
  }
  if (d.type === "MATCHING") {
    return (
      <div className="grid w-full max-w-3xl gap-6 sm:grid-cols-2">
        <ol className="flex flex-col gap-2">
          {d.left.map((l, i) => (
            <li key={i} className="flex items-center gap-2 rounded-xl bg-white px-4 py-3 font-medium text-[#1d3578] ring-1 ring-[#dfe5f3]">
              <span className="flex size-7 items-center justify-center rounded-md bg-[#e9eef9] text-sm">{i + 1}</span> {l}
            </li>
          ))}
        </ol>
        <ul className="flex flex-col gap-2">
          {d.right.map((r, i) => (
            <li key={i} className="flex items-center gap-2 rounded-xl bg-white px-4 py-3 font-medium text-slate-700 ring-1 ring-[#dfe5f3]">
              <span className="flex size-7 items-center justify-center rounded-md bg-slate-100 text-sm">{LETTERS[i] ?? i + 1}</span> {r}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className="rounded-2xl bg-white px-6 py-5 text-center text-slate-600 ring-1 ring-[#dfe5f3]">
      ✍️ Students type their answer on their phones.
    </div>
  );
}

function QuestionScreen({ state, remaining }: { state: HostState; remaining: number }) {
  const q = state.question!;
  return (
    <div className="flex flex-1 flex-col items-center gap-6">
      <div className="flex w-full max-w-5xl items-start gap-5">
        <div className="min-w-0 flex-1">
          <div className="mb-2 text-sm font-medium text-[#2fa866]">{QUESTION_TYPE_LABEL[q.type]}</div>
          {q.data.type !== "FILL_BLANK" && (
            <h2 className="font-[family-name:var(--font-display)] text-2xl leading-tight font-bold text-[#1d3578] sm:text-4xl">
              {q.prompt}
            </h2>
          )}
        </div>
        <TimerRing remainingMs={remaining} totalMs={q.timeLimitSec * 1000} size={110} />
      </div>
      <div className="flex w-full max-w-5xl flex-1 items-center justify-center">
        <QuestionBody q={q} reveal={false} />
      </div>
      <div className="h-2 w-full max-w-5xl overflow-hidden rounded-full bg-[#e5eaf5]">
        <div
          className="h-full rounded-full bg-[#2fa866] transition-[width] duration-500"
          style={{ width: `${state.players.length ? (q.answered / state.players.length) * 100 : 0}%` }}
        />
      </div>
    </div>
  );
}

function RevealScreen({ state }: { state: HostState }) {
  const q = state.question!;
  const top = state.leaderboard.slice(0, 5);
  return (
    <div className="flex flex-1 flex-col items-center gap-6">
      <div className="w-full max-w-5xl">
        {q.data.type !== "FILL_BLANK" && (
          <h2 className="font-[family-name:var(--font-display)] text-xl leading-tight font-bold text-[#1d3578] sm:text-3xl">{q.prompt}</h2>
        )}
      </div>
      <div className="flex w-full max-w-5xl justify-center">
        <QuestionBody q={q} reveal />
      </div>
      {q.data.type !== "MULTIPLE_CHOICE" && q.data.type !== "TRUE_FALSE" && q.data.type !== "FILL_BLANK" && (
        <div className="w-full max-w-5xl rounded-2xl bg-[#e8f7ee] px-5 py-4 text-[#14532d] ring-1 ring-[#bfe8cf]">
          <div className="text-xs font-semibold">Correct answer</div>
          <div className="text-lg font-semibold">{q.correctAnswer}</div>
        </div>
      )}
      <div className="text-sm text-slate-600">
        <b className="text-[#1f8f52]">{q.correctCount ?? 0}</b> of {state.players.length} got it right
      </div>
      {top.length > 0 && (
        <div className="w-full max-w-2xl rounded-2xl bg-white p-3 ring-1 ring-[#dfe5f3]">
          <div className="px-2 pb-2 text-xs font-semibold text-slate-500">Top {top.length}</div>
          <ol className="flex flex-col gap-1">
            {top.map((p) => (
              <li key={p.id} className="quiz-slide flex items-center gap-3 rounded-xl px-2 py-1.5 odd:bg-[#f5f7fc]">
                <span className="w-6 text-center font-bold text-[#294898] tabular-nums">{p.rank}</span>
                <span className="text-2xl">{p.emoji}</span>
                <span className="flex-1 truncate font-medium text-[#1d3578]">{p.name}</span>
                <span className="font-semibold text-slate-700 tabular-nums">{p.points.toLocaleString()}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

function FinalScreen({ state }: { state: HostState }) {
  const board = state.leaderboard;
  return (
    <div className="flex flex-1 flex-col items-center gap-8">
      <EmojiShower contained emojis={board.slice(0, 3).map((p) => p.emoji)} />
      <h2 className="relative font-[family-name:var(--font-display)] text-3xl font-bold text-[#1d3578] sm:text-5xl">And the winners are…</h2>
      {board.length === 0 ? (
        <p className="text-slate-500">No one played this game.</p>
      ) : (
        <>
          <Podium entries={board.slice(0, 3)} />
          {board.length > 3 && (
            <ol className="relative w-full max-w-2xl rounded-2xl bg-white p-3 ring-1 ring-[#dfe5f3]">
              {board.slice(3, 15).map((p) => (
                <li key={p.id} className="flex items-center gap-3 rounded-xl px-2 py-1.5 odd:bg-[#f5f7fc]">
                  <span className="w-6 text-center font-bold text-[#294898] tabular-nums">{p.rank}</span>
                  <span className="text-xl">{p.emoji}</span>
                  <span className="flex-1 truncate font-medium text-[#1d3578]">{p.name}</span>
                  <span className="text-sm text-slate-500 tabular-nums">{p.marks} / {state.totalMarks}</span>
                  <span className="w-20 text-right font-semibold text-slate-700 tabular-nums">{p.points.toLocaleString()}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </div>
  );
}
