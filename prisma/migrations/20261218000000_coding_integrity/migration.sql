-- Signs that code wasn't typed by hand, shown to the lecturer as warnings.
ALTER TABLE "coding_submissions" ADD COLUMN "fast_chars" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "away_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "away_seconds" INTEGER NOT NULL DEFAULT 0;
