// Signs that a student did not type the code themselves. Pure (no prisma),
// shared by the student editor, its server actions and the lecturer's pages.
// These are SIGNS for a lecturer to look into, never proof — keep the texts
// factual ("was not typed by hand"), and the thresholds well above what a
// fast human can do.
import { LANGUAGE_META, isFolderEntry, isImageFile, type CodingFile, type CodingLanguageValue } from "./coding";

export const squash = (s: string) => s.replace(/\s+/g, "");
const codeFiles = (files: CodingFile[]) => files.filter((f) => !isFolderEntry(f.name) && !isImageFile(f.name));

/* ── In the editor: text that appears without being typed ─────────────── */

// Pasting from a phone keyboard's clipboard, and auto-typing tools, reach the
// editor as ordinary "typing", so paste events never fire. What gives them
// away is the pace.
export const BURST_LIMIT = 30; // characters (no spaces) appearing at once
const RUN_KEYS = 80; // keys in one run without a pause
const RUN_GAP_MS = 150;
const RUN_AVG_MS = 60; // 1000 keys a minute

// Was this much text inserted at once from outside? `before`/`after` are the
// whole file: reformatting, or repeating code that is already there
// (duplicate / move a line), is the student's own.
export function isOutsideBurst(inserted: string, before: string, after: string): boolean {
  const text = squash(inserted);
  if (text.length <= BURST_LIMIT) return false;
  const old = squash(before);
  return !old.includes(text) && squash(after) !== old;
}

// Feed it every typed key; true once a run is faster than any human. Holding
// a key down repeats the same character and is ignored.
export function createPaceTracker() {
  let start = 0;
  let last = 0;
  let keys = 0;
  let previous = "";
  return {
    key(text: string, now: number): { newRun: boolean; tooFast: boolean } {
      const newRun = keys === 0 || now - last > RUN_GAP_MS;
      if (newRun) {
        start = now;
        keys = 0;
      }
      last = now;
      if (newRun || text !== previous) keys++;
      previous = text;
      return { newRun, tooFast: keys >= RUN_KEYS && (now - start) / keys < RUN_AVG_MS };
    },
    reset() {
      keys = 0;
    },
  };
}

/* ── On the server: code growing faster than typing between two saves ──── */

// Characters of code in `after` that weren't anywhere in `before`.
export function addedCode(before: CodingFile[], after: CodingFile[]): number {
  const known = new Set(codeFiles(before).flatMap((f) => f.content.split("\n").map(squash)));
  let added = 0;
  for (const f of codeFiles(after)) {
    const old = before.find((b) => b.name === f.name)?.content ?? "";
    let from = 0;
    while (from < old.length && from < f.content.length && old[from] === f.content[from]) from++;
    let tail = 0;
    while (
      tail < old.length - from &&
      tail < f.content.length - from &&
      old[old.length - 1 - tail] === f.content[f.content.length - 1 - tail]
    )
      tail++;
    for (const line of f.content.slice(from, f.content.length - tail).split("\n")) {
      const code = squash(line);
      if (!known.has(code)) added += code.length;
    }
  }
  return added;
}

// `assisted` = characters the editor itself says came from autocomplete,
// Emmet, undo or the student's own copied code since the last save.
export function tooFastCode(before: CodingFile[], after: CodingFile[], elapsedMs: number, assisted: number): number {
  const typed = addedCode(before, after) - assisted;
  return typed > 200 && typed / Math.max(1, elapsedMs / 1000) > 15 ? typed : 0;
}

/* ── For the lecturer: warnings about one student's work ───────────────── */

// When ready-made, already indented code is poured in through the keyboard,
// the editor adds its own indentation on top of every line, so lines drift
// further and further right. Nobody typing by hand produces that.
export function hasStaircase(content: string): boolean {
  const lines = content.split("\n").filter((l) => l.trim());
  if (lines.length < 10) return false;
  const indent = (l: string) => l.replace(/\t/g, "  ").match(/^ */)![0].length;
  let drift = 0;
  let deepest = 0;
  for (let i = 1; i < lines.length; i++) {
    deepest = Math.max(deepest, indent(lines[i]));
    // A finished statement or closed tag never opens a deeper level.
    if (/(;|\}|<\/[\w-]+>)$/.test(lines[i - 1].trim()) && indent(lines[i]) > indent(lines[i - 1])) drift++;
  }
  return drift >= 5 && deepest >= 24 && drift / lines.length >= 0.2;
}

const FILLER = /\b(lorem|ipsum|dolor|consectetur|adipisicing|adipiscing)\b/i;

// Characters of distinct code the student had to produce (no starter code,
// repeated lines or lorem text).
export function producedCode(files: CodingFile[], language: CodingLanguageValue): number {
  const seen = new Set(LANGUAGE_META[language].starter.flatMap((f) => f.content.split("\n").map(squash)));
  let n = 0;
  for (const line of codeFiles(files).flatMap((f) => f.content.split("\n"))) {
    const code = squash(line);
    if (!code || seen.has(code) || FILLER.test(line)) continue;
    seen.add(code);
    n += code.length;
  }
  return n;
}

export interface WorkWarning {
  // high = very hard to explain otherwise; medium = worth asking about;
  // info = good to know, not suspicious by itself.
  level: "high" | "medium" | "info";
  title: string;
  detail: string;
}

export interface WorkSignals {
  files: CodingFile[];
  language: CodingLanguageValue;
  startedAt: Date;
  endedAt: Date;
  pasteAttempts: number;
  lockedOut: boolean;
  fastChars: number;
  awayCount: number;
  awaySeconds: number;
  deviceCount: number;
  // Other students whose work was opened on the same device.
  sharedWith: string[];
}

const minutes = (seconds: number) => (seconds < 60 ? `${seconds} sec` : `${Math.round(seconds / 60)} min`);

export function workWarnings(s: WorkSignals): WorkWarning[] {
  const out: WorkWarning[] = [];
  const stairs = codeFiles(s.files).filter((f) => hasStaircase(f.content));
  if (stairs.length)
    out.push({
      level: "high",
      title: "Code was poured in, not typed",
      detail: `The lines of ${stairs.map((f) => f.name).join(", ")} drift to the right like a staircase. That happens when ready-made code is inserted all at once, for example from a phone keyboard's clipboard or an auto-typing tool.`,
    });
  if (s.fastChars > 0)
    out.push({
      level: "high",
      title: "Faster than typing",
      detail: `${s.fastChars} characters appeared faster than anyone can type.`,
    });

  const produced = producedCode(s.files, s.language);
  const spent = Math.max(1, (s.endedAt.getTime() - s.startedAt.getTime()) / 60000);
  const pace = Math.round(produced / spent);
  if (produced >= 800 && pace >= 150)
    out.push({
      level: pace >= 300 ? "high" : "medium",
      title: "Finished very quickly",
      detail: `About ${produced} characters of code in ${Math.round(spent)} min (${pace} a minute, without a break). Writing your own code is normally far slower.`,
    });

  if (s.pasteAttempts > 0 || s.lockedOut)
    out.push({
      level: s.lockedOut ? "high" : "medium",
      title: s.lockedOut ? "Locked for pasting" : `${s.pasteAttempts} outside paste ${s.pasteAttempts === 1 ? "try" : "tries"}`,
      detail: "Tried to bring in code from outside the editor. It was blocked.",
    });
  if (s.awayCount >= 3 || s.awaySeconds >= 120)
    out.push({
      level: "medium",
      title: `Left the editor ${s.awayCount}×`,
      detail: `Went to another tab, window or app ${s.awayCount} time${s.awayCount === 1 ? "" : "s"}, ${minutes(s.awaySeconds)} in total. The system can't see what was opened there.`,
    });
  if (s.sharedWith.length)
    out.push({
      level: "info",
      title: "Shared device",
      detail: `The same device was also used for: ${s.sharedWith.join(", ")}.`,
    });
  if (s.deviceCount === 0)
    out.push({
      level: "info",
      title: "Device already used by another student",
      detail:
        "Before 18 Dec 2026 a device was only listed under the first student who used it, so this work was done on a device another student had already used for this assignment.",
    });
  return out;
}

export const isSuspicious = (w: WorkWarning) => w.level !== "info";
