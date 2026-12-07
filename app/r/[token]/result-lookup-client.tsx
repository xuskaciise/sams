"use client";

import { useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  IdCard,
  Loader2,
  Lock,
  School,
  ShieldCheck,
  Smartphone,
  UserRound,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { PublicStudentResults, ResultLinkInfo } from "@/lib/result-links";
import { lookupMyResults } from "./actions";

const PHASE_LABEL = { MIDTERM: "Midterm", FINAL: "Final" } as const;

export function ResultLookupClient({
  token,
  info,
}: {
  token: string;
  info: ResultLinkInfo;
}) {
  const [studentNo, setStudentNo] = useState("");
  const [digits, setDigits] = useState(["", "", "", ""]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PublicStudentResults | null>(null);
  const digitRefs = useRef<Array<HTMLInputElement | null>>([]);

  const last4 = digits.join("");
  const needPhone = info.requirePhone;
  const canSubmit =
    studentNo.trim().length > 0 &&
    (!needPhone || /^\d{4}$/.test(last4)) &&
    !loading;

  function setDigit(i: number, raw: string) {
    const clean = raw.replace(/\D/g, "");
    if (clean.length > 1) {
      // pasted several digits
      const next = [...digits];
      for (let k = 0; k < 4 - i && k < clean.length; k++)
        next[i + k] = clean[k];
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
      const res = await lookupMyResults({
        token,
        studentNo,
        last4: needPhone ? last4 : "",
      });
      if (res.ok) {
        setData(res.data);
      } else if (res.reason === "LOCKED") {
        setError(
          `Too many wrong tries. Please wait ${res.retryInMinutes ?? 15} minutes and try again.`,
        );
      } else if (res.reason === "LINK_DISABLED") {
        setError("This link has been turned off by your lecturer.");
      } else {
        setError(
          needPhone
            ? "We couldn't find your marks with that ID and phone digits. Check both — the digits are the last 4 of the phone number the university has for you. If you have no phone on file, ask your lecturer."
            : "No marks found for that student ID in this course. Check the ID and try again.",
        );
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-dvh bg-gradient-to-b from-[#EAF0F8] via-[#F6F8FC] to-white">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-8 sm:py-12">
        <header className="flex flex-col items-center gap-4 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/siu_wordmark.png"
            alt="SIU"
            className="h-14 w-auto object-contain sm:h-16"
          />
          <div className="w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="h-1 bg-gradient-to-r from-[#204788] via-[#73E89C] to-[#204788]" />
            <div className="flex items-start gap-4 p-5 text-left">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-[#204788]/10 text-[#204788]">
                <BookOpen className="size-6" />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg leading-snug font-semibold text-slate-900">
                  {info.courseName}
                </h1>
                <p className="text-sm text-slate-500">
                  <span className="font-mono">{info.courseCode}</span> ·{" "}
                  {info.semesterLabel}
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600">
                  <UserRound className="size-4 text-slate-400" />{" "}
                  {info.lecturerName}
                </p>
              </div>
            </div>
          </div>
        </header>

        {info.disabled ? (
          <Card>
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <div className="flex size-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
                <Lock className="size-7" />
              </div>
              <p className="font-semibold text-slate-900">
                This link is turned off
              </p>
              <p className="max-w-sm text-sm text-slate-500">
                Your lecturer has disabled this results link. Ask them for the
                new one.
              </p>
            </div>
          </Card>
        ) : data ? (
          <ResultsView
            data={data}
            onBack={() => {
              setData(null);
              setDigits(["", "", "", ""]);
            }}
          />
        ) : (
          <Card>
            <form onSubmit={submit} className="flex flex-col gap-5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Check your marks
                </h2>
                <p className="text-sm text-slate-500">
                  {needPhone
                    ? "Enter your student ID and the last 4 digits of your phone number."
                    : "Enter your student ID to see your marks."}
                </p>
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-slate-700">
                  Student ID
                </span>
                <div className="group flex h-12 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 shadow-xs transition-all focus-within:border-[#204788] focus-within:shadow-[0_0_0_4px_rgba(32,71,136,0.12)]">
                  <IdCard className="size-5 text-slate-400 group-focus-within:text-[#204788]" />
                  <input
                    value={studentNo}
                    onChange={(e) => setStudentNo(e.target.value)}
                    placeholder="e.g. CMS24001"
                    autoComplete="off"
                    autoCapitalize="characters"
                    inputMode={needPhone ? undefined : "text"}
                    autoFocus
                    className="h-full flex-1 bg-transparent text-base outline-none placeholder:text-slate-400"
                  />
                </div>
              </label>

              {needPhone && (
                <div className="flex flex-col gap-1.5">
                  <span className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                    <Smartphone className="size-4 text-slate-400" /> Last 4
                    digits of your phone
                  </span>
                  <div className="flex gap-2">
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
                          if (e.key === "Backspace" && !digits[i] && i > 0)
                            digitRefs.current[i - 1]?.focus();
                        }}
                        className="size-14 rounded-xl border border-slate-200 bg-white text-center text-xl font-semibold tabular-nums shadow-xs transition-all outline-none focus:border-[#204788] focus:shadow-[0_0_0_4px_rgba(32,71,136,0.12)]"
                      />
                    ))}
                  </div>
                </div>
              )}

              {error && (
                <div className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  <XCircle className="mt-0.5 size-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={!canSubmit}
                className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#204788] font-semibold text-white shadow-md transition-all hover:bg-[#1a3a70] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? (
                  <Loader2 className="size-5 animate-spin" />
                ) : (
                  <ShieldCheck className="size-5" />
                )}
                {loading ? "Checking…" : "Show my marks"}
              </button>
              <p className="flex items-center justify-center gap-1.5 text-xs text-slate-400">
                <Lock className="size-3" /> Only published marks are shown.
              </p>
            </form>
          </Card>
        )}

        <p className="text-center text-xs text-slate-400">
          Somali International University · Knowledge, Skills & Morality
        </p>
      </div>
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      {children}
    </div>
  );
}

function ResultsView({
  data,
  onBack,
}: {
  data: PublicStudentResults;
  onBack: () => void;
}) {
  const pct =
    data.possible > 0 ? Math.round((data.earned / data.possible) * 100) : null;
  const phases = (["MIDTERM", "FINAL"] as const)
    .map((p) => ({
      phase: p,
      rows: data.assessments.filter((a) => a.phase === p),
    }))
    .filter((g) => g.rows.length > 0);

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#204788] text-base font-semibold text-white">
              {data.studentName
                .split(" ")
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0])
                .join("")
                .toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="truncate font-semibold text-slate-900">
                {data.studentName}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 text-sm text-slate-500">
                <span className="font-mono">{data.studentNo}</span>
                <span className="flex items-center gap-1">
                  <School className="size-3.5" /> {data.classLabel}
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-3">
            <Ring pct={pct ?? 0} />
            <div>
              <div className="text-xl font-semibold text-slate-900 tabular-nums">
                {data.earned}
                <span className="text-sm font-normal text-slate-400">
                  {" "}
                  / {data.possible}
                </span>
              </div>
              <div className="text-xs text-slate-500">
                Total of published marks
              </div>
            </div>
          </div>
        </div>
      </Card>

      {phases.length === 0 ? (
        <Card>
          <div className="flex flex-col items-center gap-2 py-4 text-center text-sm text-slate-500">
            <Clock className="size-6 text-slate-400" />
            No assessments yet for this course.
          </div>
        </Card>
      ) : (
        phases.map(({ phase, rows }) => (
          <Card key={phase}>
            <h3 className="mb-3 text-xs font-semibold tracking-wider text-slate-400 uppercase">
              {PHASE_LABEL[phase]}
            </h3>
            <ul className="flex flex-col divide-y divide-slate-100">
              {rows.map((a, i) => (
                <li key={i} className="flex flex-col gap-2 py-3.5">
                  <div className="flex items-center gap-3">
                    <div
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-lg",
                        a.published
                          ? "bg-emerald-50 text-emerald-600"
                          : "bg-amber-50 text-amber-600",
                      )}
                    >
                      {a.published ? (
                        <CheckCircle2 className="size-5" />
                      ) : (
                        <Clock className="size-5" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-slate-900">
                        {a.title}
                      </div>
                      <div className="text-xs text-slate-500">
                        {a.type} · out of{" "}
                        <span className="font-medium text-slate-700">
                          {a.maximumMarks}
                        </span>
                        {a.isCorrected && (
                          <span className="ml-1.5 rounded bg-sky-50 px-1 text-sky-700">
                            Corrected
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      {!a.published ? (
                        <span className="text-xs font-medium text-amber-600">
                          Not published yet
                        </span>
                      ) : a.attendance === "ABSENT" ? (
                        <span className="text-sm font-medium text-red-600">
                          Absent
                        </span>
                      ) : a.attendance === "EXEMPT" ? (
                        <span className="text-sm font-medium text-slate-500">
                          Exempt
                        </span>
                      ) : (
                        <span className="text-lg font-semibold text-slate-900 tabular-nums">
                          {a.mark ?? "—"}
                          <span className="text-sm font-normal text-slate-400">
                            {" "}
                            / {a.maximumMarks}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                  {a.published &&
                    a.attendance === "PRESENT" &&
                    a.mark !== null && (
                      <div className="ml-12 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={cn(
                              "h-full rounded-full",
                              a.mark / a.maximumMarks >= 0.5
                                ? "bg-emerald-500"
                                : "bg-amber-500",
                            )}
                            style={{
                              width: `${Math.min(100, (a.mark / a.maximumMarks) * 100)}%`,
                            }}
                          />
                        </div>
                        <span className="w-9 text-right text-xs font-medium text-slate-500 tabular-nums">
                          {Math.round((a.mark / a.maximumMarks) * 100)}%
                        </span>
                      </div>
                    )}
                </li>
              ))}
            </ul>
          </Card>
        ))
      )}

      <button
        type="button"
        onClick={onBack}
        className="mx-auto flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-[#204788] hover:bg-[#204788]/5"
      >
        <ArrowLeft className="size-4" /> Check another student
      </button>
    </div>
  );
}

function Ring({ pct }: { pct: number }) {
  const r = 18;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative size-12">
      <svg viewBox="0 0 44 44" className="size-12 -rotate-90">
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth="5"
        />
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke="#16a34a"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (c * pct) / 100}
          className="transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold text-slate-700">
        {pct}%
      </span>
    </div>
  );
}
