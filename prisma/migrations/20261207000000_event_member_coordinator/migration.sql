-- Event team coordinators (see the team report). Existing members whose
-- title says coordinator ("Coordinator", or the common "Cordinator"
-- spelling) become coordinators.
ALTER TABLE "event_members" ADD COLUMN "is_coordinator" BOOLEAN NOT NULL DEFAULT false;

UPDATE "event_members" SET "is_coordinator" = true
WHERE "title" ~* 'co-?o?rdinat';
