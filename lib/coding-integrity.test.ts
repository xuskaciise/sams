import { describe, expect, it } from "vitest";
import { addedCode, createPaceTracker, hasStaircase, isOutsideBurst, tooFastCode, workWarnings, type WorkSignals } from "./coding-integrity";

const css = `* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  min-height: 100vh;
  background: #111;
  display: flex;
  color: white;
}
.box {
  width: 100%;
  padding: 25px;
}
`;
// What the editor really produced when the code above was poured in.
const poured = css
  .split("\n")
  .map((l, i) => (l.trim() ? " ".repeat(i * 4) + l.trim() : ""))
  .join("\n");

const signals = (extra: Partial<WorkSignals> = {}): WorkSignals => ({
  files: [{ name: "style.css", content: css }],
  language: "HTML_CSS",
  startedAt: new Date("2026-12-17T10:00:00Z"),
  endedAt: new Date("2026-12-17T11:00:00Z"),
  pasteAttempts: 0,
  lockedOut: false,
  fastChars: 0,
  awayCount: 0,
  awaySeconds: 0,
  deviceCount: 1,
  sharedWith: [],
  ...extra,
});
const titles = (s: WorkSignals) => workWarnings(s).map((w) => w.title);

describe("staircase", () => {
  it("spots poured-in code, not normal, unindented or nested code", () => {
    expect(hasStaircase(poured)).toBe(true);
    expect(hasStaircase(css)).toBe(false);
    expect(hasStaircase(css.replace(/^ +/gm, ""))).toBe(false);
    const nested = Array.from({ length: 14 }, (_, i) => `${"  ".repeat(i)}<div>`).join("\n");
    expect(hasStaircase(nested)).toBe(false);
  });
});

describe("bursts", () => {
  it("flags a block that appears at once", () => {
    expect(isOutsideBurst(css, "", css)).toBe(true);
    expect(isOutsideBurst("justify-content: center;", "", "justify-content: center;")).toBe(false);
  });
  it("allows reformatting and repeating existing code", () => {
    expect(isOutsideBurst(css, css, css + css)).toBe(false);
    expect(isOutsideBurst(css, css.replace(/ /g, ""), css)).toBe(false);
  });
});

describe("typing pace", () => {
  const type = (n: number, ms: number, text = (i: number) => String(i % 10)) => {
    const t = createPaceTracker();
    let fast = false;
    for (let i = 0; i < n; i++) fast = t.key(text(i), 1000 + i * ms).tooFast || fast;
    return fast;
  };
  it("flags an auto-typer, not a fast human or a held key", () => {
    expect(type(120, 20)).toBe(true);
    expect(type(400, 90)).toBe(false);
    expect(type(400, 30, () => "a")).toBe(false);
  });
});

describe("growth between saves", () => {
  const f = (content: string) => [{ name: "a.css", content }];
  it("counts only new code", () => {
    expect(addedCode(f("a{}\n"), f("a{}\nb{color:red}\n"))).toBe(12);
    expect(addedCode(f(css), f(css + css))).toBe(0);
    expect(addedCode(f(css), f(css))).toBe(0);
  });
  it("flags only what typing and the editor's own help can't explain", () => {
    const big = Array.from({ length: 30 }, (_, i) => `.c${i}{width:${i}px}`).join("\n");
    expect(tooFastCode(f(""), f(big), 3000, 0)).toBeGreaterThan(200);
    expect(tooFastCode(f(""), f(big), 120_000, 0)).toBe(0);
    expect(tooFastCode(f(""), f(big), 3000, 500)).toBe(0);
  });
});

describe("warnings", () => {
  it("stays silent for ordinary work", () => {
    expect(workWarnings(signals())).toEqual([]);
    expect(workWarnings(signals({ awayCount: 2, awaySeconds: 40 }))).toEqual([]);
  });
  it("lists every sign it finds", () => {
    const big = Array.from({ length: 80 }, (_, i) => `.card-${i} { width: ${i}px; }`).join("\n");
    expect(titles(signals({ files: [{ name: "style.css", content: poured }] }))).toEqual(["Code was poured in, not typed"]);
    expect(titles(signals({ files: [{ name: "style.css", content: big }], endedAt: new Date("2026-12-17T10:05:00Z") }))).toEqual([
      "Finished very quickly",
    ]);
    expect(titles(signals({ fastChars: 900, pasteAttempts: 1, awayCount: 5, awaySeconds: 300 }))).toEqual([
      "Faster than typing",
      "1 outside paste try",
      "Left the editor 5×",
    ]);
  });
  it("sharing a device is information, not suspicion", () => {
    expect(workWarnings(signals({ deviceCount: 0 })).map((w) => w.level)).toEqual(["info"]);
    expect(workWarnings(signals({ sharedWith: ["Ali"] }))[0]).toMatchObject({ level: "info", title: "Shared device" });
  });
});
