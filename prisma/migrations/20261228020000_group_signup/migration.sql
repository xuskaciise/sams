-- AlterTable
ALTER TABLE "student_groups" ADD COLUMN     "capacity" INTEGER,
ADD COLUMN     "leader_student_id" TEXT;

-- CreateTable
CREATE TABLE "group_signup_links" (
    "id" TEXT NOT NULL,
    "assignment_id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "is_open" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "group_signup_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "group_signup_links_assignment_id_key" ON "group_signup_links"("assignment_id");

-- CreateIndex
CREATE UNIQUE INDEX "group_signup_links_token_key" ON "group_signup_links"("token");

-- AddForeignKey
ALTER TABLE "student_groups" ADD CONSTRAINT "student_groups_leader_student_id_fkey" FOREIGN KEY ("leader_student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_signup_links" ADD CONSTRAINT "group_signup_links_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "lecturer_course_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

