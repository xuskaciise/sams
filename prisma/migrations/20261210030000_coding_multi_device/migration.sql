-- A coding submission can now be locked to several computers (the lecturer
-- raises max_devices); each computer is its own row.
CREATE TABLE "coding_submission_devices" (
    "id" TEXT NOT NULL,
    "submission_id" TEXT NOT NULL,
    "coding_task_id" TEXT NOT NULL,
    "device_hash" TEXT NOT NULL,
    "user_agent" TEXT,
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coding_submission_devices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "coding_submission_devices_coding_task_id_device_hash_key" ON "coding_submission_devices"("coding_task_id", "device_hash");
CREATE INDEX "coding_submission_devices_submission_id_idx" ON "coding_submission_devices"("submission_id");

ALTER TABLE "coding_submission_devices" ADD CONSTRAINT "coding_submission_devices_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "coding_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "coding_submissions" ADD COLUMN "max_devices" INTEGER NOT NULL DEFAULT 1;

-- Keep every computer already locked under the old single-column design.
INSERT INTO "coding_submission_devices" ("id", "submission_id", "coding_task_id", "device_hash", "first_seen_at", "last_seen_at")
SELECT gen_random_uuid()::text, "id", "coding_task_id", "device_hash", "started_at", "last_saved_at"
FROM "coding_submissions"
WHERE "device_hash" IS NOT NULL;

DROP INDEX IF EXISTS "coding_submissions_coding_task_id_device_hash_key";
ALTER TABLE "coding_submissions" DROP COLUMN "device_hash";
