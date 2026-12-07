"use client";

import { useRef, useState } from "react";
import {
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Clock,
  Flag,
  Flame,
  IdCard,
  Loader2,
  Lock,
  Rocket,
  School,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Target,
  Trophy,
  UserRound,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { PublicAssessmentLine, PublicStudentResults, ResultLinkInfo } from "@/lib/result-links";
import { lookupMyResults } from "./actions";

const PHASE_LABEL = { MIDTERM: "Midterm", FINAL: "Final" } as const;

export function ResultLookupClient({ token, info }: { token: string; info: ResultLinkInfo }) {
  const [studentNo, setStudentNo] = useState("");
  const [digits, setDigits] = useState(["", "", "", ""]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PublicStudentResults | null>(null);
  const digitRefs = useRef<Array<HTMLInputElement | null>>([]);

  const last4 = digits.join("");
  const needPhone = info.requirePhone;
  const canSubmit = studentNo.trim().length > 0 && (!needPhone || /^\d{4}$/.test(last4)) && !loading;

  function setDigit(i: number, raw: string) {
    const clean = raw.replace(/\D/g, "");
    if (clean.length > 1) {
      const next = [...digits];
      for (let k = 0; k < 4 - i && k < clean.length; k++) next[i + k] = clean[k];
      setDigits(next);
      digitRefs.current[Math.min(3, i + clean.length)]?.focus();
      return;
    }
    const next = [...digits];
    next[i] = clean;
    setDigits(next);
    if (clean && i < 3) digitRefs.current[i + 1]?.focus();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setLoading(true);
    setError(null);
    try {
      const res = await lookupMyResults({ token, studentNo, last4: needPhone ? last4 : "" });
      if (res.ok) {
        setData(res.data);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else if (res.reason === "LOCKED") {
        setError(`Too many tries. Please wait ${res.retryInMinutes ?? 15} minutes and try again.`);
      } else if (res.reason === "LINK_DISABLED") {
        setError("This link has been turned off by your lecturer.");
      } else {
        setError(
          needPhone
            ? "We couldn't find your marks with that ID and phone digits. The digits are the last 4 of the phone number the university has for you."
            : "No marks found for that student ID in this course. Check the ID and try again."
        );
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setData(null);
    setStudentNo("");
    setDigits(["", "", "", ""]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="min-h-dvh bg-[#F3F6FB] pb-24">
      {/* App-style hero */}
      <header className="relative overflow-hidden bg-gradient-to-br from-[#16326a] via-[#204788] to-[#2c63b8] px-4 pt-6 pb-24 text-white">
        <div className="pointer-events-none absolute -top-20 -right-16 size-64 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-10 size-64 rounded-full bg-[#73E89C]/25 blur-3xl" />
        <div className="relative mx-auto flex max-w-xl flex-col gap-5">
          <div className="flex items-center justify-between">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/siu_wordmark_white.png" alt="SIU" className="h-9 w-auto object-contain" />
            <span className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur">
              <ShieldCheck className="size-3.5" /> Results
            </span>
          </div>
          <div className="flex items-start gap-3">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 backdrop-blur">
              <BookOpen className="size-6" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl leading-tight font-semibold">{info.courseName}</h1>
              <p className="mt-1 text-sm text-white/75">
                <span className="font-mono">{info.courseCode}</span> · {info.semesterLabel}
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-white/85">
                <UserRound className="size-4" /> {info.lecturerName}
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="relative mx-auto -mt-16 flex max-w-xl flex-col gap-4 px-4">
        {info.disabled ? (
          <Card className="items-center py-10 text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
              <Lock className="size-7" />
            </div>
            <p className="font-semibold text-slate-900">This link is turned off</p>
            <p className="max-w-xs text-sm text-slate-500">Your lecturer has disabled this results link. Ask them for the new one.</p>
          </Card>
        ) : data ? (
          <ResultsView data={data} onBack={reset} />
        ) : (
          <Card>
            <form onSubmit={submit} className="flex flex-col gap-5">
              <div className="flex items-start gap-3">
                <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
                  <Sparkles className="size-5" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Check your marks</h2>
                  <p className="text-sm text-slate-500">
                    {needPhone
                      ? "Enter your student ID and the last 4 digits of your phone."
                      : "Enter your student ID to see every assessment and your marks."}
                  </p>
                </div>
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-slate-700">Student ID</span>
                <div className="group flex h-14 items-center gap-3 rounded-2xl border-2 border-slate-200 bg-slate-50/60 px-4 transition-all focus-within:border-[#204788] focus-within:bg-white focus-within:shadow-[0_0_0_5px_rgba(32,71,136,0.10)]">
                  <IdCard className="size-5 text-slate-400 transition-colors group-focus-within:text-[#204788]" />
                  <input
                    value={studentNo}
                    onChange={(e) => setStudentNo(e.target.value)}
                    placeholder="e.g. 138071"
                    autoComplete="off"
                    autoCapitalize="characters"
                    autoFocus
                    className="h-full flex-1 bg-transparent text-lg font-medium tracking-wide outline-none placeholder:font-normal placeholder:text-slate-400"
                  />
                </div>
              </label>

              {needPhone && (
                <div className="flex flex-col gap-1.5">
                  <span className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                    <Smartphone className="size-4 text-slate-400" /> Last 4 digits of your phone
                  </span>
                  <div className="grid grid-cols-4 gap-2">
                    {digits.map((d, i) => (
                      <input
                        key={i}
                        ref={(el) => {
                          digitRefs.current[i] = el;
                        }}
                        value={d}
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={4}
                        aria-label={`Digit ${i + 1}`}
                        onChange={(e) => setDigit(i, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Backspace" && !digits[i] && i > 0) digitRefs.current[i - 1]?.focus();
                        }}
                        className="h-14 rounded-2xl border-2 border-slate-200 bg-slate-50/60 text-center text-2xl font-semibold tabular-nums transition-all outline-none focus:border-[#204788] focus:bg-white focus:shadow-[0_0_0_5px_rgba(32,71,136,0.10)]"
                      />
                    ))}
                  </div>
                </div>
              )}

              {error && (
                <div className="flex gap-2 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  <XCircle className="mt-0.5 size-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={!canSubmit}
                className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#204788] to-[#2c63b8] text-base font-semibold text-white shadow-[0_10px_24px_-10px_rgba(32,71,136,0.8)] transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none"
              >
                {loading ? <Loader2 className="size-5 animate-spin" /> : <Rocket className="size-5" />}
                {loading ? "Checking…" : "Show my marks"}
              </button>
              <p className="flex items-center justify-center gap-1.5 text-xs text-slate-400">
                <Lock className="size-3" /> Only published marks are shown
              </p>
            </form>
          </Card>
        )}

        <p className="pt-2 text-center text-xs text-slate-400">Somali International University · Knowledge, Skills & Morality</p>
      </main>
    </div>
  );
}

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-3xl border border-slate-200/70 bg-white p-5 shadow-[0_10px_30px_-18px_rgba(15,23,42,0.35)]",
        className
      )}
    >
      {children}
    </div>
  );
}

// Encouragement shown to the student, picked from their published percentage.
function motivation(pct: number | null, publishedCount: number) {
  if (publishedCount === 0 || pct === null)
    return {
      icon: Clock,
      title: "Your marks are on the way",
      so: "Natiijadaadu dhowaan ayay soo bixi doontaa — diyaar ahow!",
      tone: "from-sky-500 to-indigo-500",
    };
  if (pct >= 85)
    return { icon: Trophy, title: "Outstanding work!", so: "Hambalyo! Heer sare ayaad joogtaa — sii wad.", tone: "from-amber-400 to-orange-500" };
  if (pct >= 70)
    return { icon: Award, title: "Great job — keep it up!", so: "Aad baad u fiicantahay! Dadaalka sii wad.", tone: "from-emerald-500 to-teal-500" };
  if (pct >= 50)
    return { icon: Flame, title: "Good progress — push a little more!", so: "Waad horumaraysaa — wax yar oo dadaal ah ayaa kaa dhiman.", tone: "from-sky-500 to-blue-600" };
  return { icon: Target, title: "Every mark counts — you can do it!", so: "Ha quusan! Dadaal iyo diiradda saar — waad awoodaa.", tone: "from-violet-500 to-fuchsia-500" };
}

function ResultsView({ data, onBack }: { data: PublicStudentResults; onBack: () => void }) {
  const published = data.assessments.filter((a) => a.published);
  const pct = data.possible > 0 ? Math.round((data.earned / data.possible) * 100) : null;
  const m = motivation(pct, published.length);
  const MIcon = m.icon;
  const firstName = data.studentName.split(" ")[0];
  const best = published
    .filter((a) => a.mark !== null && a.maximumMarks > 0)
    .reduce<PublicAssessmentLine | null>(
      (b, a) => (!b || (a.mark as number) / a.maximumMarks > (b.mark as number) / b.maximumMarks ? a : b),
      null
    );
  const phases = (["MIDTERM", "FINAL"] as const)
    .map((p) => ({ phase: p, rows: data.assessments.filter((a) => a.phase === p) }))
    .filter((g) => g.rows.length > 0);

  return (
    <div className="flex flex-col gap-4">
      {/* Greeting + encouragement */}
      <div className={cn("relative overflow-hidden rounded-3xl bg-gradient-to-br p-5 text-white shadow-lg", m.tone)}>
        <div className="pointer-events-none absolute -top-10 -right-8 size-40 rounded-full bg-white/15 blur-xl" />
        <div className="relative flex items-start gap-4">
          <div className="sams-pop flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white/20 backdrop-blur">
            <MIcon className="size-7" />
          </div>
          <div className="min-w-0">
            <p className="text-sm text-white/85">Hi {firstName} 👋</p>
            <p className="text-lg leading-snug font-semibold">{m.title}</p>
            <p className="mt-1 text-sm text-white/90">{m.so}</p>
          </div>
        </div>
      </div>

      {/* Student card */}
      <Card>
        <div className="flex items-center gap-3">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-[#204788] text-base font-semibold text-white">
            {data.studentName
              .split(" ")
              .filter(Boolean)
              .slice(0, 2)
              .map((w) => w[0])
              .join("")
              .toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="truncate font-semibold text-slate-900">{data.studentName}</div>
            <div className="flex flex-wrap items-center gap-x-2 text-sm text-slate-500">
              <span className="font-mono">{data.studentNo}</span>
              <span className="flex items-center gap-1">
                <School className="size-3.5" /> {data.classLabel}
              </span>
            </div>
          </div>
        </div>
        <div className="mt-1 flex items-center gap-4 rounded-2xl bg-slate-50 p-4">
          <Ring pct={pct ?? 0} />
          <div className="min-w-0">
            <div className="text-3xl font-bold text-slate-900 tabular-nums">
              {data.earned}
              <span className="text-lg font-medium text-slate-400"> / {data.possible}</span>
            </div>
            <div className="text-sm text-slate-500">Total of published marks</div>
          </div>
        </div>
      </Card>

      {/* Quick stats */}
      <div className="grid grid-cols-3 gap-3">
        <StatTile icon={ClipboardList} value={`${data.assessments.length}`} label="Assessments" tone="bg-blue-50 text-blue-600" />
        <StatTile icon={CheckCircle2} value={`${published.length}`} label="Published" tone="bg-emerald-50 text-emerald-600" />
        <StatTile
          icon={Star}
          value={best && best.mark !== null ? `${Math.round((best.mark / best.maximumMarks) * 100)}%` : "—"}
          label="Best score"
          tone="bg-amber-50 text-amber-600"
        />
      </div>

      {/* Assessments, each its own card */}
      {phases.length === 0 ? (
        <Card className="items-center py-8 text-center text-sm text-slate-500">
          <Clock className="size-7 text-slate-400" />
          No assessments yet for this course.
        </Card>
      ) : (
        phases.map(({ phase, rows }) => (
          <section key={phase} className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 px-1 text-xs font-semibold tracking-wider text-slate-500 uppercase">
              {phase === "MIDTERM" ? <Flag className="size-3.5" /> : <Trophy className="size-3.5" />}
              {PHASE_LABEL[phase]}
            </h3>
            {rows.map((a, i) => (
              <AssessmentCard key={`${phase}-${i}`} a={a} />
            ))}
          </section>
        ))
      )}

      {/* Sticky action bar (mobile app feel) */}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/90 p-3 backdrop-blur">
        <button
          type="button"
          onClick={onBack}
          className="mx-auto flex h-12 w-full max-w-xl items-center justify-center gap-2 rounded-2xl bg-slate-900 text-sm font-semibold text-white active:scale-[0.98]"
        >
          <ArrowLeft className="size-4" /> Check another student
        </button>
      </div>
    </div>
  );
}

function StatTile({
  icon: Icon,
  value,
  label,
  tone,
}: {
  icon: React.ElementType;
  value: string;
  label: string;
  tone: string;
}) {
  return (
    <div className="flex flex-col items-center gap-1.5 rounded-3xl border border-slate-200/70 bg-white p-3 text-center shadow-[0_8px_24px_-18px_rgba(15,23,42,0.4)]">
      <div className={cn("flex size-10 items-center justify-center rounded-2xl", tone)}>
        <Icon className="size-5" />
      </div>
      <div className="text-lg leading-none font-bold text-slate-900 tabular-nums">{value}</div>
      <div className="text-[11px] text-slate-500">{label}</div>
    </div>
  );
}

function AssessmentCard({ a }: { a: PublicAssessmentLine }) {
  const ratio = a.published && a.mark !== null && a.maximumMarks > 0 ? a.mark / a.maximumMarks : null;
  const pct = ratio === null ? null : Math.round(ratio * 100);
  const color =
    !a.published ? "#f59e0b" : a.attendance !== "PRESENT" ? "#94a3b8" : ratio === null ? "#94a3b8" : ratio >= 0.7 ? "#10b981" : ratio >= 0.5 ? "#3b82f6" : "#f97316";

  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-3xl border bg-white p-4 shadow-[0_8px_24px_-18px_rgba(15,23,42,0.4)]",
        a.published ? "border-slate-200/70" : "border-dashed border-amber-200 bg-amber-50/30"
      )}
    >
      <div className="absolute inset-y-0 left-0 w-1.5" style={{ background: color }} />
      <div className="flex items-start gap-3 pl-1">
        <div
          className="flex size-11 shrink-0 items-center justify-center rounded-2xl"
          style={{ background: `${color}1f`, color }}
        >
          {a.published ? <CheckCircle2 className="size-5" /> : <Clock className="size-5" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-slate-900">{a.title}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{a.type}</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
              Out of <b className="text-slate-800">{a.maximumMarks}</b>
            </span>
            {a.isCorrected && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-700">Corrected</span>}
          </div>
        </div>
        <div className="shrink-0 text-right">
          {!a.published ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-700">
              <Clock className="size-3" /> Pending
            </span>
          ) : a.attendance === "ABSENT" ? (
            <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700">Absent</span>
          ) : a.attendance === "EXEMPT" ? (
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">Exempt</span>
          ) : (
            <div>
              <span className="text-2xl font-bold text-slate-900 tabular-nums">{a.mark ?? "—"}</span>
              <span className="text-sm text-slate-400"> / {a.maximumMarks}</span>
            </div>
          )}
        </div>
      </div>
      {pct !== null && a.attendance === "PRESENT" && (
        <div className="mt-3 flex items-center gap-3 pl-1">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
            <div
              className="sams-bar-grow h-full rounded-full"
              style={{ width: `${Math.min(100, pct)}%`, background: color }}
            />
          </div>
          <span className="w-10 text-right text-sm font-semibold tabular-nums" style={{ color }}>
            {pct}%
          </span>
        </div>
      )}
      {!a.published && (
        <p className="mt-2 pl-1 text-xs text-amber-700">Your lecturer hasn&apos;t published this mark yet.</p>
      )}
    </div>
  );
}

function Ring({ pct }: { pct: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative size-[72px] shrink-0">
      <svg viewBox="0 0 64 64" className="size-[72px] -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" stroke="#e2e8f0" strokeWidth="7" />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke="url(#samsRing)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (c * pct) / 100}
          className="transition-[stroke-dashoffset] duration-1000"
        />
        <defs>
          <linearGradient id="samsRing" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#10b981" />
            <stop offset="100%" stopColor="#2c63b8" />
          </linearGradient>
        </defs>
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-sm font-bold text-slate-800">{pct}%</span>
    </div>
  );
}
