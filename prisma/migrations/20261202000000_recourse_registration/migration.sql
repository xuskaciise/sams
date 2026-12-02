-- Re-course Registration: table + the recourse.manage permission
-- (mirrors lib/permissions.ts), granted to ADMIN and DEAN.

CREATE TABLE "recourse_registrations" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "academic_year_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "recorded_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "recourse_registrations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "recourse_registrations_student_id_academic_year_id_course_i_key"
  ON "recourse_registrations"("student_id", "academic_year_id", "course_id");
CREATE INDEX "recourse_registrations_academic_year_id_idx" ON "recourse_registrations"("academic_year_id");
CREATE INDEX "recourse_registrations_class_id_idx" ON "recourse_registrations"("class_id");

ALTER TABLE "recourse_registrations" ADD CONSTRAINT "recourse_registrations_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "recourse_registrations" ADD CONSTRAINT "recourse_registrations_academic_year_id_fkey"
  FOREIGN KEY ("academic_year_id") REFERENCES "academic_years"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "recourse_registrations" ADD CONSTRAINT "recourse_registrations_class_id_fkey"
  FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "recourse_registrations" ADD CONSTRAINT "recourse_registrations_course_id_fkey"
  FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "recourse_registrations" ADD CONSTRAINT "recourse_registrations_recorded_by_fkey"
  FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "permissions" ("id", "key", "description", "category")
SELECT gen_random_uuid()::text, 'recourse.manage',
  'Register and edit Re-course registrations (student + academic year + class + course)',
  'Students'
WHERE NOT EXISTS (SELECT 1 FROM "permissions" WHERE "key" = 'recourse.manage');

INSERT INTO "role_permissions" ("id", "role_id", "permission_id")
SELECT gen_random_uuid()::text, r.id, p.id
FROM "roles" r
JOIN "permissions" p ON p.key = 'recourse.manage'
WHERE r.name IN ('ADMIN', 'DEAN')
  AND r.is_system = true
  AND NOT EXISTS (
    SELECT 1 FROM "role_permissions" rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );
