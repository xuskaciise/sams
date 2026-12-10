-- One computer per student ID, one student ID per computer (per coding task).
ALTER TABLE "coding_submissions" ADD COLUMN "device_hash" TEXT;
ALTER TABLE "coding_submissions" ADD COLUMN "other_device_attempts" INTEGER NOT NULL DEFAULT 0;

-- NULLs don't collide in Postgres, so unbound workspaces are unaffected.
CREATE UNIQUE INDEX "coding_submissions_coding_task_id_device_hash_key" ON "coding_submissions"("coding_task_id", "device_hash");
