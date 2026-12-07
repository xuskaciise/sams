// Pure (no Prisma) helpers shared by the My Courses server query and the
// client view.
export interface MyResultLink {
  token: string;
  disabled: boolean;
  requirePhone: boolean;
}

/** Key for a course group (one card per course per semester). */
export function courseGroupKey(courseId: string, semesterId: string) {
  return `${courseId}|${semesterId}`;
}
