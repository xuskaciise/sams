-- CreateTable
CREATE TABLE "coding_challenges" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "course_id" TEXT,
    "instructions" TEXT NOT NULL,
    "image_data_url" TEXT,
    "language" "CodingLanguage" NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    "max_score" INTEGER NOT NULL DEFAULT 100,
    "results_published" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "coding_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coding_challenge_teams" (
    "id" TEXT NOT NULL,
    "challenge_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "max_contestants" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coding_challenge_teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coding_challenge_contestants" (
    "id" TEXT NOT NULL,
    "challenge_id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "files" JSONB,
    "status" "CodingSubmissionStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "started_at" TIMESTAMP(3),
    "last_saved_at" TIMESTAMP(3),
    "last_seen_at" TIMESTAMP(3),
    "submitted_at" TIMESTAMP(3),
    "session_hash" TEXT,
    "user_agent" TEXT,
    "violations" INTEGER NOT NULL DEFAULT 0,
    "last_violation" TEXT,
    "last_violation_at" TIMESTAMP(3),
    "locked_at" TIMESTAMP(3),
    "score" DECIMAL(5,2),
    "judge_note" TEXT,
    "scored_at" TIMESTAMP(3),
    "scored_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coding_challenge_contestants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "coding_challenges_token_key" ON "coding_challenges"("token");

-- CreateIndex
CREATE UNIQUE INDEX "coding_challenge_teams_challenge_id_class_id_key" ON "coding_challenge_teams"("challenge_id", "class_id");

-- CreateIndex
CREATE INDEX "coding_challenge_contestants_team_id_idx" ON "coding_challenge_contestants"("team_id");

-- CreateIndex
CREATE UNIQUE INDEX "coding_challenge_contestants_challenge_id_student_id_key" ON "coding_challenge_contestants"("challenge_id", "student_id");

-- AddForeignKey
ALTER TABLE "coding_challenges" ADD CONSTRAINT "coding_challenges_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coding_challenge_teams" ADD CONSTRAINT "coding_challenge_teams_challenge_id_fkey" FOREIGN KEY ("challenge_id") REFERENCES "coding_challenges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coding_challenge_teams" ADD CONSTRAINT "coding_challenge_teams_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coding_challenge_contestants" ADD CONSTRAINT "coding_challenge_contestants_challenge_id_fkey" FOREIGN KEY ("challenge_id") REFERENCES "coding_challenges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coding_challenge_contestants" ADD CONSTRAINT "coding_challenge_contestants_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "coding_challenge_teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coding_challenge_contestants" ADD CONSTRAINT "coding_challenge_contestants_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Seed the challenge.manage permission (mirrors lib/permissions.ts) and grant
-- it to the ADMIN system role. Idempotent, same guarded pattern as every
-- prior permission-seeding migration. Challenge scores are a competition
-- only — they never reach Results — so this is not an assessment key.
INSERT INTO "permissions" ("id", "key", "description", "category")
SELECT gen_random_uuid()::text, v.key, v.description, v.category
FROM (VALUES
  ('challenge.manage', 'Create coding challenges between classes, pick contestants, watch them live and score their work', 'Coding Challenges')
) AS v(key, description, category)
WHERE NOT EXISTS (SELECT 1 FROM "permissions" p WHERE p.key = v.key);

INSERT INTO "role_permissions" ("id", "role_id", "permission_id")
SELECT gen_random_uuid()::text, r.id, p.id
FROM "roles" r
JOIN "permissions" p ON r.name = 'ADMIN' AND p.key = 'challenge.manage'
WHERE r.is_system = true
  AND NOT EXISTS (
    SELECT 1 FROM "role_permissions" rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );
