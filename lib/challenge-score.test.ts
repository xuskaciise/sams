import { describe, it, expect } from "vitest";
import { autoScoreChallenge, autoScoreUpdate, bagSimilarity, modelOf, orderSimilarity } from "./challenge-score";

const sample = [
  {
    name: "index.html",
    content: `<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body>
<header class="top"><h1>My Shop</h1><nav><a href="about.html">About</a></nav></header>
<main><div class="card"><img src="assets/phone.png" alt="Phone"><h2>Phone</h2><p>$299</p></div>
<div class="card"><h2>Laptop</h2><p>$899</p></div></main></body></html>`,
  },
  { name: "style.css", content: "body{margin:0;font-family:Arial}.top{background:#294898;color:white}.card{border:1px solid #ddd;padding:16px}" },
];

describe("similarity helpers", () => {
  it("bags count duplicates", () => {
    expect(bagSimilarity(["a", "a", "b"], ["a", "b"])).toBeCloseTo(0.8);
    expect(bagSimilarity([], [])).toBe(1);
    expect(bagSimilarity(["a"], [])).toBe(0);
  });
  it("order similarity rewards the same order", () => {
    expect(orderSimilarity(["a", "b", "c"], ["a", "b", "c"])).toBe(1);
    expect(orderSimilarity(["a", "b", "c"], ["c", "b", "a"])).toBeCloseTo(1 / 3);
  });
  it("reads tags, words, css (files, <style>, inline) and details", () => {
    const m = modelOf([{ name: "index.html", content: '<style>p{color:red}</style><p class="x" style="margin: 0">Hi there</p><script>var a=1</script>' }]);
    expect(m.tags).toEqual(["p"]);
    expect(m.words).toEqual(["hi", "there"]);
    expect(m.rules).toEqual(["color:red", "margin:0"]);
    expect(m.details).toEqual([".x"]);
  });
});

describe("autoScoreChallenge", () => {
  it("the example itself scores full marks", () => {
    const a = autoScoreChallenge(sample, sample, 100)!;
    expect(a.percent).toBe(100);
    expect(a.score).toBe(100);
  });

  it("the same page written with different spacing/case still scores full", () => {
    const work = [
      { name: "index.html", content: sample[0].content.replace(/\n/g, "  ") },
      { name: "style.css", content: "body { margin: 0; font-family: Arial; }\n.top { background: #294898; color: white; }\n.card { border: 1px solid #ddd; padding: 16px; }" },
    ];
    expect(autoScoreChallenge(sample, work, 50)!.score).toBe(50);
  });

  it("a page close to the example scores higher than a weak one", () => {
    const close = [
      { name: "index.html", content: sample[0].content.replace("$899", "$850") },
      { name: "style.css", content: "body{margin:0;font-family:Arial}.top{background:#294898;color:white}.card{border:1px solid #ccc;padding:12px}" },
    ];
    const weak = [{ name: "index.html", content: "<h1>Shop</h1><p>Coming soon</p>" }];
    const c = autoScoreChallenge(sample, close, 100)!;
    const w = autoScoreChallenge(sample, weak, 100)!;
    expect(c.percent).toBeGreaterThan(80);
    expect(c.percent).toBeLessThan(100);
    expect(w.percent).toBeLessThan(30);
    expect(c.parts.style).toBeLessThan(1);
  });

  it("an empty page scores 0 and no example means no automatic score", () => {
    expect(autoScoreChallenge(sample, [{ name: "index.html", content: "" }], 100)!.score).toBe(0);
    expect(autoScoreChallenge([], sample, 100)).toBeNull();
  });
});

describe("autoScoreUpdate", () => {
  const now = new Date("2026-12-30T10:00:00Z");
  it("sets the score when no judge has scored", () => {
    const d = autoScoreUpdate({ sampleFiles: sample, maxScore: 10 }, sample, false, now);
    expect(d).toMatchObject({ autoScore: 10, score: 10, scoredAt: now });
  });
  it("keeps a judge's score, only updating the automatic one", () => {
    const d = autoScoreUpdate({ sampleFiles: sample, maxScore: 10 }, sample, true, now);
    expect(d).toMatchObject({ autoScore: 10 });
    expect(d).not.toHaveProperty("score");
  });
  it("does nothing without an example", () => {
    expect(autoScoreUpdate({ sampleFiles: [], maxScore: 10 }, sample, false, now)).toEqual({});
  });
});

describe("look score", () => {
  const sample = [{ name: "index.html", content: "<h1>Shop</h1><p>Fresh fruit</p><style>h1{color:red}</style>" }];
  const work = [{ name: "index.html", content: "<h1>Shop</h1><p>Fruit</p>" }];

  it("combines the page look (75%) with the code score", async () => {
    const { autoScoreUpdate, autoScoreChallenge, workHash, LOOK_WEIGHT } = await import("./challenge-score");
    const code = autoScoreChallenge(sample, work, 100)!;
    const look = { percent: 90, parts: { layout: 0.9, text: 0.9, colors: 0.9, page: 0.9 }, hash: workHash(work) };
    const data = autoScoreUpdate({ sampleFiles: sample, maxScore: 100 }, work, false, new Date(0), look);
    const expected = Math.round((code.percent * (1 - LOOK_WEIGHT) + 90 * LOOK_WEIGHT) * 10) / 10;
    expect(data.autoScore).toBe(expected);
    expect(data.score).toBe(expected);
    expect((data.autoScoreDetail as { codePercent: number }).codePercent).toBe(code.percent);
  });

  it("keeps a look only while the files are unchanged", async () => {
    const { lookStillValid, workHash } = await import("./challenge-score");
    const detail = { percent: 50, parts: {}, look: { percent: 80, parts: {}, hash: workHash(work) } };
    expect(lookStillValid(detail, work)?.percent).toBe(80);
    expect(lookStillValid(detail, [{ name: "index.html", content: "<h1>Changed</h1>" }])).toBeNull();
    expect(lookStillValid({ percent: 50, parts: {} }, work)).toBeNull();
  });

  it("never replaces a judge's score", async () => {
    const { autoScoreUpdate } = await import("./challenge-score");
    const data = autoScoreUpdate({ sampleFiles: sample, maxScore: 100 }, work, true);
    expect(data.score).toBeUndefined();
    expect(data.autoScore).toBeTypeOf("number");
  });
});
