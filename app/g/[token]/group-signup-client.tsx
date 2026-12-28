"use client";

import { useState } from "react";
import Image from "next/image";
import { ArrowLeft, CheckCircle2, Crown, IdCard, Loader2, Lock, RefreshCw, UsersRound } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SignupView } from "@/lib/group-signup";
import { joinGroup, openGroupSignup } from "./actions";

const REASON: Record<string, string> = {
  NO_MATCH: "We couldn't find this student ID in this class. Check it and try again.",
  CLOSED: "This link is closed. Ask your lecturer.",
  FULL: "That group just filled up. Pick another one.",
  ALREADY_IN_GROUP: "You're already in a group. Ask your lecturer if you need to move.",
  GROUP_GONE: "That group no longer exists. Pick another one.",
  INVALID: "Enter your student ID.",
};

export function GroupSignupClient({
  token,
  open,
  courseName,
  classLabel,
}: {
  token: string;
  open: boolean;
  courseName: string;
  classLabel: string;
}) {
  const [studentNo, setStudentNo] = useState("");
  const [view, setView] = useState<SignupView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [joining, setJoining] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  function explain(out: { reason: string; retryInMinutes?: number }) {
    if (out.reason === "LOCKED") return `Too many tries. Try again in ${out.retryInMinutes ?? 15} minutes.`;
    return REASON[out.reason] ?? "Something went wrong. Try again.";
  }

  async function lookup(e?: React.FormEvent) {
    e?.preventDefault();
    if (!studentNo.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const out = await openGroupSignup({ token, studentNo });
      if (out.ok) setView(out);
      else setError(explain(out));
    } catch {
      setError("Couldn't connect. Check your internet and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function join(groupId: string) {
    setJoining(groupId);
    setError(null);
    try {
      const out = await joinGroup({ token, studentNo, groupId });
      if (out.ok) {
        setView(out);
        setConfirmId(null);
      } else {
        setError(explain(out));
        setConfirmId(null);
        if (out.reason === "FULL" || out.reason === "GROUP_GONE" || out.reason === "ALREADY_IN_GROUP") await lookup();
      }
    } catch {
      setError("Couldn't connect. Check your internet and try again.");
    } finally {
      setJoining(null);
    }
  }

  const mine = view?.groups.find((g) => g.id === view.myGroupId) ?? null;

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-6 sm:py-10">
      <header className="flex items-center gap-3">
        <Image src="/fect_logo.png" alt="FECT" width={44} height={44} className="size-11 object-contain" />
        <div className="min-w-0">
          <p className="truncate font-[family-name:var(--font-display)] text-lg font-bold text-[#163563]">
            {courseName}
          </p>
          <p className="text-sm text-slate-500">{classLabel} · Choose your group</p>
        </div>
      </header>

      {!open ? (
        <section className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <Lock className="size-8 text-slate-400" />
          <h1 className="font-semibold">This link is closed</h1>
          <p className="text-sm text-slate-500">Your lecturer has stopped group sign-up. Ask them if you need a group.</p>
        </section>
      ) : !view ? (
        <form onSubmit={lookup} className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div>
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#163563]">Find your groups</h1>
            <p className="text-sm text-slate-500">Enter your student ID to see the groups and pick one.</p>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Student ID
            <span className="relative">
              <IdCard className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-slate-400" />
              <input
                value={studentNo}
                onChange={(e) => setStudentNo(e.target.value)}
                autoFocus
                autoComplete="off"
                inputMode="text"
                placeholder="e.g. CMS2601"
                className="h-12 w-full rounded-xl border border-slate-300 bg-white pr-3 pl-11 text-base uppercase outline-none focus:border-[#204788] focus:ring-4 focus:ring-[#204788]/15"
              />
            </span>
          </label>
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button
            type="submit"
            disabled={loading || !studentNo.trim()}
            className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#163563] font-semibold text-white transition hover:bg-[#204788] disabled:opacity-50"
          >
            {loading && <Loader2 className="size-4 animate-spin" />} Continue
          </button>
        </form>
      ) : (
        <>
          <section className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <span className="grid size-11 place-items-center rounded-full bg-[#e9eef9] font-bold text-[#163563]">
              {view.student.name.slice(0, 1)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{view.student.name}</p>
              <p className="text-xs text-slate-500">{view.student.studentNo}</p>
            </div>
            <button
              type="button"
              onClick={() => lookup()}
              className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
              aria-label="Refresh"
              title="Refresh"
            >
              <RefreshCw className={cn("size-4", loading && "animate-spin")} />
            </button>
            <button
              type="button"
              onClick={() => {
                setView(null);
                setStudentNo("");
                setError(null);
              }}
              className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-slate-500 hover:bg-slate-100"
            >
              <ArrowLeft className="size-3.5" /> Not you?
            </button>
          </section>

          {mine && (
            <section className="flex items-start gap-3 rounded-2xl border border-green-200 bg-green-50 p-4">
              <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-green-600" />
              <div>
                <p className="font-semibold text-green-900">You&apos;re in {mine.name}</p>
                <p className="text-sm text-green-800">
                  {mine.leaderName ? `Leader: ${mine.leaderName}. ` : ""}To move to another group, ask your lecturer.
                </p>
              </div>
            </section>
          )}

          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

          {view.groups.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
              No groups yet. Check back after your lecturer creates them.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {view.groups.map((g) => {
                const full = g.capacity != null && g.count >= g.capacity;
                const isMine = g.id === view.myGroupId;
                const left = g.capacity != null ? g.capacity - g.count : null;
                return (
                  <li
                    key={g.id}
                    className={cn(
                      "flex flex-col gap-3 rounded-2xl border bg-white p-4",
                      isMine ? "border-green-400 ring-2 ring-green-200" : "border-slate-200"
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{g.name}</p>
                        {g.leaderName && (
                          <p className="flex items-center gap-1 text-xs text-slate-500">
                            <Crown className="size-3.5 text-amber-500" /> Leader: {g.leaderName}
                          </p>
                        )}
                      </div>
                      <span
                        className={cn(
                          "flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
                          full ? "bg-slate-100 text-slate-500" : "bg-[#e9eef9] text-[#163563]"
                        )}
                      >
                        <UsersRound className="size-3.5" />
                        {g.count}
                        {g.capacity != null ? ` / ${g.capacity}` : ""}
                      </span>
                    </div>
                    {g.capacity != null && (
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={cn("h-full rounded-full", full ? "bg-slate-400" : "bg-[#2fa866]")}
                          style={{ width: `${Math.min(100, (g.count / g.capacity) * 100)}%` }}
                        />
                      </div>
                    )}
                    {g.members.length > 0 && (
                      <p className="text-xs leading-relaxed text-slate-500">{g.members.join(" · ")}</p>
                    )}
                    {!view.myGroupId &&
                      (confirmId === g.id ? (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={!!joining}
                            onClick={() => join(g.id)}
                            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#2fa866] font-semibold text-white disabled:opacity-60"
                          >
                            {joining === g.id && <Loader2 className="size-4 animate-spin" />} Yes, join {g.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId(null)}
                            className="h-11 rounded-xl border border-slate-300 px-4 text-sm"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={full || !!joining}
                          onClick={() => setConfirmId(g.id)}
                          className="h-11 rounded-xl bg-[#163563] font-semibold text-white transition hover:bg-[#204788] disabled:bg-slate-200 disabled:text-slate-500"
                        >
                          {full ? "Full" : left != null ? `Join (${left} ${left === 1 ? "place" : "places"} left)` : "Join"}
                        </button>
                      ))}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-center text-xs text-slate-400">You can join one group. Your choice is final once you join.</p>
        </>
      )}
    </main>
  );
}
