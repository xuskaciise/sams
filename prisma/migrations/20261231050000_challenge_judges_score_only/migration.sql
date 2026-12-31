-- Coding challenge scores are given by the judges only. Clear every score
-- the system filled in by itself (no judge on it), and the old automatic
-- comparison data. Scores a judge typed (scored_by_id set) are kept.
UPDATE "coding_challenge_contestants"
SET "score" = NULL, "scored_at" = NULL
WHERE "scored_by_id" IS NULL AND "score" IS NOT NULL;

UPDATE "coding_challenge_contestants"
SET "auto_score" = NULL, "auto_score_detail" = NULL
WHERE "auto_score" IS NOT NULL OR "auto_score_detail" IS NOT NULL;
