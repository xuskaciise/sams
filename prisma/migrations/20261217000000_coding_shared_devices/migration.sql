-- One computer may now be used by several students on the same coding task:
-- a device is unique per student's workspace, not per task.
DROP INDEX "coding_submission_devices_coding_task_id_device_hash_key";
DROP INDEX "coding_submission_devices_submission_id_idx";
CREATE UNIQUE INDEX "coding_submission_devices_submission_id_device_hash_key" ON "coding_submission_devices"("submission_id", "device_hash");
