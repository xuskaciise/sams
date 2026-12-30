// Coding challenges (class vs class) — pure rules shared by the admin pages,
// the public contestant page and their Server Actions. No Prisma here.

export type ChallengePhase = "UPCOMING" | "LIVE" | "ENDED";

export function challengePhase(startsAt: Date | string, endsAt: Date | string, now: Date = new Date()): ChallengePhase {
  const t = now.getTime();
  if (t < new Date(startsAt).getTime()) return "UPCOMING";
  if (t < new Date(endsAt).getTime()) return "LIVE";
  return "ENDED";
}

// A save that left the browser just before the end still counts.
export const SAVE_GRACE_MS = 60_000;

export function canStillSave(endsAt: Date | string, now: Date = new Date()): boolean {
  return now.getTime() <= new Date(endsAt).getTime() + SAVE_GRACE_MS;
}

// Leaving full screen, switching tab/app, pasting from outside or reloading
// the page is a violation. The first one is a warning; this many locks.
export const VIOLATION_LOCK_AT = 2;
// One action often fires several browser events at once (switching tab also
// leaves full screen): violations this close together count once.
export const VIOLATION_DEBOUNCE_MS = 4000;

export const VIOLATION_REASONS = {
  FULLSCREEN: "Left full screen",
  TAB: "Switched tab or minimised the browser",
  WINDOW: "Switched to another window or app",
  PASTE: "Pasted code from outside the editor",
  RELOAD: "Left or reloaded the challenge page",
  DEVTOOLS: "Tried to open the browser's developer tools",
} as const;
export type ViolationKind = keyof typeof VIOLATION_REASONS;

export function applyViolation(
  current: { violations: number; lastViolationAt: Date | null; lockedAt: Date | null },
  now: Date = new Date()
): { counted: boolean; violations: number; lock: boolean } {
  if (current.lockedAt) return { counted: false, violations: current.violations, lock: false };
  if (current.lastViolationAt && now.getTime() - current.lastViolationAt.getTime() < VIOLATION_DEBOUNCE_MS) {
    return { counted: false, violations: current.violations, lock: false };
  }
  const violations = current.violations + 1;
  return { counted: true, violations, lock: violations >= VIOLATION_LOCK_AT };
}

export const MAX_CONTESTANTS_PER_CLASS = 50;
export const MAX_DURATION_MINUTES = 8 * 60;

export interface LeaderboardContestant {
  id: string;
  teamId: string;
  studentNo: string;
  fullName: string;
  score: number | null;
  submittedAt: Date | string | null;
}
export interface LeaderboardTeam {
  id: string;
  className: string;
}

export interface ClassStanding {
  teamId: string;
  className: string;
  total: number;
  average: number;
  contestants: number;
  scored: number;
  rank: number;
}
export interface IndividualStanding extends LeaderboardContestant {
  className: string;
  rank: number;
}

const time = (d: Date | string | null) => (d ? new Date(d).getTime() : Number.POSITIVE_INFINITY);

// A class's score is the sum of its contestants' scores (not scored yet = 0).
// Ties: higher average, then the class whose last submission came first.
export function buildLeaderboard(
  teams: LeaderboardTeam[],
  contestants: LeaderboardContestant[]
): { classes: ClassStanding[]; individuals: IndividualStanding[] } {
  const nameOf = new Map(teams.map((t) => [t.id, t.className]));
  const lastSubmit = new Map<string, number>();
  const classes = teams.map((t) => {
    const mine = contestants.filter((c) => c.teamId === t.id);
    const total = round(mine.reduce((sum, c) => sum + (c.score ?? 0), 0));
    lastSubmit.set(t.id, Math.max(-1, ...mine.map((c) => (c.submittedAt ? time(c.submittedAt) : -1))));
    return {
      teamId: t.id,
      className: t.className,
      total,
      average: mine.length ? round(total / mine.length) : 0,
      contestants: mine.length,
      scored: mine.filter((c) => c.score !== null).length,
      rank: 0,
    };
  });
  classes.sort(
    (a, b) =>
      b.total - a.total ||
      b.average - a.average ||
      (lastSubmit.get(a.teamId) ?? 0) - (lastSubmit.get(b.teamId) ?? 0) ||
      a.className.localeCompare(b.className)
  );
  rankInPlace(classes, (a, b) => a.total === b.total && a.average === b.average);

  const individuals = contestants
    .map((c) => ({ ...c, className: nameOf.get(c.teamId) ?? "", rank: 0 }))
    .sort(
      (a, b) =>
        (b.score ?? -1) - (a.score ?? -1) || time(a.submittedAt) - time(b.submittedAt) || a.fullName.localeCompare(b.fullName)
    );
  rankInPlace(individuals, (a, b) => a.score === b.score && time(a.submittedAt) === time(b.submittedAt));
  return { classes, individuals };
}

function rankInPlace<T extends { rank: number }>(rows: T[], same: (a: T, b: T) => boolean) {
  rows.forEach((row, i) => {
    row.rank = i > 0 && same(rows[i - 1], row) ? rows[i - 1].rank : i + 1;
  });
}

function round(n: number) {
  return Math.round(n * 100) / 100;
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export const SESSION_KEY_PATTERN = /^[A-Za-z0-9_-]{20,80}$/;
