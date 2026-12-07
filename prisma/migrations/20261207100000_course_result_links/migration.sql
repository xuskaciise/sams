-- CreateTable
CREATE TABLE "course_result_links" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "lecturer_id" TEXT NOT NULL,
    "course_id" TEXT NOT NULL,
    "semester_id" TEXT NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "course_result_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "course_result_links_token_key" ON "course_result_links"("token");

-- CreateIndex
CREATE UNIQUE INDEX "course_result_links_lecturer_id_course_id_semester_id_key" ON "course_result_links"("lecturer_id", "course_id", "semester_id");

-- AddForeignKey
ALTER TABLE "course_result_links" ADD CONSTRAINT "course_result_links_lecturer_id_fkey" FOREIGN KEY ("lecturer_id") REFERENCES "lecturers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_result_links" ADD CONSTRAINT "course_result_links_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_result_links" ADD CONSTRAINT "course_result_links_semester_id_fkey" FOREIGN KEY ("semester_id") REFERENCES "semesters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

