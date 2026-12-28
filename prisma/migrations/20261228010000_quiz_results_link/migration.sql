-- AlterTable
ALTER TABLE "assessments" ADD COLUMN     "quiz_session_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "assessments_assignment_id_quiz_session_id_key" ON "assessments"("assignment_id", "quiz_session_id");

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_quiz_session_id_fkey" FOREIGN KEY ("quiz_session_id") REFERENCES "quiz_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

