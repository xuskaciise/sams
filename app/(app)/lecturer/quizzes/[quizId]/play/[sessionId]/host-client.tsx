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
import { ChoiceShape, EmojiShower, LETTERS, Podium, TimerRing, toneFor } from "@/components/quiz/quiz-ui";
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

  const lobby = state.phase === "LOBBY";
  return (
    <div
      ref={rootRef}
      className={cn(
        "relative flex min-h-[calc(100dvh-8rem)] flex-col overflow-hidden rounded-2xl border border-border",
        state.phase === "LOBBY"
          ? "bg-[radial-gradient(ellipse_at_top,#3a5cb8_0%,#294898_35%,#15255a_100%)]"
          : "bg-[#f5f7fc] site-paper",
        full && "min-h-dvh rounded-none border-0"
      )}
    >
      {state.phase === "LOBBY" && <LobbyBackdrop />}
      {/* Top bar */}
      <header className={cn("relative z-10 flex flex-wrap items-center gap-3 border-b px-4 py-3 backdrop-blur sm:px-6", lobby ? "border-white/10 bg-[#14224d]/40 text-white" : "border-[#dfe5f3] bg-white/90")}>
        <div className="min-w-0 flex-1">
          <div className={cn("truncate font-semibold", lobby ? "text-white" : "text-[#1d3578]")}>{state.quizTitle}</div>
          <div className={cn("truncate text-xs", lobby ? "text-[#b9c7ee]" : "text-slate-500")}>{state.courseName}</div>
        </div>
        <span className={cn("flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold", lobby ? "bg-white/15 text-white" : "bg-[#e9eef9] text-[#1d3578]")}>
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
        <Button
          variant="outline"
          size="icon-sm"
          onClick={toggleFull}
          aria-label={full ? "Exit full screen" : "Full screen"}
          className={cn(lobby && "border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white")}
        >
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
        <footer className={cn("relative z-10 flex items-center justify-end gap-3 border-t px-4 py-3 sm:px-6", lobby ? "border-white/10 bg-[#14224d]/40" : "border-[#dfe5f3] bg-white/90")}>
          {state.phase === "QUESTION" && state.question && (
            <span className="mr-auto text-sm text-slate-600">
              <b className="text-[#1d3578] tabular-nums">{state.question.answered}</b> of {state.players.length} answered
            </span>
          )}
          <Button
            size="lg"
            onClick={next}
            disabled={busy}
            className={cn(lobby && "h-12 bg-[#26890c] px-6 text-base font-bold text-white shadow-[0_4px_0_#1a5f08] hover:bg-[#2f9d12]")}
          >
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
  const qrTarget = `${joinUrl}?pin=${state.pin}`;
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void import("qrcode").then((QR) =>
      QR.toString(qrTarget, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#1d3578", light: "#ffffff" } }).then(
        (svg) => alive && setQr(svg)
      )
    );
    return () => {
      alive = false;
    };
  }, [qrTarget]);

  const classes = new Map<string, number>();
  for (const p of state.players) classes.set(p.classLabel, (classes.get(p.classLabel) ?? 0) + 1);
  const count = state.players.length;

  return (
    <div className="relative flex flex-1 flex-col items-center gap-8 text-white">
      {/* Join card: where to go, the PIN, and a QR code */}
      <div className="quiz-pop flex w-full max-w-5xl flex-col items-stretch gap-6 rounded-[2rem] bg-white/10 p-5 ring-1 ring-white/20 backdrop-blur-md sm:p-7 lg:flex-row lg:items-center">
        <div className="flex flex-1 flex-col gap-5">
          <div>
            <div className="text-sm font-medium text-[#b9c7ee]">Join on your phone at</div>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(joinUrl);
                toast.success("Link copied.");
              }}
              className="mt-1 flex items-center gap-2 text-left font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight break-all sm:text-4xl"
            >
              {display} <Copy className="size-5 text-white/50" />
            </button>
          </div>
          <div>
            <div className="mb-2 text-sm font-medium text-[#b9c7ee]">Game PIN</div>
            <div className="flex gap-2 sm:gap-3" aria-label={`Game PIN ${state.pin}`}>
              {state.pin.split("").map((d, i) => (
                <span
                  key={i}
                  style={{ animationDelay: `${i * 70}ms` }}
                  className="quiz-pin-digit flex h-20 w-14 items-center justify-center rounded-2xl bg-white font-mono text-5xl font-black text-[#1d3578] shadow-[0_6px_0_#9fb2e3] sm:h-24 sm:w-[4.5rem] sm:text-6xl"
                >
                  {d}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-4 rounded-3xl bg-white p-4 text-[#1d3578] lg:flex-col lg:gap-2 lg:p-5">
          <div className="size-32 shrink-0 sm:size-40 [&_svg]:size-full" aria-label="QR code to join">
            {qr ? <div className="size-full" dangerouslySetInnerHTML={{ __html: qr }} /> : <div className="size-full animate-pulse rounded-xl bg-slate-100" />}
          </div>
          <div className="text-sm font-semibold lg:text-center">
            Scan to join
            <div className="text-xs font-normal text-slate-500">PIN is filled in for you</div>
          </div>
        </div>
      </div>

      {/* Who's in */}
      <div className="flex flex-col items-center gap-3">
        <div className="flex items-center gap-3">
          <span className="relative flex size-3">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#73e89c] opacity-75" />
            <span className="relative inline-flex size-3 rounded-full bg-[#73e89c]" />
          </span>
          <span key={count} className="quiz-pop font-[family-name:var(--font-display)] text-4xl font-bold tabular-nums">
            {count}
          </span>
          <span className="text-lg text-[#d5def6]">{count === 1 ? "student joined" : "students joined"}</span>
        </div>
        {classes.size > 1 && (
          <div className="flex flex-wrap justify-center gap-2">
            {[...classes].map(([label, n]) => (
              <span key={label} className="rounded-full bg-white/10 px-3 py-1 text-sm ring-1 ring-white/15">
                {label} · <b className="tabular-nums">{n}</b>
              </span>
            ))}
          </div>
        )}
      </div>

      {count === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 pb-6">
          <div className="flex gap-3">
            {(["triangle", "diamond", "circle", "square"] as const).map((shape, i) => (
              <span
                key={shape}
                style={{ animationDelay: `${i * 180}ms` }}
                className={cn("quiz-bob flex size-12 items-center justify-center rounded-xl", toneFor("MULTIPLE_CHOICE", i).bg)}
              >
                <ChoiceShape shape={shape} className="size-6" />
              </span>
            ))}
          </div>
          <p className="text-lg text-[#d5def6]">Waiting for students to join…</p>
        </div>
      ) : (
        <ul className="grid w-full max-w-6xl grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {state.players.map((p, i) => {
            const tone = toneFor("MULTIPLE_CHOICE", i);
            return (
              <li
                key={p.id}
                className="quiz-pop group relative flex items-center gap-3 rounded-2xl bg-white px-3 py-2.5 text-[#1d3578] shadow-[0_5px_0_rgba(0,0,0,0.18)]"
              >
                <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl text-2xl", tone.bg)}>
                  <span className="quiz-wiggle inline-block">{p.emoji}</span>
                </span>
                <span className="min-w-0">
                  <span className="line-clamp-2 block text-sm leading-tight font-bold">{p.name}</span>
                  {classes.size > 1 && <span className="block truncate text-xs text-slate-500">{p.classLabel}</span>}
                </span>
                <button
                  type="button"
                  onClick={() => onKick(p.id, p.name)}
                  aria-label={`Remove ${p.name}`}
                  className="absolute -top-2 -right-2 hidden size-6 items-center justify-center rounded-full bg-red-600 text-white shadow group-hover:flex focus-visible:flex"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Kahoot shapes drifting slowly behind the lobby. */
function LobbyBackdrop() {
  const items = [
    { shape: "triangle", x: "6%", y: "18%", s: 90, d: 0 },
    { shape: "diamond", x: "84%", y: "12%", s: 70, d: 2 },
    { shape: "circle", x: "12%", y: "72%", s: 60, d: 4 },
    { shape: "square", x: "78%", y: "68%", s: 100, d: 1 },
    { shape: "star", x: "46%", y: "86%", s: 56, d: 3 },
    { shape: "hexagon", x: "58%", y: "8%", s: 50, d: 5 },
  ] as const;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {items.map((it, i) => (
        <span
          key={i}
          className="quiz-float absolute text-white/[0.07]"
          style={{ left: it.x, top: it.y, width: it.s, height: it.s, animationDelay: `${it.d}s` }}
        >
          <ChoiceShape shape={it.shape} className="size-full" />
        </span>
      ))}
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
          const tone = toneFor(d.type, i);
          const dist = q.distribution?.[i];
          const dim = reveal && dist && !dist.correct;
          return (
            <div
              key={i}
              className={cn(
                "relative flex min-h-24 items-center gap-4 overflow-hidden rounded-2xl px-5 py-3 text-xl font-bold shadow-sm transition-opacity sm:text-xl",
                tone.bg,
                tone.text,
                dim && "opacity-35"
              )}
            >
              <ChoiceShape shape={tone.shape} className="size-10 shrink-0 drop-shadow" />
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
