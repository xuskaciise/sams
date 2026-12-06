-- AlterEnum
ALTER TYPE "EventWorkType" ADD VALUE 'CAROUSEL';

-- CreateTable
CREATE TABLE "event_deliverables" (
    "id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "type" "EventWorkType" NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "platforms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "assignee_id" TEXT,
    "note" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "done_at" TIMESTAMP(3),
    "done_by" TEXT,
    "done_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_deliverables_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "event_deliverables_item_id_idx" ON "event_deliverables"("item_id");

-- CreateIndex
CREATE INDEX "event_deliverables_assignee_id_idx" ON "event_deliverables"("assignee_id");

-- AddForeignKey
ALTER TABLE "event_deliverables" ADD CONSTRAINT "event_deliverables_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "event_content_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_deliverables" ADD CONSTRAINT "event_deliverables_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "event_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_deliverables" ADD CONSTRAINT "event_deliverables_done_by_fkey" FOREIGN KEY ("done_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

