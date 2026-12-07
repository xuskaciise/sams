import { describe, expect, it } from "vitest";
import { buildPageMeta, LOAD_STEP, MAX_PAGE_SIZE, normalizePageSize, resolvePageParams } from "./pagination";

describe("pagination (load-more in chunks of 20)", () => {
  it("defaults to the first 20 rows", () => {
    expect(LOAD_STEP).toBe(20);
    expect(resolvePageParams({})).toEqual({ page: 1, pageSize: 20, skip: 0, take: 20 });
  });

  it("accepts any grown row count from the URL", () => {
    expect(resolvePageParams({ pageSize: "60" })).toEqual({ page: 1, pageSize: 60, skip: 0, take: 60 });
  });

  it("falls back on junk or out-of-range sizes", () => {
    expect(normalizePageSize("abc")).toBe(20);
    expect(normalizePageSize("0")).toBe(20);
    expect(normalizePageSize(String(MAX_PAGE_SIZE + 1))).toBe(20);
    expect(normalizePageSize("-5", 25)).toBe(25);
  });

  it("reports how many rows are showing", () => {
    expect(buildPageMeta(135, 1, 40)).toMatchObject({ from: 1, to: 40 });
    expect(buildPageMeta(35, 1, 40)).toMatchObject({ to: 35 });
  });
});
