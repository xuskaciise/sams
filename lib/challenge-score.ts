// Automatic scoring of a coding-challenge team against the admin's example
// code ("Expected design"). Pure and DB-free: it compares the two sets of
// files on four things a judge would look at, each 0..1, and turns the
// weighted total into a score out of the challenge's maximum.
//
//   structure  — the HTML elements used and their order       (35%)
//   content    — the words shown on the page                  (25%)
//   style      — the CSS rules (property: value)              (30%)
//   details    — classes, ids, images and links used          (10%)
//
// It reads the code, it doesn't render it, so two pages that look the same
// but are written very differently score lower than they deserve — the admin
// can always change the score by hand.

import type { CodingFile } from "./coding";

export interface AutoScoreParts {
  structure: number;
  content: number;
  style: number;
  details: number;
}

export interface AutoScore {
  score: number;
  maxScore: number;
  percent: number;
  parts: AutoScoreParts;
}

export const AUTO_SCORE_WEIGHTS: AutoScoreParts = { structure: 0.35, content: 0.25, style: 0.3, details: 0.1 };

interface PageModel {
  tags: string[];
  words: string[];
  rules: string[];
  details: string[];
}

const VOID_SKIP = new Set(["html", "head", "body", "meta", "link", "title", "script", "style", "br", "wbr"]);

function stripComments(s: string): string {
  return s.replace(/<!--[\s\S]*?-->/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ");
}

function cssRules(css: string): string[] {
  const out: string[] = [];
  const clean = stripComments(css);
  for (const block of clean.match(/\{[^{}]*\}/g) ?? []) {
    for (const decl of block.slice(1, -1).split(";")) {
      const i = decl.indexOf(":");
      if (i < 1) continue;
      const prop = decl.slice(0, i).trim().toLowerCase();
      const value = decl
        .slice(i + 1)
        .replace(/!important/i, "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ")
        .replace(/\s*([,()/])\s*/g, "$1");
      if (prop && value) out.push(`${prop}:${value}`);
    }
  }
  return out;
}

function decode(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function words(text: string): string[] {
  return decode(text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}$%]+/u)
    .filter((w) => w.length > 0);
}

function attr(attrs: string, name: string): string | null {
  const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[2] ?? m[3] ?? m[4] ?? "").trim() : null;
}

/** Reads every HTML and CSS file of a project into one comparable model. */
export function modelOf(files: CodingFile[]): PageModel {
  const model: PageModel = { tags: [], words: [], rules: [], details: [] };
  for (const f of files) {
    const name = f.name.toLowerCase();
    if (name.endsWith(".css")) {
      model.rules.push(...cssRules(f.content));
      continue;
    }
    if (!name.endsWith(".html") && !name.endsWith(".htm")) continue;
    let html = stripComments(f.content);
    for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) model.rules.push(...cssRules(m[1]));
    html = html.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ");
    for (const m of html.matchAll(/<([a-zA-Z][\w-]*)([^>]*)>/g)) {
      const tag = m[1].toLowerCase();
      const attrs = m[2];
      if (!VOID_SKIP.has(tag)) model.tags.push(tag);
      const style = attr(attrs, "style");
      if (style) model.rules.push(...cssRules(`{${style}}`));
      for (const c of (attr(attrs, "class") ?? "").split(/\s+/)) if (c) model.details.push(`.${c.toLowerCase()}`);
      const id = attr(attrs, "id");
      if (id) model.details.push(`#${id.toLowerCase()}`);
      if (tag === "img") model.details.push(`img:${(attr(attrs, "src") ?? "").toLowerCase().split("/").pop()}`);
      if (tag === "a") model.details.push(`a:${(attr(attrs, "href") ?? "").toLowerCase()}`);
      for (const a of ["placeholder", "alt", "value"]) {
        const v = attr(attrs, a);
        if (v) model.words.push(...words(v));
      }
    }
    model.words.push(...words(html.replace(/<[^>]*>/g, " ")));
  }
  return model;
}

function counts(list: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
}

/** Dice similarity of two bags (duplicates count). Both empty = 1. */
export function bagSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const ca = counts(a);
  const cb = counts(b);
  let shared = 0;
  for (const [k, n] of ca) shared += Math.min(n, cb.get(k) ?? 0);
  return (2 * shared) / (a.length + b.length);
}

/** Longest common subsequence length / longer length (order matters). */
export function orderSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  // Long pages are capped so this stays fast (O(n·m)).
  const x = a.slice(0, 600);
  const y = b.slice(0, 600);
  let prev = new Array<number>(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    const cur = new Array<number>(y.length + 1).fill(0);
    for (let j = 1; j <= y.length; j++) {
      cur[j] = x[i - 1] === y[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    prev = cur;
  }
  return prev[y.length] / Math.max(x.length, y.length);
}

/** CSS: exact rules matter most, but using the right properties counts too. */
function styleSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  const exact = bagSimilarity(a, b);
  const props = bagSimilarity(
    a.map((r) => r.slice(0, r.indexOf(":"))),
    b.map((r) => r.slice(0, r.indexOf(":")))
  );
  return 0.7 * exact + 0.3 * props;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Scores a team's files against the example. Returns null when there is no
 * example to compare with (the admin then scores by hand).
 */
export function autoScoreChallenge(sample: CodingFile[], work: CodingFile[], maxScore: number): AutoScore | null {
  const expected = modelOf(sample);
  if (expected.tags.length === 0 && expected.words.length === 0 && expected.rules.length === 0) return null;
  const got = modelOf(work);
  const parts: AutoScoreParts = {
    structure: round2(0.5 * bagSimilarity(expected.tags, got.tags) + 0.5 * orderSimilarity(expected.tags, got.tags)),
    content: round2(bagSimilarity(expected.words, got.words)),
    style: round2(styleSimilarity(expected.rules, got.rules)),
    details: round2(bagSimilarity(expected.details, got.details)),
  };
  // A page with nothing written on it is worth nothing, whatever matches by chance.
  const empty = got.tags.length === 0 && got.words.length === 0 && got.rules.length === 0;
  const total = empty
    ? 0
    : (Object.keys(parts) as (keyof AutoScoreParts)[]).reduce((s, k) => s + parts[k] * AUTO_SCORE_WEIGHTS[k], 0);
  const percent = Math.round(total * 100);
  return { score: round2(total * maxScore), maxScore, percent, parts };
}

/** One line for the judge, e.g. "Auto 78% — structure 80%, content 90%, style 65%, details 70%". */
export function describeAutoScore(a: AutoScore): string {
  const p = (n: number) => `${Math.round(n * 100)}%`;
  return `Auto ${a.percent}% — structure ${p(a.parts.structure)}, content ${p(a.parts.content)}, style ${p(a.parts.style)}, details ${p(a.parts.details)}`;
}

// How much the rendered page (what it LOOKS like, measured in the admin's
// browser) counts against the code comparison above.
export const LOOK_WEIGHT = 0.75;

export interface LookScore {
  percent: number; // 0..100
  parts: { layout: number; text: number; colors: number; page: number };
  hash: string; // workHash() of the files that were measured
}

export interface AutoScoreDetail {
  percent: number; // the combined percent the score comes from
  codePercent: number;
  parts: AutoScoreParts;
  look: LookScore | null; // null = the page hasn't been looked at yet
  at: string;
}

/** A short, stable fingerprint of a team's files (FNV-1a), to know a look
 *  measurement still belongs to the current work. Same in browser and server. */
export function workHash(files: CodingFile[]): string {
  const text = JSON.stringify([...files].sort((a, b) => a.name.localeCompare(b.name)).map((f) => [f.name, f.content]));
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0") + text.length.toString(16);
}

/** Reads the stored detail, old shape included (before the look score). */
export function readAutoDetail(value: unknown): AutoScoreDetail | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<AutoScoreDetail>;
  if (typeof v.percent !== "number" || !v.parts) return null;
  return {
    percent: v.percent,
    codePercent: typeof v.codePercent === "number" ? v.codePercent : v.percent,
    parts: v.parts,
    look: v.look ?? null,
    at: v.at ?? "",
  };
}

/**
 * The fields to write on a contestant after scoring their files. The judge's
 * own score (scoredById set) is never replaced — only the automatic one.
 */
export function autoScoreUpdate(
  challenge: { sampleFiles: CodingFile[]; maxScore: number },
  work: CodingFile[],
  judged: boolean,
  now: Date = new Date(),
  look: LookScore | null = null
): Record<string, unknown> {
  const auto = autoScoreChallenge(challenge.sampleFiles, work, challenge.maxScore);
  if (!auto) return {};
  const percent = look
    ? Math.round((auto.percent * (1 - LOOK_WEIGHT) + look.percent * LOOK_WEIGHT) * 10) / 10
    : auto.percent;
  const score = Math.round((percent / 100) * challenge.maxScore * 100) / 100;
  const detail: AutoScoreDetail = { percent, codePercent: auto.percent, parts: auto.parts, look, at: now.toISOString() };
  return {
    autoScore: score,
    autoScoreDetail: detail,
    ...(judged ? {} : { score, scoredAt: now }),
  };
}

/** The stored look score, if it was measured on exactly these files. */
export function lookStillValid(detail: unknown, files: CodingFile[]): LookScore | null {
  const d = readAutoDetail(detail);
  return d?.look && d.look.hash === workHash(files) ? d.look : null;
}
