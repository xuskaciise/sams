import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getGroupsForAssignment,
  getActiveEnrollmentsForAssignment,
} from "./queries";
import { GroupsClient } from "./groups-client";
import { formatClassLabel } from "@/lib/class-label";

export default async function AssignmentGroupsPage({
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

  const [groups, enrollments, link] = await Promise.all([
    getGroupsForAssignment(assignmentId),
    getActiveEnrollmentsForAssignment(assignment),
    prisma.groupSignupLink.findUnique({ where: { assignmentId } }),
  ]);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");

  return (
    <GroupsClient
      assignmentId={assignmentId}
      groups={groups}
      enrollments={enrollments}
      courseName={assignment.course.name}
      className={formatClassLabel(assignment.class)}
      semesterName={`${assignment.semester.name} (${assignment.semester.academicYear.name})`}
      origin={`${proto}://${host}`}
      initialLink={link ? { token: link.token, isOpen: link.isOpen } : null}
    />
  );
}
