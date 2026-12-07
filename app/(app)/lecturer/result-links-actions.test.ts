import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  lecturerCourseAssignment: { findFirst: vi.fn() },
  courseResultLink: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const requirePermission = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ requirePermission: (k: string) => requirePermission(k) }));
const audit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/audit", () => ({ audit: (a: unknown) => audit(a) }));

import {
  getOrCreateResultLink,
  regenerateResultLink,
  setResultLinkEnabled,
  setResultLinkRequirePhone,
} from "./result-links-actions";

describe("result link actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requirePermission.mockResolvedValue({ id: "u1" });
    db.lecturerCourseAssignment.findFirst.mockResolvedValue({ lecturerId: "lec1" });
  });

  it("requires results.enter and teaching the course that semester", async () => {
    db.lecturerCourseAssignment.findFirst.mockResolvedValueOnce(null);
    await expect(getOrCreateResultLink({ courseId: "c1", semesterId: "s1" })).rejects.toThrow("NOT_FOUND");
    expect(requirePermission).toHaveBeenCalledWith("results.enter");
    expect(db.lecturerCourseAssignment.findFirst.mock.calls[0][0].where).toEqual({
      courseId: "c1",
      semesterId: "s1",
      lecturer: { userId: "u1" },
    });
    expect(db.courseResultLink.create).not.toHaveBeenCalled();
  });

  it("returns the existing link without creating another", async () => {
    db.courseResultLink.findUnique.mockResolvedValue({ token: "t", revokedAt: null });
    expect(await getOrCreateResultLink({ courseId: "c1", semesterId: "s1" })).toEqual({ token: "t", disabled: false });
    expect(db.courseResultLink.create).not.toHaveBeenCalled();
  });

  it("creates a link with a random token and audits it", async () => {
    db.courseResultLink.findUnique.mockResolvedValue(null);
    db.courseResultLink.create.mockImplementation(({ data }) => ({ id: "l1", ...data }));
    const res = await getOrCreateResultLink({ courseId: "c1", semesterId: "s1" });
    expect(res.token.length).toBeGreaterThanOrEqual(16);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "COURSE_RESULT_LINK_CREATED" }));
  });

  it("regenerates with a new token and re-enables", async () => {
    db.courseResultLink.update.mockImplementation(({ data }) => ({ id: "l1", ...data }));
    const res = await regenerateResultLink({ courseId: "c1", semesterId: "s1" });
    expect(res.disabled).toBe(false);
    expect(db.courseResultLink.update.mock.calls[0][0].data.revokedAt).toBeNull();
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "COURSE_RESULT_LINK_REGENERATED" }));
  });

  it("turns a link off and on", async () => {
    db.courseResultLink.update.mockImplementation(({ data }) => ({ id: "l1", token: "t", ...data }));
    expect((await setResultLinkEnabled({ courseId: "c1", semesterId: "s1", enabled: false })).disabled).toBe(true);
    expect(db.courseResultLink.update.mock.calls[0][0].data.revokedAt).toBeInstanceOf(Date);
    expect((await setResultLinkEnabled({ courseId: "c1", semesterId: "s1", enabled: true })).disabled).toBe(false);
  });

  it("switches the phone-digit check on and audits it", async () => {
    db.courseResultLink.update.mockImplementation(({ data }) => ({ id: "l1", token: "t", revokedAt: null, ...data }));
    const res = await setResultLinkRequirePhone({ courseId: "c1", semesterId: "s1", requirePhone: true });
    expect(res.requirePhone).toBe(true);
    expect(db.courseResultLink.update.mock.calls[0][0].data).toEqual({ requirePhone: true });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "COURSE_RESULT_LINK_PHONE_CHECK_CHANGED" })
    );
  });
});
