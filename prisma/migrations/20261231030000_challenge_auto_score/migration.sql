-- Automatic score of a team's work against the challenge's example code.
ALTER TABLE "coding_challenge_contestants" ADD COLUMN "auto_score" DECIMAL(5,2);
ALTER TABLE "coding_challenge_contestants" ADD COLUMN "auto_score_detail" JSONB;
