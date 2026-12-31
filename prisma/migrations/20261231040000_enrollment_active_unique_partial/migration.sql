-- A student can be moved between classes more than once in a semester.
-- The old unique index covered (student, course, semester, status) for EVERY
-- status, so a second TRANSFERRED (or DROPPED) row for the same course and
-- semester was refused. The rule that matters is "at most one ACTIVE
-- enrollment per student, course and semester" — keep only that.
DROP INDEX IF EXISTS "student_course_enrollments_student_id_course_id_semester_id_key";
CREATE UNIQUE INDEX "uniq_active_enrollment"
  ON "student_course_enrollments" ("student_id", "course_id", "semester_id")
  WHERE "status" = 'ACTIVE';
CREATE INDEX IF NOT EXISTS "student_course_enrollments_student_id_course_id_semester_id_idx"
  ON "student_course_enrollments" ("student_id", "course_id", "semester_id");
