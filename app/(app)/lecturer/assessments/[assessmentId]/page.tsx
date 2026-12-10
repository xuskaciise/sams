import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getAssessmentWithContext, getActiveEnrollments } from "./queries";
import { AssessmentDetailClient } from "./assessment-detail-client";
import type { GridRow } from "./result-grid";
import { formatClassLabel } from "@/lib/class-label";
import { getCarriedOverMarks } from "@/lib/carry-over";

export default async function AssessmentDetailPage({
  params,
}: {
  params: Promise<{ assessmentId: string }>;
}) {
  const { assessmentId } = await params;
  const user = await getCurrentUser();

  const assessment = await getAssessmentWithContext(assessmentId);
  if (!assessment || assessment.assignment.lecturer.userId !== user!.id) {
    notFound();
  }

  const codingTask =
    assessment.kind === "CODING"
      ? await prisma.codingTask.findUnique({
          where: { assessmentId },
          select: {
            id: true,
            token: true,
            instructionTitle: true,
            language: true,
            deadline: true,
            requirePhone: true,
            submissions: {
              select: {
                enrollmentId: true,
                status: true,
                submittedAt: true,
                lastSavedAt: true,
                pasteAttempts: true,
                otherDeviceAttempts: true,
                lockedAt: true,
              },
            },
          },
        })
      : null;
  const submissionByEnrollment = new Map((codingTask?.submissions ?? []).map((s) => [s.enrollmentId, s]));

  const [enrollments, results, groups] = await Promise.all([
    getActiveEnrollments(assessment.assignment),
    prisma.assessmentResult.findMany({ where: { assessmentId } }),
    assessment.mode === "GROUP"
      ? prisma.studentGroup.findMany({
          where: { assignmentId: assessment.assignmentId },
          include: {
            members: { include: { student: true } },
          },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
  ]);

  // Marks a student earned for this course in a previous class before a
  // mid-semester transfer — read-only context, never editable here.
  const carriedOver = await getCarriedOverMarks(enrollments.map((e) => e.id));

  const groupNameByStudentId = new Map<string, string>();
  for (const group of groups) {
    for (const member of group.members) {
      groupNameByStudentId.set(member.studentId, group.name);
    }
  }

  const resultByEnrollmentId = new Map(
    results.map((r) => [r.enrollmentId, r])
  );

  const gridRows: GridRow[] = enrollments.map((enrollment) => {
    const result = resultByEnrollmentId.get(enrollment.id);
    return {
      enrollmentId: enrollment.id,
      studentId: enrollment.studentId,
      studentName: enrollment.student.fullName,
      studentNo: enrollment.student.studentNo,
      groupName: groupNameByStudentId.get(enrollment.student.id) ?? null,
      resultId: result?.id ?? null,
      resultStatus: result?.status ?? null,
      mark: result?.mark ? Number(result.mark) : null,
      attendanceStatus: result?.attendanceStatus ?? "PRESENT",
      updatedAt: result?.updatedAt.toISOString() ?? null,
      isCorrected: result?.isCorrected ?? false,
      carriedOver: carriedOver[enrollment.id],
      coding: codingTask
        ? (() => {
            const sub = submissionByEnrollment.get(enrollment.id);
            return {
              status: sub?.status ?? "NOT_STARTED",
              submittedAt: sub?.submittedAt?.toISOString() ?? null,
              lastSavedAt: sub?.lastSavedAt.toISOString() ?? null,
              pasteAttempts: sub?.pasteAttempts ?? 0,
              otherDeviceAttempts: sub?.otherDeviceAttempts ?? 0,
              lockedOut: !!sub?.lockedAt,
            };
          })()
        : undefined,
    };
  });

  return (
    <AssessmentDetailClient
      assessmentId={assessmentId}
      title={assessment.title}
      status={assessment.status}
      mode={assessment.mode}
      examPhase={assessment.examPhase}
      maximumMarks={Number(assessment.maximumMarks)}
      typeName={assessment.assessmentType.name}
      courseName={assessment.assignment.course.name}
      className={formatClassLabel(assessment.assignment.class)}
      semesterName={`${assessment.assignment.semester.name} (${assessment.assignment.semester.academicYear.name})`}
      gridRows={gridRows}
      groups={groups}
      assignmentId={assessment.assignmentId}
      coding={
        codingTask
          ? {
              token: codingTask.token,
              instructionTitle: codingTask.instructionTitle,
              language: codingTask.language,
              deadline: codingTask.deadline.toISOString(),
              requirePhone: codingTask.requirePhone,
            }
          : null
      }
    />
  );
}
