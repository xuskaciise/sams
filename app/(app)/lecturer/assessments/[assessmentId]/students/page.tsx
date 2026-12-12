import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatClassLabel } from "@/lib/class-label";
import { LANGUAGE_META, browserLabel, isFolderEntry, readFiles } from "@/lib/coding";
import { getActiveEnrollments, getAssessmentWithContext } from "../queries";
import { StudentsMonitorClient, type MonitorRow } from "./students-monitor-client";

// "In the editor now" = a computer pinged/saved within this window (the
// editor pings once a minute while its tab is visible).
const ONLINE_WINDOW_MS = 2.5 * 60 * 1000;

function serverNow() {
  return Date.now();
}

// Live monitor of a CODING assessment: every enrolled student, whether
// they're in the editor right now, their computers (with reset / allow
// more), warnings and mark. Same ownership gate as the marks page.
export default async function CodingStudentsMonitorPage({
  params,
}: {
  params: Promise<{ assessmentId: string }>;
}) {
  const { assessmentId } = await params;
  const user = await getCurrentUser();
  const assessment = await getAssessmentWithContext(assessmentId);
  if (!assessment || assessment.assignment.lecturer.userId !== user!.id || assessment.kind !== "CODING") {
    notFound();
  }

  const [task, enrollments, results] = await Promise.all([
    prisma.codingTask.findUnique({
      where: { assessmentId },
      select: {
        token: true,
        instructionTitle: true,
        language: true,
        deadline: true,
        submissions: { include: { devices: { orderBy: { firstSeenAt: "asc" } } } },
      },
    }),
    getActiveEnrollments(assessment.assignment),
    prisma.assessmentResult.findMany({
      where: { assessmentId },
      select: { enrollmentId: true, mark: true, attendanceStatus: true },
    }),
  ]);
  if (!task) notFound();

  const now = serverNow();
  const subByEnrollment = new Map(task.submissions.map((s) => [s.enrollmentId, s]));
  const resultByEnrollment = new Map(results.map((r) => [r.enrollmentId, r]));

  const rows: MonitorRow[] = enrollments.map((e) => {
    const sub = subByEnrollment.get(e.id);
    const result = resultByEnrollment.get(e.id);
    const lastSeen = sub?.devices.reduce<Date | null>((m, d) => (!m || d.lastSeenAt > m ? d.lastSeenAt : m), null) ?? null;
    return {
      enrollmentId: e.id,
      studentName: e.student.fullName,
      studentNo: e.student.studentNo,
      status: sub?.status ?? "NOT_STARTED",
      online: !!lastSeen && sub?.status !== "SUBMITTED" && now - lastSeen.getTime() < ONLINE_WINDOW_MS,
      lastSeenAt: lastSeen?.toISOString() ?? null,
      startedAt: sub?.startedAt.toISOString() ?? null,
      lastSavedAt: sub?.lastSavedAt.toISOString() ?? null,
      submittedAt: sub?.submittedAt?.toISOString() ?? null,
      fileCount: sub ? readFiles(sub.files).filter((f) => !isFolderEntry(f.name)).length : 0,
      pasteAttempts: sub?.pasteAttempts ?? 0,
      otherDeviceAttempts: sub?.otherDeviceAttempts ?? 0,
      lockedOut: !!sub?.lockedAt,
      maxDevices: sub?.maxDevices ?? 1,
      devices: (sub?.devices ?? []).map((d) => ({
        id: d.id,
        label: browserLabel(d.userAgent),
        firstSeenAt: d.firstSeenAt.toISOString(),
        lastSeenAt: d.lastSeenAt.toISOString(),
      })),
      mark: result?.mark == null ? null : Number(result.mark),
      attendance: result?.attendanceStatus ?? null,
    };
  });

  return (
    <StudentsMonitorClient
      assessmentId={assessmentId}
      title={assessment.title}
      instructionTitle={task.instructionTitle}
      languageLabel={LANGUAGE_META[task.language].label}
      deadline={task.deadline.toISOString()}
      token={task.token}
      courseName={assessment.assignment.course.name}
      className={formatClassLabel(assessment.assignment.class)}
      maximumMarks={Number(assessment.maximumMarks)}
      nowMs={now}
      rows={rows}
    />
  );
}
