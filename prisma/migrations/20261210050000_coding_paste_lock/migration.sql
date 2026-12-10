-- Lock a coding workspace after too many paste tries.
ALTER TABLE "coding_submissions" ADD COLUMN "locked_at" TIMESTAMP(3);
