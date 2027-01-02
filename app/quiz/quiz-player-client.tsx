"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { ArrowRight, Check, Loader2, LogOut, Send } from "lucide-react";
import { QUIZ_EMOJIS, type QuizResponse } from "@/lib/quiz";
import type { PlayerState } from "@/lib/quiz-server";
import { useVisibleInterval } from "@/lib/use-visible-interval";
import { cn } from "@/lib/utils";
import { ChoiceShape, EmojiShower, Podium, TimerRing, toneFor } from "@/components/quiz/quiz-ui";
import { checkQuizPin, findMeForQuiz, getMyQuizState, joinQuiz, submitQuizAnswer } from "./actions";

const STORE = "sams_quiz_player";
const POLL_MS = 1200;

interface Saved {
  pin: string;
  playerId: string;
  key: string;
}

type Step =
  | { kind: "pin" }
  | { kind: "id"; pin: string; quizTitle: string; courseName: string }
  | { kind: "emoji"; pin: string; studentNo: string; name: string; classLabel: string; taken: string[] }
  | { kind: "play"; saved: Saved };

function loadSaved(): Saved | null {
  try {
    const raw = localStorage.getItem(STORE);
    const s = raw ? (JSON.parse(raw) as Saved) : null;
    return s && s.playerId && s.key ? s : null;
  } catch {
    return null;
  }
}

export function QuizPlayerClient({ initialPin = "" }: { initialPin?: string }) {
  const [step, setStep] = useState<Step>({ kind: "pin" });
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const saved = loadSaved();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resume a game saved in this browser (localStorage is client-only)
    if (saved) setStep({ kind: "play", saved });
  }, []);

  function leave(message?: string) {
    localStorage.removeItem(STORE);
    setNotice(message ?? null);
    setStep({ kind: "pin" });
  }

  return (
    <div className="relative flex min-h-dvh flex-col">
      <header className="flex items-center gap-2.5 px-4 py-3">
        <Image src="/fect_logo.png" alt="" width={34} height={34} className="size-8 object-contain" />
        <span className="font-[family-name:var(--font-display)] font-bold text-[#1d3578]">FECT Live Quiz</span>
        {step.kind === "play" && (
          <button
            type="button"
            onClick={() => window.confirm("Leave this game?") && leave()}
            className="ml-auto flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium text-slate-500 hover:bg-white"
          >
            <LogOut className="size-3.5" /> Leave
          </button>
        )}
      </header>

      <main className="flex flex-1 flex-col items-center px-4 pb-8">
        {step.kind === "pin" && (
          <PinStep
            initialPin={initialPin}
            notice={notice}
            onOk={(pin, quizTitle, courseName) => {
              setNotice(null);
              setStep({ kind: "id", pin, quizTitle, courseName });
            }}
          />
        )}
        {step.kind === "id" && (
          <IdStep
            step={step}
            onBack={() => setStep({ kind: "pin" })}
            onOk={(studentNo, name, classLabel, taken) =>
              setStep({ kind: "emoji", pin: step.pin, studentNo, name, classLabel, taken })
            }
          />
        )}
        {step.kind === "emoji" && (
          <EmojiStep
            step={step}
            onBack={() => setStep({ kind: "pin" })}
            onJoined={(saved) => {
              localStorage.setItem(STORE, JSON.stringify(saved));
              setStep({ kind: "play", saved });
            }}
          />
        )}
        {step.kind === "play" && <Play saved={step.saved} onGone={leave} />}
      </main>
    </div>
  );
}

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("w-full max-w-md rounded-3xl bg-white p-6 shadow-[0_24px_60px_-30px_rgb(29_53_120/0.45)] ring-1 ring-[#dfe5f3]", className)}>
      {children}
    </div>
  );
}

function BigButton({ children, disabled, busy, type = "submit", onClick }: {
  children: React.ReactNode;
  disabled?: boolean;
  busy?: boolean;
  type?: "submit" | "button";
  onClick?: () => void;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || busy}
      className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-[#294898] text-base font-semibold text-white transition-colors hover:bg-[#1d3578] disabled:opacity-50"
    >
      {busy ? <Loader2 className="size-5 animate-spin" /> : children}
    </button>
  );
}

function PinStep({
  initialPin,
  notice,
  onOk,
}: {
  initialPin: string;
  notice: string | null;
  onOk: (pin: string, title: string, course: string) => void;
}) {
  const [pin, setPin] = useState(initialPin);
  const [error, setError] = useState<string | null>(notice);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await checkQuizPin(pin);
    setBusy(false);
    if (res.ok) onOk(pin, res.quizTitle, res.courseName);
    else
      setError(
        res.reason === "LOCKED"
          ? `Too many wrong PINs. Try again in ${res.retryInMinutes} min.`
          : "No game with that PIN is running. Check the PIN on the screen."
      );
  }

  return (
    <div className="flex w-full flex-1 flex-col items-center justify-center gap-6">
      <div className="text-center">
        <div className="quiz-bob text-6xl">🎯</div>
        <h1 className="mt-3 font-[family-name:var(--font-display)] text-3xl font-bold text-[#1d3578]">Join the quiz</h1>
        <p className="mt-1 text-sm text-slate-500">Type the game PIN shown on your lecturer&apos;s screen.</p>
      </div>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <input
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="Game PIN"
            aria-label="Game PIN"
            className="h-16 w-full rounded-2xl border-2 border-[#dfe5f3] bg-[#f8faff] text-center font-mono text-3xl font-bold tracking-[0.3em] text-[#1d3578] outline-none placeholder:text-xl placeholder:tracking-normal placeholder:text-slate-400 focus:border-[#294898]"
          />
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <BigButton disabled={pin.length !== 6} busy={busy}>
            Enter <ArrowRight className="size-5" />
          </BigButton>
        </form>
      </Card>
    </div>
  );
}

function IdStep({
  step,
  onBack,
  onOk,
}: {
  step: { pin: string; quizTitle: string; courseName: string };
  onBack: () => void;
  onOk: (studentNo: string, name: string, classLabel: string, taken: string[]) => void;
}) {
  const [studentNo, setStudentNo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await findMeForQuiz({ pin: step.pin, studentNo });
    setBusy(false);
    if (res.ok) return onOk(studentNo.trim(), res.name, res.classLabel, res.takenEmojis);
    setError(
      res.reason === "ALREADY_JOINED"
        ? "This student ID has already joined the game. If it was you on another device, ask your lecturer to remove you, then join again."
        : res.reason === "NOT_FOUND"
          ? "This game has ended."
          : res.reason === "LOCKED"
            ? `Too many tries. Wait ${res.retryInMinutes} min.`
            : "We couldn't find that student ID in this course. Check it and try again."
    );
  }

  return (
    <div className="flex w-full flex-1 flex-col items-center justify-center gap-6">
      <div className="text-center">
        <p className="text-sm font-medium text-[#2fa866]">{step.courseName}</p>
        <h1 className="mt-1 font-[family-name:var(--font-display)] text-2xl font-bold text-[#1d3578]">{step.quizTitle}</h1>
      </div>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <label className="text-sm font-semibold text-[#1d3578]" htmlFor="sid">
            Your student ID
          </label>
          <input
            id="sid"
            autoFocus
            autoComplete="off"
            value={studentNo}
            onChange={(e) => setStudentNo(e.target.value)}
            placeholder="e.g. CMS2601"
            maxLength={40}
            className="h-14 w-full rounded-2xl border-2 border-[#dfe5f3] bg-[#f8faff] px-4 text-center text-xl font-semibold text-[#1d3578] uppercase outline-none placeholder:text-base placeholder:font-normal placeholder:normal-case placeholder:text-slate-400 focus:border-[#294898]"
          />
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <BigButton disabled={!studentNo.trim()} busy={busy}>
            Next <ArrowRight className="size-5" />
          </BigButton>
          <button type="button" onClick={onBack} className="text-sm text-slate-500">
            Wrong PIN? Go back
          </button>
        </form>
      </Card>
    </div>
  );
}

function EmojiStep({
  step,
  onBack,
  onJoined,
}: {
  step: { pin: string; studentNo: string; name: string; classLabel: string; taken: string[] };
  onBack: () => void;
  onJoined: (s: Saved) => void;
}) {
  const free = QUIZ_EMOJIS.filter((e) => !step.taken.includes(e));
  const [emoji, setEmoji] = useState<string>(free[0] ?? QUIZ_EMOJIS[0]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function join() {
    setBusy(true);
    setError(null);
    const res = await joinQuiz({ pin: step.pin, studentNo: step.studentNo, emoji });
    setBusy(false);
    if (res.ok) return onJoined({ pin: step.pin, playerId: res.playerId, key: res.key });
    setError(
      res.reason === "ALREADY_JOINED"
        ? "This student ID has already joined the game."
        : res.reason === "NOT_FOUND"
          ? "This game has ended."
          : "Could not join. Please try again."
    );
  }

  return (
    <div className="flex w-full flex-1 flex-col items-center justify-center gap-6">
      <Card className="flex flex-col items-center gap-5 text-center">
        <div className="quiz-pop flex size-24 items-center justify-center rounded-full bg-[#e9eef9] text-6xl">{emoji}</div>
        <div>
          <div className="text-xs font-medium text-slate-500">Welcome</div>
          <div className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#1d3578]">{step.name}</div>
          <div className="text-sm text-slate-500">{step.classLabel}</div>
        </div>
        <div className="w-full">
          <div className="mb-2 text-sm font-semibold text-[#1d3578]">Pick your emoji</div>
          <div className="grid grid-cols-6 gap-2">
            {QUIZ_EMOJIS.map((e) => {
              const taken = step.taken.includes(e);
              return (
                <button
                  key={e}
                  type="button"
                  disabled={taken}
                  onClick={() => setEmoji(e)}
                  aria-label={`Emoji ${e}${taken ? " (taken)" : ""}`}
                  className={cn(
                    "flex aspect-square items-center justify-center rounded-xl text-2xl transition-transform",
                    e === emoji ? "scale-110 bg-[#294898] shadow-md" : "bg-[#f5f7fc] hover:scale-105",
                    taken && "opacity-25"
                  )}
                >
                  {e}
                </button>
              );
            })}
          </div>
        </div>
        {error && <p className="w-full rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <BigButton type="button" onClick={join} busy={busy}>
          Join the game
        </BigButton>
        <button type="button" onClick={onBack} className="text-sm text-slate-500">
          Not you? Start again
        </button>
      </Card>
    </div>
  );
}

// ---------------- playing ----------------

function Play({ saved, onGone }: { saved: Saved; onGone: (message?: string) => void }) {
  const [state, setState] = useState<PlayerState | null>(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [sentFor, setSentFor] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const s = await getMyQuizState({ playerId: saved.playerId, key: saved.key });
      if (!s) return onGone("You are no longer in that game. Join again with the PIN.");
      setState(s);
      setReceivedAt(Date.now());
    } catch {
      /* network hiccup: next poll retries */
    }
  }, [saved, onGone]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load; later loads come from the interval
    void refresh();
  }, [refresh]);
  useVisibleInterval(refresh, state?.phase === "FINISHED" ? 60_000 : POLL_MS);

  useEffect(() => {
    if (state?.phase !== "QUESTION") return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [state?.phase]);

  if (!state) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="size-8 animate-spin text-[#294898]" />
      </div>
    );
  }

  const q = state.question;
  const remaining = q ? Math.max(0, q.remainingMs - (now - receivedAt)) : 0;

  async function send(response: QuizResponse) {
    if (!q) return;
    setSentFor(q.index);
    setError(null);
    const res = await submitQuizAnswer({ playerId: saved.playerId, key: saved.key, index: q.index, response });
    if (!res.ok && res.reason !== "ALREADY_ANSWERED") {
      setSentFor(null);
      setError(res.reason === "TOO_LATE" || res.reason === "CLOSED" ? "Time's up for this question." : "Could not send your answer. Try again.");
    }
    void refresh();
  }

  return (
    <div className="flex w-full max-w-xl flex-1 flex-col gap-4">
      <div className="flex items-center gap-3 rounded-2xl bg-white px-3 py-2 ring-1 ring-[#dfe5f3]">
        <span className="flex size-10 items-center justify-center rounded-full bg-[#e9eef9] text-2xl">{state.me.emoji}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-[#1d3578]">{state.me.name}</div>
          <div className="truncate text-xs text-slate-500">{state.quizTitle}</div>
        </div>
        {q && (
          <span className="rounded-full bg-[#f5f7fc] px-2.5 py-1 text-xs font-semibold text-slate-600">
            {q.index + 1} / {state.totalQuestions}
          </span>
        )}
      </div>

      {state.phase === "LOBBY" && (
        <Card className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
          <div className="quiz-trampoline flex size-32 items-center justify-center rounded-full bg-[#e9eef9] shadow-[inset_0_-8px_0_rgba(41,72,152,0.12)]">
            <span className="quiz-wiggle inline-block text-7xl">{state.me.emoji}</span>
          </div>
          <div className="flex flex-col items-center gap-1">
            <h2 className="font-[family-name:var(--font-display)] text-2xl leading-tight font-bold text-[#1d3578] sm:text-3xl">
              {state.me.name}
            </h2>
            <span className="rounded-full bg-[#e8f7ee] px-3 py-1 text-sm font-semibold text-[#1f8f52]">You&apos;re in!</span>
          </div>
          <p className="max-w-xs text-slate-500">Look at the big screen — your name is there. The quiz starts soon.</p>
          <p className="flex items-center gap-2 text-sm text-slate-400">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#2fa866] opacity-70" />
              <span className="relative inline-flex size-2 rounded-full bg-[#2fa866]" />
            </span>
            {state.players} student{state.players === 1 ? "" : "s"} joined
          </p>
        </Card>
      )}

      {state.phase === "QUESTION" && q && (
        q.answered || sentFor === q.index ? (
          <Card className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <div className="quiz-pop flex size-20 items-center justify-center rounded-full bg-[#e8f7ee] text-[#1f8f52]">
              <Check className="size-10" />
            </div>
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#1d3578]">Answer sent!</h2>
            <p className="text-slate-500">Waiting for the others… {q.answeredCount} of {state.players} answered</p>
          </Card>
        ) : remaining <= 0 ? (
          <Card className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <div className="text-6xl">⏰</div>
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#1d3578]">Time&apos;s up!</h2>
          </Card>
        ) : (
          <QuestionInput key={q.index} q={q} remaining={remaining} onSend={send} error={error} />
        )
      )}

      {state.phase === "REVEAL" && state.reveal && <Reveal r={state.reveal} />}

      {state.phase === "FINISHED" && state.final && <Final f={state.final} me={state.me} onDone={() => onGone()} />}
    </div>
  );
}

function QuestionInput({
  q,
  remaining,
  onSend,
  error,
}: {
  q: NonNullable<PlayerState["question"]>;
  remaining: number;
  onSend: (r: QuizResponse) => void;
  error: string | null;
}) {
  const d = q.data;
  const [text, setText] = useState("");
  const [matches, setMatches] = useState<number[]>(() => (d.type === "MATCHING" ? d.left.map(() => -1) : []));

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 rounded-2xl bg-white p-4 ring-1 ring-[#dfe5f3]">
          {d.type === "FILL_BLANK" ? (
            <p className="text-lg font-semibold text-[#1d3578]">
              {d.before}
              <span className="mx-1 inline-block min-w-16 border-b-2 border-[#2fa866]">&nbsp;</span>
              {d.after}
            </p>
          ) : (
            <p className="text-lg leading-snug font-semibold text-[#1d3578]">{d.prompt}</p>
          )}
        </div>
        <TimerRing remainingMs={remaining} totalMs={q.timeLimitSec * 1000} size={64} />
      </div>

      {(d.type === "MULTIPLE_CHOICE" || d.type === "TRUE_FALSE") && (
        <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
          {(d.type === "MULTIPLE_CHOICE" ? d.choices : ["True", "False"]).map((label, i) => {
            const tone = toneFor(d.type, i);
            return (
              <button
                key={i}
                type="button"
                aria-label={`${tone.name}: ${label}`}
                onClick={() => onSend(d.type === "MULTIPLE_CHOICE" ? { choice: i } : { value: i === 0 })}
                className={cn(
                  "flex min-h-20 items-center gap-3 rounded-2xl px-4 py-3 text-left text-lg font-bold shadow-[0_4px_0_rgba(0,0,0,0.25)] transition-transform active:translate-y-1 active:shadow-none",
                  tone.bg,
                  tone.text
                )}
              >
                <ChoiceShape shape={tone.shape} className="size-9 shrink-0 drop-shadow" />
                <span className="break-words">{label}</span>
              </button>
            );
          })}
        </div>
      )}

      {(d.type === "SHORT_ANSWER" || d.type === "FILL_BLANK") && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) onSend({ text });
          }}
          className="flex flex-col gap-3"
        >
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={300}
            autoComplete="off"
            placeholder="Type your answer"
            className="h-14 w-full rounded-2xl border-2 border-[#dfe5f3] bg-white px-4 text-lg font-semibold text-[#1d3578] outline-none focus:border-[#294898]"
          />
          <BigButton disabled={!text.trim()}>
            <Send className="size-5" /> Send answer
          </BigButton>
        </form>
      )}

      {d.type === "MATCHING" && (
        <div className="flex flex-col gap-3">
          {d.left.map((l, i) => (
            <div key={i} className="rounded-2xl bg-white p-3 ring-1 ring-[#dfe5f3]">
              <div className="mb-2 text-sm font-semibold text-[#1d3578]">
                {i + 1}. {l}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {d.right.map((r, j) => {
                  const picked = matches[i] === j;
                  const usedElsewhere = !picked && matches.includes(j);
                  return (
                    <button
                      key={j}
                      type="button"
                      onClick={() => setMatches((m) => m.map((v, k) => (k === i ? (picked ? -1 : j) : v === j ? -1 : v)))}
                      className={cn(
                        "rounded-xl border px-3 py-1.5 text-sm font-medium transition-colors",
                        picked ? "border-[#294898] bg-[#294898] text-white" : "border-[#dfe5f3] bg-[#f8faff] text-slate-700",
                        usedElsewhere && "opacity-40"
                      )}
                    >
                      {r}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <BigButton type="button" disabled={matches.every((m) => m < 0)} onClick={() => onSend({ matches })}>
            <Send className="size-5" /> Send answer
          </BigButton>
        </div>
      )}

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}

function Reveal({ r }: { r: NonNullable<PlayerState["reveal"]> }) {
  const right = r.fraction >= 1;
  const partial = r.fraction > 0 && !right;
  const look = !r.answered
    ? { bg: "bg-slate-100", ring: "ring-slate-200", title: "No answer", emoji: "😶", text: "text-slate-700" }
    : right
      ? { bg: "bg-[#e8f7ee]", ring: "ring-[#bfe8cf]", title: "Correct!", emoji: "🎉", text: "text-[#14532d]" }
      : partial
        ? { bg: "bg-amber-50", ring: "ring-amber-200", title: `${Math.round(r.fraction * 100)}% right`, emoji: "👍", text: "text-amber-900" }
        : { bg: "bg-red-50", ring: "ring-red-200", title: "Not this time", emoji: "😬", text: "text-red-800" };
  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className={cn("quiz-pop flex flex-col items-center gap-2 rounded-3xl p-8 text-center ring-1", look.bg, look.ring, look.text)}>
        <div className="text-6xl">{look.emoji}</div>
        <div className="font-[family-name:var(--font-display)] text-3xl font-bold">{look.title}</div>
        {r.points > 0 && <div className="text-lg font-semibold">+{r.points.toLocaleString()} points</div>}
      </div>
      {!right && r.correctAnswer && (
        <div className="rounded-2xl bg-white px-4 py-3 ring-1 ring-[#dfe5f3]">
          <div className="text-xs font-semibold text-slate-500">Correct answer</div>
          <div className="font-semibold text-[#1d3578]">{r.correctAnswer}</div>
        </div>
      )}
      <div className="flex items-center justify-between rounded-2xl bg-[#1d3578] px-5 py-4 text-white">
        <span className="text-sm text-[#9fb2e3]">Your place</span>
        <span className="font-[family-name:var(--font-display)] text-2xl font-bold">#{r.rank}</span>
        <span className="text-sm font-semibold tabular-nums">{r.score.toLocaleString()} pts</span>
      </div>
    </div>
  );
}

function Final({
  f,
  me,
  onDone,
}: {
  f: NonNullable<PlayerState["final"]>;
  me: PlayerState["me"];
  onDone: () => void;
}) {
  const top3 = f.rank <= 3;
  return (
    <div className="relative flex flex-1 flex-col gap-5">
      {top3 && <EmojiShower emojis={[me.emoji]} />}
      <div className="relative flex flex-col items-center gap-1 text-center">
        <div className="quiz-pop text-7xl">{top3 ? ["🥇", "🥈", "🥉"][f.rank - 1] : me.emoji}</div>
        <div className="font-[family-name:var(--font-display)] text-3xl font-bold text-[#1d3578]">
          {f.rank === 1 ? "You won!" : `You came #${f.rank}`}
        </div>
        <div className="text-slate-500">{f.score.toLocaleString()} points</div>
      </div>
      <div className="relative rounded-2xl bg-white px-5 py-4 text-center ring-1 ring-[#dfe5f3]">
        <div className="text-xs font-semibold text-slate-500">Your marks</div>
        <div className="font-[family-name:var(--font-display)] text-3xl font-bold text-[#294898]">
          {f.marks} <span className="text-lg text-slate-400">/ {f.totalMarks}</span>
        </div>
      </div>
      {f.podium.length > 0 && (
        <div className="relative rounded-3xl bg-white px-3 pt-5 ring-1 ring-[#dfe5f3]">
          <Podium entries={f.podium} compact />
        </div>
      )}
      <button type="button" onClick={onDone} className="relative text-sm text-slate-500">
        Done — leave the game
      </button>
    </div>
  );
}
