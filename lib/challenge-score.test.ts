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
