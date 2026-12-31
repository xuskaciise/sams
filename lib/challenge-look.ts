// "Look" score for coding challenges: compares how the team's page LOOKS
// with how the example looks, from boxes measured in the admin's browser
// (components/coding/measure-look.ts renders both pages at 1280 px wide
// without running their scripts). Pure — no DOM, no database — so it is
// tested on its own and runs in the browser.

export const LOOK_VIEWPORT_WIDTH = 1280;

// One visible thing on the page.
export interface LookBox {
  tag: string;
  // Position and size in px at a 1280 px wide window (y from the page top).
  x: number;
  y: number;
  w: number;
  h: number;
  text: string; // the element's own text (not its children's)
  color: string; // "r,g,b"
  bg: string | null; // "r,g,b", null = transparent
  fontSize: number;
  fontWeight: number;
  img: string | null; // image file name, for <img>
}

export interface LookPage {
  height: number;
  bg: string | null; // body background
  boxes: LookBox[];
}

export interface LookResult {
  percent: number; // 0..100
  parts: { layout: number; text: number; colors: number; page: number }; // 0..1 each
}

const GROUPS: Record<string, string> = {};
for (const t of ["h1", "h2", "h3", "h4", "h5", "h6"]) GROUPS[t] = "heading";
for (const t of ["p", "span", "a", "li", "label", "strong", "em", "b", "i", "small", "td", "th", "blockquote", "figcaption"])
  GROUPS[t] = "text";
for (const t of ["div", "section", "header", "main", "footer", "nav", "article", "aside", "ul", "ol", "form", "table", "figure"])
  GROUPS[t] = "box";
for (const t of ["img", "svg", "picture", "video", "canvas"]) GROUPS[t] = "media";
for (const t of ["button", "input", "select", "textarea"]) GROUPS[t] = "control";

function tagSim(a: string, b: string): number {
  if (a === b) return 1;
  const ga = GROUPS[a] ?? a;
  const gb = GROUPS[b] ?? b;
  return ga === gb ? 0.6 : 0;
}

function words(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
  );
}

function textSim(a: string, b: string): number {
  if (!a && !b) return 1;
  if (!a || !b) return 0.2;
  const wa = words(a);
  const wb = words(b);
  if (wa.size === 0 && wb.size === 0) return a === b ? 1 : 0.5;
  let both = 0;
  for (const w of wa) if (wb.has(w)) both++;
  return (2 * both) / (wa.size + wb.size || 1);
}

function rgb(c: string): [number, number, number] {
  const [r = 0, g = 0, b = 0] = c.split(",").map(Number);
  return [r, g, b];
}

export function colorSim(a: string | null, b: string | null): number {
  if (a === null && b === null) return 1;
  if (a === null || b === null) return 0.35;
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const d = Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2) / (Math.sqrt(3) * 255);
  return Math.max(0, 1 - d * 2.5); // a clearly different colour scores 0
}

function ratio(a: number, b: number): number {
  if (a <= 0 && b <= 0) return 1;
  if (a <= 0 || b <= 0) return 0;
  return Math.min(a, b) / Math.max(a, b);
}

function geomSim(a: LookBox, b: LookBox): number {
  const W = LOOK_VIEWPORT_WIDTH;
  const dx = (a.x + a.w / 2 - (b.x + b.w / 2)) / W;
  const dy = (a.y + a.h / 2 - (b.y + b.h / 2)) / W;
  const pos = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / 0.15);
  const size = Math.sqrt(ratio(a.w, b.w) * ratio(a.h, b.h));
  return 0.55 * pos + 0.45 * size;
}

function styleSim(a: LookBox, b: LookBox): number {
  const weight = Math.max(0, 1 - Math.abs(a.fontWeight - b.fontWeight) / 600);
  return (colorSim(a.color, b.color) + colorSim(a.bg, b.bg) + ratio(a.fontSize, b.fontSize) + weight) / 4;
}

interface Sim {
  total: number;
  layout: number;
  text: number;
  colors: number;
}

function pairSim(a: LookBox, b: LookBox): Sim {
  const layout = geomSim(a, b);
  const imgBonus = a.img && b.img ? (a.img === b.img ? 1 : 0.5) : null;
  const text = imgBonus ?? textSim(a.text, b.text);
  const colors = styleSim(a, b);
  // The right words in the wrong place only count partly.
  const total = 0.1 * tagSim(a.tag, b.tag) + 0.45 * layout + 0.15 * text * (0.4 + 0.6 * layout) + 0.3 * colors;
  return { total, layout, text, colors };
}

// Big things on the page matter more than small ones.
function weight(b: LookBox): number {
  return Math.sqrt(Math.max(1, b.w * b.h)) + Math.min(40, b.text.length);
}

// For every box on one side, its best match on the other — weighted average.
function coverage(from: LookBox[], to: LookBox[]) {
  let sum = 0;
  let layout = 0;
  let text = 0;
  let colors = 0;
  let total = 0;
  for (const a of from) {
    const w = weight(a);
    let best: Sim = { total: 0, layout: 0, text: 0, colors: 0 };
    for (const b of to) {
      const s = pairSim(a, b);
      if (s.total > best.total) best = s;
    }
    total += w;
    sum += w * best.total;
    layout += w * best.layout;
    text += w * best.text;
    colors += w * best.colors;
  }
  if (total === 0) return { score: 0, layout: 0, text: 0, colors: 0 };
  return { score: sum / total, layout: layout / total, text: text / total, colors: colors / total };
}

function harmonic(a: number, b: number): number {
  return a + b === 0 ? 0 : (2 * a * b) / (a + b);
}

// A coarse picture of the page: the colour painted in each 40 px square
// (the smallest coloured box over the square's centre, else the page
// colour). Comparing two of these is like comparing small screenshots.
const CELL = 40;
const MAX_ROWS = 60;

export function paintGrid(page: LookPage): (string | null)[][] {
  const coloured = page.boxes.filter((b) => b.bg !== null).sort((a, b) => a.w * a.h - b.w * b.h);
  const rows = Math.min(MAX_ROWS, Math.max(1, Math.ceil(page.height / CELL)));
  const cols = Math.ceil(LOOK_VIEWPORT_WIDTH / CELL);
  const grid: (string | null)[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: (string | null)[] = [];
    const y = r * CELL + CELL / 2;
    for (let c = 0; c < cols; c++) {
      const x = c * CELL + CELL / 2;
      const hit = coloured.find((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
      row.push(hit ? hit.bg : page.bg);
    }
    grid.push(row);
  }
  return grid;
}

export function paintSim(sample: LookPage, work: LookPage): number {
  const a = paintGrid(sample);
  const b = paintGrid(work);
  const rows = Math.max(a.length, b.length);
  const blankA = sample.bg ?? "255,255,255";
  const blankB = work.bg ?? "255,255,255";
  // Squares the example actually paints (header, cards, buttons…) count
  // three times as much as plain page background.
  let sum = 0;
  let n = 0;
  for (let r = 0; r < rows; r++) {
    const ra = a[r];
    const rb = b[r];
    const cols = (ra ?? rb)!.length;
    for (let c = 0; c < cols; c++) {
      const ca = ra ? (ra[c] ?? blankA) : blankA;
      const w = ca !== blankA ? 3 : 1;
      sum += w * colorSim(ca, rb ? (rb[c] ?? blankB) : blankB);
      n += w;
    }
  }
  return n === 0 ? 0 : sum / n;
}

// How close the team's page looks to the example: 0..100.
// Three views of the same thing: the boxes on the page (what, where, which
// text and style — missing parts and lots of extra stuff both cost), the
// colours painted over the page, and the page's size.
export function compareLook(sample: LookPage, work: LookPage): LookResult {
  if (sample.boxes.length === 0 || work.boxes.length === 0) {
    return { percent: 0, parts: { layout: 0, text: 0, colors: 0, page: 0 } };
  }
  const recall = coverage(sample.boxes, work.boxes);
  const precision = coverage(work.boxes, sample.boxes);
  const boxes = harmonic(recall.score, precision.score);
  const paint = paintSim(sample, work);
  const page = 0.5 * ratio(sample.height, work.height) + 0.5 * colorSim(sample.bg ?? "255,255,255", work.bg ?? "255,255,255");
  // Both must be right: a page with the right words but no design, or the
  // right colours but the wrong content, can't score high.
  const value = 0.55 * boxes + 0.35 * paint ** 3 + 0.1 * page;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    percent: Math.round(Math.min(1, Math.max(0, value)) * 1000) / 10,
    parts: {
      layout: round(harmonic(recall.layout, precision.layout)),
      text: round(harmonic(recall.text, precision.text)),
      colors: round(paint),
      page: round(page),
    },
  };
}
