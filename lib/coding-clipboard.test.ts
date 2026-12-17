import { describe, expect, it } from "vitest";
import { createOwnClipboard } from "./coding-clipboard";

const clip = { text: "<p>hi</p>", parts: null, wholeLine: false };

describe("createOwnClipboard", () => {
  it("gives back the student's own code for its marker", () => {
    const c = createOwnClipboard("a1");
    c.store(clip);
    expect(c.read(c.marker)).toEqual({ from: "own", clip });
    expect(c.read(`${c.marker}\r\n`)).toEqual({ from: "own", clip });
  });

  it("never puts the code in the marker", () => {
    const c = createOwnClipboard("a1");
    c.store(clip);
    expect(c.marker).not.toContain(clip.text);
  });

  it("blocks outside text, even after something was copied inside", () => {
    const c = createOwnClipboard("a1");
    c.store(clip);
    expect(c.read("<div>from the web</div>")).toEqual({ from: "outside" });
    expect(c.read("")).toEqual({ from: "outside" });
    expect(c.read(`${c.marker} <div>smuggled</div>`)).toEqual({ from: "outside" });
  });

  it("treats a marker from another tab, or before a refresh, as stale", () => {
    const other = createOwnClipboard("b2");
    other.store(clip);
    const c = createOwnClipboard("a1");
    expect(c.read(other.marker)).toEqual({ from: "stale" });
    expect(c.read(c.marker)).toEqual({ from: "stale" }); // nothing copied here yet
  });
});
