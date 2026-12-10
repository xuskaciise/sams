// Copies the Monaco editor build into public/monaco/vs so the coding
// editor (/code/[token]) loads it from our own server instead of a CDN —
// much faster on campus networks, and no outside dependency. Runs before
// `next dev` / `next build`; public/monaco is git-ignored.
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "monaco-editor", "min", "vs");
const dest = join(root, "public", "monaco", "vs");

if (!existsSync(src)) {
  console.warn("[copy-monaco] monaco-editor not installed — skipping");
} else {
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(src, dest, { recursive: true });
  console.log("[copy-monaco] copied Monaco to public/monaco/vs");
}
