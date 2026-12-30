-- Coding challenges: one leader per class team (only the leader signs in).
ALTER TABLE "coding_challenge_contestants" ADD COLUMN "is_leader" BOOLEAN NOT NULL DEFAULT false;

-- Existing teams: the contestant who already started (else the first added) leads.
UPDATE "coding_challenge_contestants" c
SET "is_leader" = true
FROM (
  SELECT DISTINCT ON ("team_id") "id"
  FROM "coding_challenge_contestants"
  ORDER BY "team_id", ("started_at" IS NULL), "started_at", "created_at", "id"
) first
WHERE c."id" = first."id";
