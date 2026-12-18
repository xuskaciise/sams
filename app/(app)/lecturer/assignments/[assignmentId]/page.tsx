import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AssessmentsClient } from "./assessments-client";
import { formatClassLabel } from "@/lib/class-label";
import { utcToZonedLocal } from "@/lib/events";
import { CAMPUS_TIME_ZONE } from "@/lib/timetable-now";
import { readFiles } from "@/lib/coding";

// A week from today, 23:59 campus time — the coding form's starting value.
function defaultCodingDeadline() {
  const inAWeek = new Date(Date.now() + 7 * 24 * 3600 * 1000);
  return utcToZonedLocal(inAWeek, CAMPUS_TIME_ZONE).slice(0, 11) + "23:59";
}

export default async function AssignmentAssessmentsPage({
  params,
}: {
  params: Promise<{ assignmentId: string }>;
}) {
  const { assignmentId } = await params;
  const user = await getCurrentUser();

  const assignment = await prisma.lecturerCourseAssignment.findUnique({
    where: { id: assignmentId },
    include: {
      lecturer: true,
      course: true,
      class: true,
      semester: { include: { academicYear: true } },
    },
  });

  if (!assignment || assignment.lecturer.userId !== user!.id) {
    notFound();
  }

  const [assessments, assessmentTypes, studentCount] = await Promise.all([
    prisma.assessment.findMany({
      where: { assignmentId, deletedAt: null },
      include: {
        assessmentType: true,
        codingTask: { include: { _count: { select: { submissions: true } } } },
        _count: { select: { results: true } },
        // Marks still DRAFT on a published assessment = "Pending" for students.
        results: { where: { status: "DRAFT" }, select: { id: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.assessmentType.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.studentCourseEnrollment.count({
      where: {
        courseId: assignment.courseId,
        classId: assignment.classId,
        semesterId: assignment.semesterId,
        status: "ACTIVE",
      },
    }),
  ]);

  return (
    <AssessmentsClient
      assignmentId={assignmentId}
      assessments={assessments.map(({ _count, codingTask, results, ...assessment }) => ({
        ...assessment,
        draftResultCount: assessment.status === "PUBLISHED" ? results.length : 0,
        maximumMarks: Number(assessment.maximumMarks),
        resultCount: _count.results,
        coding: codingTask
          ? {
              instructionTitle: codingTask.instructionTitle,
              instructions: codingTask.instructions,
              imageDataUrl: codingTask.imageDataUrl ?? "",
              sampleFiles: readFiles(codingTask.sampleFiles),
              assetFiles: readFiles(codingTask.assetFiles),
              language: codingTask.language,
              deadlineLocal: utcToZonedLocal(codingTask.deadline, CAMPUS_TIME_ZONE),
              deadline: codingTask.deadline.toISOString(),
              requirePhone: codingTask.requirePhone,
              submissionCount: codingTask._count.submissions,
            }
          : null,
      }))}
      studentCount={studentCount}
      defaultDeadlineLocal={defaultCodingDeadline()}
      courseCode={assignment.course.code}
      studyMode={assignment.class.studyMode}
      semesterClosed={assignment.semester.isClosed}
      assessmentTypes={assessmentTypes}
      courseName={assignment.course.name}
      className={formatClassLabel(assignment.class)}
      semesterName={`${assignment.semester.name} (${assignment.semester.academicYear.name})`}
    />
  );
}
