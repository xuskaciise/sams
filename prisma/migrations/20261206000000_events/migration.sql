-- CreateEnum
CREATE TYPE "EventContentStatus" AS ENUM ('PLANNED', 'AWAITING_ASSETS', 'AWAITING_CONFIRMATION', 'DONE');

-- CreateEnum
CREATE TYPE "EventWorkType" AS ENUM ('VIDEO', 'POSTER', 'REEL', 'PHOTO', 'POST', 'STORY', 'LIVE', 'OTHER');

-- CreateTable
CREATE TABLE "events" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "tagline" TEXT,
    "description" TEXT,
    "venue" TEXT,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3),
    "primary_color" TEXT NOT NULL DEFAULT '#204788',
    "accent_color" TEXT NOT NULL DEFAULT '#73E89C',
    "logo" TEXT,
    "is_published" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_members" (
    "id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "phone_number" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_content_items" (
    "id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "title" TEXT NOT NULL,
    "content_type" TEXT,
    "platform" TEXT,
    "assignee_id" TEXT,
    "status" "EventContentStatus" NOT NULL DEFAULT 'PLANNED',
    "notes" TEXT,
    "script" TEXT,
    "poster_text" TEXT,
    "work_type" "EventWorkType",
    "work_note" TEXT,
    "completed_at" TIMESTAMP(3),
    "completed_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "event_content_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "events_slug_key" ON "events"("slug");

-- CreateIndex
CREATE INDEX "event_members_user_id_idx" ON "event_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "event_members_event_id_user_id_key" ON "event_members"("event_id", "user_id");

-- CreateIndex
CREATE INDEX "event_content_items_event_id_date_idx" ON "event_content_items"("event_id", "date");

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_members" ADD CONSTRAINT "event_members_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_members" ADD CONSTRAINT "event_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_content_items" ADD CONSTRAINT "event_content_items_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_content_items" ADD CONSTRAINT "event_content_items_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "event_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_content_items" ADD CONSTRAINT "event_content_items_completed_by_fkey" FOREIGN KEY ("completed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Seed the EVENT_MEMBER system role + the two Events permission keys
-- (mirrors lib/permissions.ts). Idempotent, same guarded pattern as every
-- prior role/permission-seeding migration.
INSERT INTO "roles" ("id", "name", "description", "is_system", "updated_at")
SELECT gen_random_uuid()::text, 'EVENT_MEMBER',
  'Works on an event: ticks off content-calendar days and writes scripts / poster text for events they belong to.',
  true, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "roles" WHERE "name" = 'EVENT_MEMBER');

INSERT INTO "permissions" ("id", "key", "description", "category")
SELECT gen_random_uuid()::text, v.key, v.description, v.category
FROM (VALUES
  ('event.manage', 'Create events, set branding, manage the team and the content calendar', 'Events'),
  ('event.content.own', 'Work on the content calendar of events you belong to', 'Events')
) AS v(key, description, category)
WHERE NOT EXISTS (SELECT 1 FROM "permissions" p WHERE p.key = v.key);

INSERT INTO "role_permissions" ("id", "role_id", "permission_id")
SELECT gen_random_uuid()::text, r.id, p.id
FROM "roles" r
JOIN "permissions" p ON
  (r.name = 'ADMIN' AND p.key = 'event.manage') OR
  (r.name = 'EVENT_MEMBER' AND p.key = 'event.content.own')
WHERE r.is_system = true
  AND NOT EXISTS (
    SELECT 1 FROM "role_permissions" rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );
