import { describe, it, expect, vi, beforeEach } from "vitest";

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: vi.fn(),
  cookies: vi.fn(async () => ({
    get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined),
    set: (name: string, value: string) => cookieJar.set(name, value),
  })),
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    codingTask: { findUnique: vi.fn() },
    student: { findFirst: vi.fn() },
    studentCourseEnrollment: { findFirst: vi.fn() },
    codingSubmission: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findMany: vi.fn() },
    courseResultLink: { findFirst: vi.fn() },
    codingSubmissionDevice: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  },
}));

import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import { deviceHash } from "@/lib/coding-server";
import { openMyWorkspace, pingMyWorkspace, reportPasteAttempt, saveMyWork, submitMyWork } from "./actions";

const FUTURE = new Date(Date.now() + 3600_000);
const PAST = new Date(Date.now() - 60_000);
const MY_DEVICE = "my-device-key-aaaaaaaaaaaaaaaaaaaa";
const OTHER_DEVICE = "other-device-key-bbbbbbbbbbbbbbbbbb";

function task(overrides: Record<string, unknown> = {}) {
  return {
    id: "task-1",
    token: "tok12345",
    instructionTitle: "Portfolio",
    instructions: "Build it",
    imageDataUrl: null,
    language: "HTML_CSS_JS",
    deadline: FUTURE,
    requirePhone: false,
    assessment: {
      title: "Lab 1",
      kind: "CODING",
      status: "DRAFT",
      deletedAt: null,
      assignment: {
        courseId: "c1",
        classId: "cl1",
        semesterId: "s1",
        course: { name: "Web" },
        class: { name: "CMS-A" },
        lecturer: { fullName: "Dr X" },
        semester: { name: "S1", academicYear: { name: "2026" } },
      },
    },
    ...overrides,
  };
}

function submission(overrides: Record<string, unknown> = {}) {
  return {
    id: "sub-1",
    status: "IN_PROGRESS",
    pasteAttempts: 0,
    files,
    lastSavedAt: new Date(),
    submittedAt: null,
    ...overrides,
  };
}

const files = [{ name: "index.html", content: "<h1>hi</h1>" }];
let ipCounter = 0;

describe("public coding actions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    cookieJar.clear();
    // A fresh IP per test so the in-memory limiters don't carry over.
    vi.mocked(prisma.codingSubmission.findMany).mockResolvedValue([]);
    vi.mocked(headers).mockResolvedValue(new Map([["x-forwarded-for", `10.0.0.${++ipCounter}`]]) as never);
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(task() as never);
    vi.mocked(prisma.student.findFirst).mockResolvedValue({
      id: "stu-1",
      studentNo: "CMS001",
      fullName: "Amina Ali",
      phoneNumber: "+252611234567",
    } as never);
    vi.mocked(prisma.studentCourseEnrollment.findFirst).mockResolvedValue({ id: "enr-1" } as never);
    // By default the computer with MY_DEVICE belongs to this student (enr-1).
    vi.mocked(prisma.codingSubmissionDevice.findUnique).mockImplementation((async (args: {
      where: { submissionId_deviceHash: { deviceHash: string } };
    }) =>
      args.where.submissionId_deviceHash.deviceHash === deviceHash(MY_DEVICE)
        ? { id: "dev-1" }
        : null) as never);
  });

  describe("opening", () => {
    it("first open creates the workspace with starter files and records this device", async () => {
      vi.mocked(prisma.codingSubmission.findUnique)
        .mockResolvedValueOnce(null) // bind: no workspace yet
        .mockResolvedValueOnce(submission() as never); // read after create
      vi.mocked(prisma.codingSubmission.create).mockResolvedValue({ id: "sub-1" } as never);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "cms001" });
      expect(res.ok).toBe(true);
      const created = vi.mocked(prisma.codingSubmission.create).mock.calls[0][0].data as unknown as {
        files: { name: string }[];
      };
      expect(created.files.map((f) => f.name)).toEqual(["index.html", "style.css", "script.js"]);
      // a device key was issued, kept in a cookie and returned for localStorage
      const key = cookieJar.get("sams_code_device")!;
      expect(key).toBeTruthy();
      expect(res.deviceId).toBe(key);
      expect(prisma.codingSubmissionDevice.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ submissionId: "sub-1", deviceHash: deviceHash(key), codingTaskId: "task-1" }),
      });
      // only ACTIVE enrollments in this assessment's own course/class/semester
      expect(prisma.studentCourseEnrollment.findFirst).toHaveBeenCalledWith({
        where: { studentId: "stu-1", courseId: "c1", classId: "cl1", semesterId: "s1", status: "ACTIVE" },
      });
    });

    it("any device may start a new assignment (no 'same computer as last time' rule)", async () => {
      vi.mocked(prisma.codingSubmissionDevice.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.codingSubmission.findUnique)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(submission() as never);
      vi.mocked(prisma.codingSubmission.create).mockResolvedValue({ id: "sub-1" } as never);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: OTHER_DEVICE });
      expect(res.ok).toBe(true);
      expect(prisma.codingSubmission.findFirst).not.toHaveBeenCalled();
    });

    it("opens on a phone too (phones are allowed)", async () => {
      vi.mocked(headers).mockResolvedValue(
        new Map([
          ["x-forwarded-for", "10.9.9.9"],
          ["user-agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148"],
        ]) as never
      );
      vi.mocked(prisma.codingSubmission.findUnique)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(submission() as never);
      vi.mocked(prisma.codingSubmission.create).mockResolvedValue({ id: "sub-1" } as never);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: MY_DEVICE });
      expect(res.ok).toBe(true);
    });

    it("lists earlier coding work of this course with PUBLISHED marks only", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      vi.mocked(prisma.codingSubmission.findMany).mockResolvedValue([
        { codingTask: { assessment: { title: "Lab 2", maximumMarks: 10, results: [{ mark: "8.5" }] } } },
        { codingTask: { assessment: { title: "Lab 1", maximumMarks: 5, results: [] } } },
      ] as never);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: MY_DEVICE });
      expect(res.ok && res.workspace.marksHidden).toBe(false);
      expect(res.ok && res.workspace.previousWork).toEqual([
        { title: "Lab 2", mark: 8.5, maximum: 10 },
        { title: "Lab 1", mark: null, maximum: 5 },
      ]);
      const args = vi.mocked(prisma.codingSubmission.findMany).mock.calls[0][0] as unknown as {
        where: Record<string, unknown>;
        select: { codingTask: { select: { assessment: { select: { results: { where: unknown } } } } } };
      };
      expect(args.where).toMatchObject({ enrollmentId: "enr-1", codingTaskId: { not: "task-1" } });
      expect(args.select.codingTask.select.assessment.select.results.where).toEqual({
        enrollmentId: "enr-1",
        status: "PUBLISHED",
      });
    });

    it("hides the marks when the course's results link asks for phone digits but this task doesn't", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      vi.mocked(prisma.courseResultLink.findFirst).mockResolvedValue({ id: "link-1" } as never);
      vi.mocked(prisma.codingSubmission.findMany).mockResolvedValue([
        { codingTask: { assessment: { title: "Lab 2", maximumMarks: 10, results: [{ mark: "8.5" }] } } },
      ] as never);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: MY_DEVICE });
      expect(res.ok && res.workspace.marksHidden).toBe(true);
      expect(res.ok && res.workspace.previousWork).toEqual([{ title: "Lab 2", mark: null, maximum: 10 }]);
    });

    it("re-opens on the same computer (cookie or browser copy of the key) and bumps last-seen", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      const viaBrowserCopy = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: MY_DEVICE });
      expect(viaBrowserCopy.ok).toBe(true);
      expect(cookieJar.get("sams_code_device")).toBe(MY_DEVICE); // cookie restored
      expect(prisma.codingSubmissionDevice.update).toHaveBeenCalledWith({
        where: { id: "dev-1" },
        data: { lastSeenAt: expect.any(Date) },
      });
      const viaCookie = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001" });
      expect(viaCookie.ok).toBe(true);
    });

    it("lets the same student ID in on any number of other devices, and records them", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: OTHER_DEVICE });
      expect(res.ok).toBe(true);
      expect(prisma.codingSubmissionDevice.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ submissionId: "sub-1", deviceHash: deviceHash(OTHER_DEVICE) }),
      });
      expect(prisma.codingSubmission.update).not.toHaveBeenCalled();
    });

    it("lets a second student use the same computer, recorded for them as well", async () => {
      // looked up per workspace, so another student's row is never seen
      vi.mocked(prisma.codingSubmissionDevice.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: OTHER_DEVICE });
      expect(res.ok).toBe(true);
      expect(prisma.codingSubmissionDevice.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { submissionId_deviceHash: { submissionId: "sub-1", deviceHash: deviceHash(OTHER_DEVICE) } },
        })
      );
      expect(prisma.codingSubmissionDevice.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ submissionId: "sub-1", deviceHash: deviceHash(OTHER_DEVICE) }),
      });
    });

    it("returns one generic NO_MATCH for a student not in the class", async () => {
      vi.mocked(prisma.studentCourseEnrollment.findFirst).mockResolvedValue(null);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "OTHER" });
      expect(res).toEqual({ ok: false, reason: "NO_MATCH" });
    });

    it("requires the right last 4 phone digits when the task asks for them", async () => {
      vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(task({ requirePhone: true }) as never);
      expect(await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", last4: "9999" })).toEqual({
        ok: false,
        reason: "NO_MATCH",
      });
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      const ok = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", last4: "4567", deviceId: MY_DEVICE });
      expect(ok.ok).toBe(true);
    });

    it("refuses a CLOSED or deleted assessment", async () => {
      vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(
        task({ assessment: { ...task().assessment, status: "CLOSED" } }) as never
      );
      expect(await openMyWorkspace({ token: "tok12345", studentNo: "CMS001" })).toEqual({
        ok: false,
        reason: "UNAVAILABLE",
      });
    });
  });

  describe("paste lock", () => {
    const id = { token: "tok12345", studentNo: "CMS001" };
    beforeEach(() => {
      cookieJar.set("sams_code_device", MY_DEVICE);
    });

    it("counts a paste try on the server and warns before the limit", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission({ pasteAttempts: 1 }) as never);
      vi.mocked(prisma.codingSubmission.update).mockResolvedValue(submission({ pasteAttempts: 2 }) as never);
      const res = await reportPasteAttempt(id);
      expect(res).toEqual({ ok: true, attempts: 2, limit: 4, lockedOut: false });
      expect(prisma.codingSubmission.update).toHaveBeenCalledWith({
        where: { id: "sub-1" },
        data: { pasteAttempts: { increment: 1 } },
      });
    });

    it("locks the editor on the 4th try", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission({ pasteAttempts: 3 }) as never);
      vi.mocked(prisma.codingSubmission.update).mockResolvedValue(submission({ pasteAttempts: 4 }) as never);
      const res = await reportPasteAttempt(id);
      expect(res).toEqual({ ok: true, attempts: 4, limit: 4, lockedOut: true });
      expect(prisma.codingSubmission.update).toHaveBeenLastCalledWith({
        where: { id: "sub-1" },
        data: { lockedAt: expect.any(Date) },
      });
    });

    it("does not count after submission", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(
        submission({ status: "SUBMITTED", pasteAttempts: 1 }) as never
      );
      const res = await reportPasteAttempt(id);
      expect(res).toEqual({ ok: true, attempts: 1, limit: 4, lockedOut: false });
      expect(prisma.codingSubmission.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: { pasteAttempts: { increment: 1 } } })
      );
    });

    it("a locked student can't save", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(
        submission({ pasteAttempts: 4, lockedAt: new Date() }) as never
      );
      const res = await saveMyWork({ ...id, files, pasteAttempts: 0 });
      expect(res).toEqual({ ok: false, reason: "LOCKED_OUT" });
      expect(prisma.codingSubmission.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ files }) }));
    });

    it("a ping tells a locked student they're locked", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission({ lockedAt: new Date() }) as never);
      const res = await pingMyWorkspace(id);
      expect(res).toEqual({ ok: false, reason: "LOCKED_OUT" });
    });
  });

  describe("saving", () => {
    beforeEach(() => {
      cookieJar.set("sams_code_device", MY_DEVICE);
    });

    it("saves from the locked computer and never lets the browser set the paste count", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission({ pasteAttempts: 3 }) as never);
      const res = await saveMyWork({ token: "tok12345", studentNo: "CMS001", files, pasteAttempts: 0 });
      expect(res.ok).toBe(true);
      const data = vi.mocked(prisma.codingSubmission.update).mock.calls[0][0].data;
      expect(data).toMatchObject({ files });
      expect(data).not.toHaveProperty("pasteAttempts");
      expect(prisma.codingSubmissionDevice.update).toHaveBeenCalled(); // last-seen bumped
    });

    it("keeps already-saved images (sent as empty) and never stores the lecturer's assets", async () => {
      const PNG = "data:image/png;base64,iVBORw0KGgo=";
      vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(
        task({ assetFiles: [{ name: "assets/logo.png", content: PNG }] }) as never
      );
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(
        submission({ files: [...files, { name: "img/me.png", content: PNG }] }) as never
      );
      const res = await saveMyWork({
        token: "tok12345",
        studentNo: "CMS001",
        files: [
          ...files,
          { name: "img/", content: "" },
          { name: "img/me.png", content: "" },
          { name: "assets/logo.png", content: "" },
        ],
      });
      expect(res.ok).toBe(true);
      const data = vi.mocked(prisma.codingSubmission.update).mock.calls[0][0].data as { files: unknown };
      expect(data.files).toEqual([...files, { name: "img/", content: "" }, { name: "img/me.png", content: PNG }]);
    });

    it("saves from another device too", async () => {
      cookieJar.set("sams_code_device", OTHER_DEVICE);
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      const res = await saveMyWork({ token: "tok12345", studentNo: "CMS001", files, pasteAttempts: 0 });
      expect(res.ok).toBe(true);
      expect(vi.mocked(prisma.codingSubmission.update).mock.calls[0][0].data).toMatchObject({ files });
    });

    it("rejects a save with no device key at all", async () => {
      cookieJar.clear();
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      const res = await saveMyWork({ token: "tok12345", studentNo: "CMS001", files, pasteAttempts: 0 });
      expect(res).toEqual({ ok: false, reason: "OTHER_DEVICE" });
    });

    it("rejects saving after the deadline — server-side, whatever the browser thinks", async () => {
      vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(task({ deadline: PAST }) as never);
      const res = await saveMyWork({ token: "tok12345", studentNo: "CMS001", files, pasteAttempts: 0 });
      expect(res).toEqual({ ok: false, reason: "DEADLINE" });
      expect(prisma.codingSubmission.update).not.toHaveBeenCalled();
    });

    it("rejects saving once submitted", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission({ status: "SUBMITTED" }) as never);
      const res = await saveMyWork({ token: "tok12345", studentNo: "CMS001", files, pasteAttempts: 0 });
      expect(res).toEqual({ ok: false, reason: "SUBMITTED" });
      expect(prisma.codingSubmission.update).not.toHaveBeenCalled();
    });

    it("rejects files with a disallowed extension for the language", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      const res = await saveMyWork({
        token: "tok12345",
        studentNo: "CMS001",
        files: [{ name: "hack.py", content: "" }],
        pasteAttempts: 0,
      });
      expect(res).toEqual({ ok: false, reason: "INVALID" });
    });

    it("denies a save for someone not in the class, or who never opened it", async () => {
      vi.mocked(prisma.studentCourseEnrollment.findFirst).mockResolvedValueOnce(null);
      expect(await saveMyWork({ token: "tok12345", studentNo: "X", files, pasteAttempts: 0 })).toEqual({
        ok: false,
        reason: "DENIED",
      });
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(null);
      expect(await saveMyWork({ token: "tok12345", studentNo: "CMS001", files, pasteAttempts: 0 })).toEqual({
        ok: false,
        reason: "DENIED",
      });
    });

    it("saves carry where the student is (file + cursor line) for the live review", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      await saveMyWork({ token: "tok12345", studentNo: "CMS001", files, pasteAttempts: 0, activeFile: "index.html", cursorLine: 12 });
      expect(vi.mocked(prisma.codingSubmission.update).mock.calls[0][0].data).toMatchObject({
        activeFile: "index.html",
        cursorLine: 12,
      });
    });

    it("ping stores the student's position while they're working", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      await pingMyWorkspace({ token: "tok12345", studentNo: "CMS001", activeFile: "style.css", cursorLine: 4 });
      expect(prisma.codingSubmission.updateMany).toHaveBeenCalledWith({
        where: { codingTaskId: "task-1", enrollmentId: "enr-1", status: "IN_PROGRESS" },
        data: { activeFile: "style.css", cursorLine: 4 },
      });
    });

    it("ping works from any device", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      expect(await pingMyWorkspace({ token: "tok12345", studentNo: "CMS001" })).toEqual({ ok: true });
      cookieJar.set("sams_code_device", OTHER_DEVICE);
      expect(await pingMyWorkspace({ token: "tok12345", studentNo: "CMS001" })).toEqual({ ok: true });
    });

    it("submit marks the work SUBMITTED with a timestamp", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      const res = await submitMyWork({ token: "tok12345", studentNo: "CMS001", files, pasteAttempts: 0 });
      expect(res.ok).toBe(true);
      const data = vi.mocked(prisma.codingSubmission.update).mock.calls[0][0].data as { status: string; submittedAt: Date };
      expect(data.status).toBe("SUBMITTED");
      expect(data.submittedAt).toBeInstanceOf(Date);
    });
  });

  describe("signs of code that wasn't typed", () => {
    const pouredIn = Array.from({ length: 40 }, (_, i) => `.box-${i} { width: ${i}px; }`).join("\n");
    const save = (extra = {}) =>
      saveMyWork({
        token: "tok12345",
        studentNo: "CMS001",
        deviceId: MY_DEVICE,
        files: [...files, { name: "style.css", content: pouredIn }],
        ...extra,
      });
    const saved = () => vi.mocked(prisma.codingSubmission.update).mock.calls[0][0].data;
    const lastSaved = (secondsAgo: number) =>
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(
        submission({ lastSavedAt: new Date(Date.now() - secondsAgo * 1000) }) as never
      );

    it("counts code that grew faster than typing since the last save", async () => {
      lastSaved(3);
      expect((await save()).ok).toBe(true);
      expect(saved().fastChars).toEqual({ increment: expect.any(Number) });
    });

    it("doesn't when there was time to type it, or the editor produced it", async () => {
      lastSaved(600);
      await save();
      expect(saved()).not.toHaveProperty("fastChars");
      vi.mocked(prisma.codingSubmission.update).mockClear();
      lastSaved(3);
      await save({ assisted: 5000 });
      expect(saved()).not.toHaveProperty("fastChars");
    });

    it("adds up the time spent outside the editor", async () => {
      lastSaved(600);
      await save({ awayCount: 2, awaySeconds: 90 });
      expect(saved()).toMatchObject({ awayCount: { increment: 2 }, awaySeconds: { increment: 90 } });
    });
  });
});
