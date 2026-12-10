-- Where the student is in the editor (file + cursor line), for the
-- lecturer's live Review.
ALTER TABLE "coding_submissions" ADD COLUMN "active_file" TEXT;
ALTER TABLE "coding_submissions" ADD COLUMN "cursor_line" INTEGER;
