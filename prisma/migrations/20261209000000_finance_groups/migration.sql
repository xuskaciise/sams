-- Finance: group contributions (lecturer creates group + leader student,
-- leader records payments) and its two permission keys.

CREATE TYPE "FinanceCollectionStatus" AS ENUM ('OPEN', 'CLOSED');
CREATE TYPE "FinancePaymentMethod" AS ENUM ('CASH', 'EVC_PLUS', 'ZAAD', 'EDAHAB', 'BANK', 'OTHER');

CREATE TABLE "finance_groups" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "leader_student_id" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "finance_groups_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "finance_group_members" (
    "id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "finance_group_members_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "finance_collections" (
    "id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "purpose" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "due_date" TIMESTAMP(3),
    "status" "FinanceCollectionStatus" NOT NULL DEFAULT 'OPEN',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "finance_collections_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "finance_payments" (
    "id" TEXT NOT NULL,
    "collection_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "method" "FinancePaymentMethod" NOT NULL DEFAULT 'CASH',
    "reference" TEXT,
    "note" TEXT,
    "paid_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recorded_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "finance_payments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "finance_groups_class_id_name_key" ON "finance_groups"("class_id", "name");
CREATE INDEX "finance_groups_created_by_idx" ON "finance_groups"("created_by");
CREATE INDEX "finance_groups_leader_student_id_idx" ON "finance_groups"("leader_student_id");
CREATE UNIQUE INDEX "finance_group_members_group_id_student_id_key" ON "finance_group_members"("group_id", "student_id");
CREATE INDEX "finance_group_members_student_id_idx" ON "finance_group_members"("student_id");
CREATE INDEX "finance_collections_group_id_idx" ON "finance_collections"("group_id");
CREATE INDEX "finance_payments_collection_id_student_id_idx" ON "finance_payments"("collection_id", "student_id");

ALTER TABLE "finance_groups" ADD CONSTRAINT "finance_groups_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance_groups" ADD CONSTRAINT "finance_groups_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance_groups" ADD CONSTRAINT "finance_groups_leader_student_id_fkey" FOREIGN KEY ("leader_student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance_group_members" ADD CONSTRAINT "finance_group_members_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "finance_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "finance_group_members" ADD CONSTRAINT "finance_group_members_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance_collections" ADD CONSTRAINT "finance_collections_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "finance_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "finance_collections" ADD CONSTRAINT "finance_collections_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance_payments" ADD CONSTRAINT "finance_payments_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "finance_collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "finance_payments" ADD CONSTRAINT "finance_payments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance_payments" ADD CONSTRAINT "finance_payments_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Permissions: finance.groups.manage -> LECTURER; finance.leader -> STUDENT.
INSERT INTO "permissions" ("id", "key", "description", "category")
SELECT gen_random_uuid()::text, 'finance.groups.manage',
  'Create finance (contribution) groups for own classes and choose each group''s leader',
  'Finance'
WHERE NOT EXISTS (SELECT 1 FROM "permissions" WHERE "key" = 'finance.groups.manage');

INSERT INTO "permissions" ("id", "key", "description", "category")
SELECT gen_random_uuid()::text, 'finance.leader',
  'Lead a finance group: manage its members and record payments (own groups only)',
  'Finance'
WHERE NOT EXISTS (SELECT 1 FROM "permissions" WHERE "key" = 'finance.leader');

INSERT INTO "role_permissions" ("id", "role_id", "permission_id")
SELECT gen_random_uuid()::text, r.id, p.id
FROM "roles" r
JOIN "permissions" p ON p.key = 'finance.groups.manage'
WHERE r.name = 'LECTURER' AND r.is_system = true
  AND NOT EXISTS (SELECT 1 FROM "role_permissions" rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);

INSERT INTO "role_permissions" ("id", "role_id", "permission_id")
SELECT gen_random_uuid()::text, r.id, p.id
FROM "roles" r
JOIN "permissions" p ON p.key = 'finance.leader'
WHERE r.name = 'STUDENT' AND r.is_system = true
  AND NOT EXISTS (SELECT 1 FROM "role_permissions" rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);
