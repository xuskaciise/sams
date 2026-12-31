"use client";

// Renders a page in a hidden iframe in THIS browser and measures what's on
// it, for the challenge "look" score (lib/challenge-look.ts).
//
// The iframe is sandboxed WITHOUT allow-scripts: the page's own JavaScript
// never runs (it could otherwise act as the signed-in admin), so only what
// HTML and CSS draw is compared. allow-same-origin lets us read the DOM.

import { buildWebPreview, type CodingFile } from "@/lib/coding";
import { LOOK_VIEWPORT_WIDTH, type LookBox, type LookPage } from "@/lib/challenge-look";

const MAX_BOXES = 300;
const SKIP = new Set(["script", "style", "noscript", "br", "head", "meta", "link", "title", "template", "html", "body"]);

function parseColor(value: string): string | null {
  const m = value.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  if (parts.length >= 4 && parts[3] === 0) return null;
  return `${Math.round(parts[0] ?? 0)},${Math.round(parts[1] ?? 0)},${Math.round(parts[2] ?? 0)}`;
}

function ownText(el: Element): string {
  let t = "";
  for (const n of Array.from(el.childNodes)) if (n.nodeType === 3) t += n.textContent ?? "";
  return t.replace(/\s+/g, " ").trim().slice(0, 200);
}

function waitFor(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function readPage(doc: Document): LookPage {
  const win = doc.defaultView!;
  const scrollY = win.scrollY;
  const boxes: LookBox[] = [];
  const all = Array.from(doc.body?.querySelectorAll("*") ?? []);
  for (const el of all) {
    const tag = el.tagName.toLowerCase();
    if (SKIP.has(tag)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const cs = win.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
    const text = ownText(el);
    const bg = parseColor(cs.backgroundColor);
    const isMedia = ["img", "svg", "video", "canvas", "picture", "input", "button", "select", "textarea"].includes(tag);
    const hasBorder = parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderLeftWidth) > 0;
    const hasBgImage = cs.backgroundImage && cs.backgroundImage !== "none";
    if (!text && !isMedia && !bg && !hasBorder && !hasBgImage && cs.boxShadow === "none") continue;
    let img: string | null = null;
    if (tag === "img") {
      const src = (el as HTMLImageElement).getAttribute("src") ?? "";
      img = src.startsWith("data:") ? (el.getAttribute("data-name") ?? "image") : src.split("/").pop() || "image";
    }
    boxes.push({
      tag,
      x: Math.round(r.left),
      y: Math.round(r.top + scrollY),
      w: Math.round(r.width),
      h: Math.round(r.height),
      text,
      color: parseColor(cs.color) ?? "0,0,0",
      bg,
      fontSize: parseFloat(cs.fontSize) || 16,
      fontWeight: Number(cs.fontWeight) || 400,
      img,
    });
  }
  // Keep the biggest things when a page is huge.
  boxes.sort((a, b) => b.w * b.h - a.w * a.h);
  const bodyBg = parseColor(win.getComputedStyle(doc.body).backgroundColor) ?? parseColor(win.getComputedStyle(doc.documentElement).backgroundColor);
  return {
    height: Math.max(doc.documentElement.scrollHeight, doc.body?.scrollHeight ?? 0),
    bg: bodyBg,
    boxes: boxes.slice(0, MAX_BOXES),
  };
}

// Measures one page (its index.html, or the first .html file).
export async function measureLook(files: CodingFile[]): Promise<LookPage> {
  const page = files.some((f) => f.name === "index.html") ? "index.html" : (files.find((f) => f.name.endsWith(".html"))?.name ?? "");
  if (!page) return { height: 0, bg: null, boxes: [] };
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  Object.assign(frame.style, {
    position: "fixed",
    left: "-20000px",
    top: "0",
    width: `${LOOK_VIEWPORT_WIDTH}px`,
    height: "800px",
    border: "0",
    pointerEvents: "none",
  });
  try {
    const loaded = new Promise<void>((resolve) => {
      frame.onload = () => resolve();
      setTimeout(resolve, 5000);
    });
    frame.srcdoc = buildWebPreview(files, page);
    document.body.appendChild(frame);
    await loaded;
    const doc = frame.contentDocument;
    if (!doc?.body) return { height: 0, bg: null, boxes: [] };
    // Let images and web fonts settle (never longer than ~3 s).
    const imgs = Array.from(doc.images).filter((i) => !i.complete);
    await Promise.race([
      Promise.all([
        ...imgs.map((i) => new Promise((r) => ((i.onload = r), (i.onerror = r)))),
        doc.fonts?.ready ?? Promise.resolve(),
      ]),
      waitFor(3000),
    ]);
    await waitFor(60);
    return readPage(doc);
  } catch {
    return { height: 0, bg: null, boxes: [] };
  } finally {
    frame.remove();
  }
}
