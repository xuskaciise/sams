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
    codingSubmission: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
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
    otherDeviceAttempts: 0,
    maxDevices: 1,
    _count: { devices: 1 },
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
      where: { codingTaskId_deviceHash: { deviceHash: string } };
    }) =>
      args.where.codingTaskId_deviceHash.deviceHash === deviceHash(MY_DEVICE)
        ? { id: "dev-1", submission: { enrollmentId: "enr-1" } }
        : null) as never);
  });

  describe("opening", () => {
    it("first open creates the workspace with starter files and this computer", async () => {
      vi.mocked(prisma.codingSubmission.findUnique)
        .mockResolvedValueOnce(null) // bind: no workspace yet
        .mockResolvedValueOnce(submission() as never); // read after create
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "cms001" });
      expect(res.ok).toBe(true);
      const created = vi.mocked(prisma.codingSubmission.create).mock.calls[0][0].data as unknown as {
        files: { name: string }[];
        devices: { create: { deviceHash: string; codingTaskId: string } };
      };
      expect(created.files.map((f) => f.name)).toEqual(["index.html", "style.css", "script.js"]);
      // a device key was issued, kept in a cookie and returned for localStorage
      const key = cookieJar.get("sams_code_device")!;
      expect(key).toBeTruthy();
      expect(res.deviceId).toBe(key);
      expect(created.devices.create).toMatchObject({ deviceHash: deviceHash(key), codingTaskId: "task-1" });
      // only ACTIVE enrollments in this assessment's own course/class/semester
      expect(prisma.studentCourseEnrollment.findFirst).toHaveBeenCalledWith({
        where: { studentId: "stu-1", courseId: "c1", classId: "cl1", semesterId: "s1", status: "ACTIVE" },
      });
    });

    it("a new assignment must be started on the computer used for the last one", async () => {
      vi.mocked(prisma.codingSubmissionDevice.findUnique).mockResolvedValue(null); // a computer this task hasn't seen
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(null); // not started yet
      vi.mocked(prisma.codingSubmission.findFirst).mockResolvedValue({
        devices: [{ deviceHash: deviceHash(OTHER_DEVICE), userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/120", lastSeenAt: new Date() }],
        codingTask: { assessment: { title: "Lab 1" } },
      } as never);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: MY_DEVICE });
      expect(res).toMatchObject({ ok: false, reason: "NOT_USUAL_DEVICE", usualDevice: "Chrome · Windows" });
      expect(prisma.codingSubmission.create).not.toHaveBeenCalled();

      // …and the same computer is let in.
      vi.mocked(prisma.codingSubmission.findFirst).mockResolvedValue({
        devices: [{ deviceHash: deviceHash(MY_DEVICE), userAgent: null, lastSeenAt: new Date() }],
        codingTask: { assessment: { title: "Lab 1" } },
      } as never);
      vi.mocked(prisma.codingSubmission.findUnique)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(submission() as never);
      const ok = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: MY_DEVICE });
      expect(ok.ok).toBe(true);
      expect(prisma.codingSubmission.create).toHaveBeenCalled();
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
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: MY_DEVICE });
      expect(res.ok).toBe(true);
    });

    it("tells the student how many OTHER coding assignments they already submitted", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      vi.mocked(prisma.codingSubmission.count).mockResolvedValue(3 as never);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: MY_DEVICE });
      expect(res.ok && res.workspace.submittedBefore).toBe(3);
      expect(prisma.codingSubmission.count).toHaveBeenCalledWith({
        where: { status: "SUBMITTED", codingTaskId: { not: "task-1" }, enrollment: { studentId: "stu-1" } },
      });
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

    it("blocks the same student ID on ANOTHER computer once the allowed number is used, and counts it", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: OTHER_DEVICE });
      expect(res).toMatchObject({ ok: false, reason: "OPEN_ELSEWHERE" });
      expect(prisma.codingSubmission.update).toHaveBeenCalledWith({
        where: { id: "sub-1" },
        data: { otherDeviceAttempts: { increment: 1 } },
      });
      expect(prisma.codingSubmissionDevice.create).not.toHaveBeenCalled();
    });

    it("lets a second computer in when the lecturer allowed 2", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission({ maxDevices: 2 }) as never);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: OTHER_DEVICE });
      expect(res.ok).toBe(true);
      expect(prisma.codingSubmissionDevice.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ submissionId: "sub-1", deviceHash: deviceHash(OTHER_DEVICE) }),
      });
    });

    it("after a reset (no computers) the next computer is let in", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission({ _count: { devices: 0 } }) as never);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: OTHER_DEVICE });
      expect(res.ok).toBe(true);
      expect(prisma.codingSubmissionDevice.create).toHaveBeenCalled();
    });

    it("blocks a computer that already belongs to a DIFFERENT student", async () => {
      vi.mocked(prisma.codingSubmissionDevice.findUnique).mockResolvedValue({
        id: "dev-x",
        submission: { enrollmentId: "someone-else" },
      } as never);
      const res = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", deviceId: OTHER_DEVICE });
      expect(res).toMatchObject({ ok: false, reason: "DEVICE_IN_USE" });
      expect(prisma.codingSubmission.create).not.toHaveBeenCalled();
      expect(prisma.codingSubmissionDevice.create).not.toHaveBeenCalled();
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

    it("rejects a save from another computer", async () => {
      cookieJar.set("sams_code_device", OTHER_DEVICE);
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      const res = await saveMyWork({ token: "tok12345", studentNo: "CMS001", files, pasteAttempts: 0 });
      expect(res).toEqual({ ok: false, reason: "OTHER_DEVICE" });
      // the try is counted, but no files are written
      expect(prisma.codingSubmission.update).toHaveBeenCalledTimes(1);
      expect(prisma.codingSubmission.update).toHaveBeenCalledWith({
        where: { id: "sub-1" },
        data: { otherDeviceAttempts: { increment: 1 } },
      });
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

    it("ping reports a computer that lost its place", async () => {
      vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(submission() as never);
      expect(await pingMyWorkspace({ token: "tok12345", studentNo: "CMS001" })).toEqual({ ok: true });
      cookieJar.set("sams_code_device", OTHER_DEVICE);
      expect(await pingMyWorkspace({ token: "tok12345", studentNo: "CMS001" })).toEqual({
        ok: false,
        reason: "OTHER_DEVICE",
      });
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
});
