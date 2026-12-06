-- Creates one ADMIN login for the system owner in production:
-- username "sams.admin". The password is a random temporary one (only its
-- argon2id hash is stored here) and must be changed at first sign-in.
-- Idempotent: skipped entirely if the username already exists, so an
-- existing account is never touched.
INSERT INTO "users" ("id","username","email","password_hash","full_name","is_active","must_change_password","created_at","updated_at")
SELECT '7121ff8c-93fc-50a3-bcae-9b6348f73b3c', 'sams.admin', NULL, '$argon2id$v=19$m=65536,t=3,p=4$FkG3KGRyyj54YJ0W++uWhQ$eHFlHCUIsijnEK5xfrJVP85Rb81zjRECgO8uX2gLgVA', 'System Administrator', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "users" WHERE lower("username") = 'sams.admin');

INSERT INTO "user_roles" ("id","user_id","role_id")
SELECT '06f425c4-bbf8-5344-90a7-f66ef97e462a', '7121ff8c-93fc-50a3-bcae-9b6348f73b3c', r.id FROM "roles" r
WHERE r.name = 'ADMIN'
  AND EXISTS (SELECT 1 FROM "users" WHERE "id" = '7121ff8c-93fc-50a3-bcae-9b6348f73b3c')
  AND NOT EXISTS (SELECT 1 FROM "user_roles" WHERE "user_id" = '7121ff8c-93fc-50a3-bcae-9b6348f73b3c' AND "role_id" = r.id);
