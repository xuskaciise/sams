import { describe, expect, it } from "vitest";
import { colorSim, compareLook, type LookBox, type LookPage } from "./challenge-look";

const box = (o: Partial<LookBox>): LookBox => ({
  tag: "div",
  x: 0,
  y: 0,
  w: 1280,
  h: 100,
  text: "",
  color: "0,0,0",
  bg: null,
  fontSize: 16,
  fontWeight: 400,
  img: null,
  ...o,
});

const sample: LookPage = {
  height: 900,
  bg: "255,255,255",
  boxes: [
    box({ tag: "header", h: 80, bg: "41,72,152" }),
    box({ tag: "h1", x: 40, y: 20, w: 400, h: 40, text: "Welcome to our shop", color: "255,255,255", fontSize: 32, fontWeight: 700 }),
    box({ tag: "p", x: 40, y: 120, w: 800, h: 48, text: "Fresh fruit delivered every morning" }),
    box({ tag: "button", x: 40, y: 200, w: 160, h: 44, text: "Order now", bg: "47,168,102", color: "255,255,255" }),
  ],
};

describe("compareLook", () => {
  it("scores the same page 100", () => {
    expect(compareLook(sample, sample).percent).toBe(100);
  });

  it("scores a close copy high and a different page low", () => {
    const close: LookPage = {
      ...sample,
      boxes: sample.boxes.map((b) => ({ ...b, x: b.x + 12, y: b.y + 8 })),
    };
    const other: LookPage = {
      height: 300,
      bg: "20,20,20",
      boxes: [box({ tag: "p", x: 900, y: 250, w: 200, h: 20, text: "hello world", color: "200,0,0", fontSize: 12 })],
    };
    const c = compareLook(sample, close).percent;
    const o = compareLook(sample, other).percent;
    expect(c).toBeGreaterThan(85);
    expect(o).toBeLessThan(40);
    expect(c).toBeGreaterThan(o);
  });

  it("lowers the score when colours change", () => {
    const recoloured: LookPage = {
      ...sample,
      boxes: sample.boxes.map((b) => ({ ...b, bg: b.bg ? "200,30,30" : null })),
    };
    expect(compareLook(sample, recoloured).percent).toBeLessThan(compareLook(sample, sample).percent);
  });

  it("an empty page scores 0", () => {
    expect(compareLook(sample, { height: 0, bg: null, boxes: [] }).percent).toBe(0);
  });

  it("colorSim treats transparent and colours sensibly", () => {
    expect(colorSim(null, null)).toBe(1);
    expect(colorSim("0,0,0", "0,0,0")).toBe(1);
    expect(colorSim("0,0,0", "255,255,255")).toBe(0);
  });
});
