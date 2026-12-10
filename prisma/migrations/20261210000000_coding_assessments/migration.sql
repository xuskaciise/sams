-- CreateEnum
CREATE TYPE "AssessmentKind" AS ENUM ('NORMAL', 'CODING');

-- CreateEnum
CREATE TYPE "CodingLanguage" AS ENUM ('HTML_CSS_JS', 'JAVASCRIPT', 'PYTHON', 'CPP', 'C', 'JAVA');

-- CreateEnum
CREATE TYPE "CodingSubmissionStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED');

-- AlterTable
ALTER TABLE "assessments" ADD COLUMN     "kind" "AssessmentKind" NOT NULL DEFAULT 'NORMAL';

-- CreateTable
CREATE TABLE "coding_tasks" (
    "id" TEXT NOT NULL,
    "assessment_id" TEXT NOT NULL,
    "instruction_title" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "image_data_url" TEXT,
    "language" "CodingLanguage" NOT NULL,
    "deadline" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    "require_phone" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coding_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coding_submissions" (
    "id" TEXT NOT NULL,
    "coding_task_id" TEXT NOT NULL,
    "enrollment_id" TEXT NOT NULL,
    "files" JSONB NOT NULL,
    "status" "CodingSubmissionStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "paste_attempts" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_saved_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMP(3),

    CONSTRAINT "coding_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "coding_tasks_assessment_id_key" ON "coding_tasks"("assessment_id");

-- CreateIndex
CREATE UNIQUE INDEX "coding_tasks_token_key" ON "coding_tasks"("token");

-- CreateIndex
CREATE INDEX "coding_submissions_enrollment_id_idx" ON "coding_submissions"("enrollment_id");

-- CreateIndex
CREATE UNIQUE INDEX "coding_submissions_coding_task_id_enrollment_id_key" ON "coding_submissions"("coding_task_id", "enrollment_id");

-- AddForeignKey
ALTER TABLE "coding_tasks" ADD CONSTRAINT "coding_tasks_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coding_submissions" ADD CONSTRAINT "coding_submissions_coding_task_id_fkey" FOREIGN KEY ("coding_task_id") REFERENCES "coding_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coding_submissions" ADD CONSTRAINT "coding_submissions_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "student_course_enrollments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

