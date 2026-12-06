-- Adds the FECT Commerce Expo 2027 team (5 people) in production. Each
-- gets an event-only login (EVENT_MEMBER role — sees only My Events):
-- username below, password "123" (argon2id hash), forced to change it at
-- first sign-in. No phone numbers were given, so logins are name-based.
-- Guards: only runs for the event created by 20261206030000 (fixed id);
-- a person whose username already exists is SKIPPED entirely (an existing
-- account is never modified or linked); every insert is idempotent.

-- Eng Amoore — Video Editor & Graphic Designer (login: amoore)
INSERT INTO "users" ("id","username","email","password_hash","full_name","is_active","must_change_password","created_at","updated_at")
SELECT 'a642676a-6262-5dc0-80fc-e260335788e0', 'amoore', NULL, '$argon2id$v=19$m=65536,t=3,p=4$SfS1oUjHZykIjFD1yUEvBA$lGCm0aVQZCM8q9lbQx6ZBCyevzUbV0PJhBhLNZ1LZjY', 'Eng Amoore', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "events" WHERE "id" = '2778d900-6607-55ac-8c04-5bc4f94694a0' AND "deleted_at" IS NULL)
  AND NOT EXISTS (SELECT 1 FROM "users" WHERE lower("username") = 'amoore');
INSERT INTO "user_roles" ("id","user_id","role_id")
SELECT '99dabb98-1f7b-5f9c-b794-e1ac76f19534', 'a642676a-6262-5dc0-80fc-e260335788e0', ro.id FROM "roles" ro
WHERE ro.name = 'EVENT_MEMBER'
  AND EXISTS (SELECT 1 FROM "users" WHERE "id" = 'a642676a-6262-5dc0-80fc-e260335788e0')
  AND NOT EXISTS (SELECT 1 FROM "user_roles" WHERE "user_id" = 'a642676a-6262-5dc0-80fc-e260335788e0' AND "role_id" = ro.id);
INSERT INTO "event_members" ("id","event_id","user_id","title","phone_number","created_at")
SELECT '275bf135-de21-504c-a708-b387fe4c2845', '2778d900-6607-55ac-8c04-5bc4f94694a0', 'a642676a-6262-5dc0-80fc-e260335788e0', 'Video Editor & Graphic Designer', NULL, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "users" WHERE "id" = 'a642676a-6262-5dc0-80fc-e260335788e0')
  AND NOT EXISTS (SELECT 1 FROM "event_members" WHERE "event_id" = '2778d900-6607-55ac-8c04-5bc4f94694a0' AND "user_id" = 'a642676a-6262-5dc0-80fc-e260335788e0');

-- Axsan Boy — Video Editor (login: axsan)
INSERT INTO "users" ("id","username","email","password_hash","full_name","is_active","must_change_password","created_at","updated_at")
SELECT '4e9a9cc7-4735-5395-9d0a-b17516cb71b0', 'axsan', NULL, '$argon2id$v=19$m=65536,t=3,p=4$s+zDnnJJH8u5saRoWwOlOg$hiPrhASE+wk2Klb5YFzJ9b6xTx71H3Nk3Ba0ziDtQ7o', 'Axsan Boy', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "events" WHERE "id" = '2778d900-6607-55ac-8c04-5bc4f94694a0' AND "deleted_at" IS NULL)
  AND NOT EXISTS (SELECT 1 FROM "users" WHERE lower("username") = 'axsan');
INSERT INTO "user_roles" ("id","user_id","role_id")
SELECT 'ee6d3ece-6f40-5aa4-86b6-dbf445ff21cc', '4e9a9cc7-4735-5395-9d0a-b17516cb71b0', ro.id FROM "roles" ro
WHERE ro.name = 'EVENT_MEMBER'
  AND EXISTS (SELECT 1 FROM "users" WHERE "id" = '4e9a9cc7-4735-5395-9d0a-b17516cb71b0')
  AND NOT EXISTS (SELECT 1 FROM "user_roles" WHERE "user_id" = '4e9a9cc7-4735-5395-9d0a-b17516cb71b0' AND "role_id" = ro.id);
INSERT INTO "event_members" ("id","event_id","user_id","title","phone_number","created_at")
SELECT 'ca1395ef-ce99-51b6-8484-a99e1d7badab', '2778d900-6607-55ac-8c04-5bc4f94694a0', '4e9a9cc7-4735-5395-9d0a-b17516cb71b0', 'Video Editor', NULL, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "users" WHERE "id" = '4e9a9cc7-4735-5395-9d0a-b17516cb71b0')
  AND NOT EXISTS (SELECT 1 FROM "event_members" WHERE "event_id" = '2778d900-6607-55ac-8c04-5bc4f94694a0' AND "user_id" = '4e9a9cc7-4735-5395-9d0a-b17516cb71b0');

-- Abdifitah — TikTok Creative (login: abdifitah)
INSERT INTO "users" ("id","username","email","password_hash","full_name","is_active","must_change_password","created_at","updated_at")
SELECT '96af01b2-1bcc-532c-86d8-649acd880425', 'abdifitah', NULL, '$argon2id$v=19$m=65536,t=3,p=4$gJfXQWzXoARVMRjv+4Y0Mg$dJQJ7w+XdHIPCUtPIgmp0BQREIYrclnxnoSvobxSi7M', 'Abdifitah', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "events" WHERE "id" = '2778d900-6607-55ac-8c04-5bc4f94694a0' AND "deleted_at" IS NULL)
  AND NOT EXISTS (SELECT 1 FROM "users" WHERE lower("username") = 'abdifitah');
INSERT INTO "user_roles" ("id","user_id","role_id")
SELECT '1420d131-5b6b-53d0-95f4-492609c9f32b', '96af01b2-1bcc-532c-86d8-649acd880425', ro.id FROM "roles" ro
WHERE ro.name = 'EVENT_MEMBER'
  AND EXISTS (SELECT 1 FROM "users" WHERE "id" = '96af01b2-1bcc-532c-86d8-649acd880425')
  AND NOT EXISTS (SELECT 1 FROM "user_roles" WHERE "user_id" = '96af01b2-1bcc-532c-86d8-649acd880425' AND "role_id" = ro.id);
INSERT INTO "event_members" ("id","event_id","user_id","title","phone_number","created_at")
SELECT '845e6cfd-376a-5c9c-b21d-4d62a05599ee', '2778d900-6607-55ac-8c04-5bc4f94694a0', '96af01b2-1bcc-532c-86d8-649acd880425', 'TikTok Creative', NULL, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "users" WHERE "id" = '96af01b2-1bcc-532c-86d8-649acd880425')
  AND NOT EXISTS (SELECT 1 FROM "event_members" WHERE "event_id" = '2778d900-6607-55ac-8c04-5bc4f94694a0' AND "user_id" = '96af01b2-1bcc-532c-86d8-649acd880425');

-- Eng Amir — Media Coordinator (login: amir)
INSERT INTO "users" ("id","username","email","password_hash","full_name","is_active","must_change_password","created_at","updated_at")
SELECT 'ba32a3ac-b7d9-5f92-b300-6552787a7863', 'amir', NULL, '$argon2id$v=19$m=65536,t=3,p=4$uU4DoI/s20oRZN4VElRFdA$yHesc7hkxQRQ8+J4Tf44TZfIvddBXgdv6HecUGSDjZE', 'Eng Amir', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "events" WHERE "id" = '2778d900-6607-55ac-8c04-5bc4f94694a0' AND "deleted_at" IS NULL)
  AND NOT EXISTS (SELECT 1 FROM "users" WHERE lower("username") = 'amir');
INSERT INTO "user_roles" ("id","user_id","role_id")
SELECT 'c808a107-17e2-5b91-80b4-9ef1f30ce66a', 'ba32a3ac-b7d9-5f92-b300-6552787a7863', ro.id FROM "roles" ro
WHERE ro.name = 'EVENT_MEMBER'
  AND EXISTS (SELECT 1 FROM "users" WHERE "id" = 'ba32a3ac-b7d9-5f92-b300-6552787a7863')
  AND NOT EXISTS (SELECT 1 FROM "user_roles" WHERE "user_id" = 'ba32a3ac-b7d9-5f92-b300-6552787a7863' AND "role_id" = ro.id);
INSERT INTO "event_members" ("id","event_id","user_id","title","phone_number","created_at")
SELECT 'b46d75f4-f336-51bc-8c2e-4d9f09a48599', '2778d900-6607-55ac-8c04-5bc4f94694a0', 'ba32a3ac-b7d9-5f92-b300-6552787a7863', 'Media Coordinator', NULL, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "users" WHERE "id" = 'ba32a3ac-b7d9-5f92-b300-6552787a7863')
  AND NOT EXISTS (SELECT 1 FROM "event_members" WHERE "event_id" = '2778d900-6607-55ac-8c04-5bc4f94694a0' AND "user_id" = 'ba32a3ac-b7d9-5f92-b300-6552787a7863');

-- Eng. Casanyo — Program Coordinator (login: casanyo)
INSERT INTO "users" ("id","username","email","password_hash","full_name","is_active","must_change_password","created_at","updated_at")
SELECT '03e614d1-5b47-5c8a-841c-79ef914afcc5', 'casanyo', NULL, '$argon2id$v=19$m=65536,t=3,p=4$/RJXVRJKrmsRAYKHfju1Ug$Z+xCOaKD8ZLcx5xyFW/29nOULeAl0Pn23MlxMvVKyS0', 'Eng. Casanyo', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "events" WHERE "id" = '2778d900-6607-55ac-8c04-5bc4f94694a0' AND "deleted_at" IS NULL)
  AND NOT EXISTS (SELECT 1 FROM "users" WHERE lower("username") = 'casanyo');
INSERT INTO "user_roles" ("id","user_id","role_id")
SELECT '8879009d-ba4c-5ebe-9252-a9f2af37378d', '03e614d1-5b47-5c8a-841c-79ef914afcc5', ro.id FROM "roles" ro
WHERE ro.name = 'EVENT_MEMBER'
  AND EXISTS (SELECT 1 FROM "users" WHERE "id" = '03e614d1-5b47-5c8a-841c-79ef914afcc5')
  AND NOT EXISTS (SELECT 1 FROM "user_roles" WHERE "user_id" = '03e614d1-5b47-5c8a-841c-79ef914afcc5' AND "role_id" = ro.id);
INSERT INTO "event_members" ("id","event_id","user_id","title","phone_number","created_at")
SELECT '8947cf4c-7dfb-5d46-9b0e-1be747428e31', '2778d900-6607-55ac-8c04-5bc4f94694a0', '03e614d1-5b47-5c8a-841c-79ef914afcc5', 'Program Coordinator', NULL, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "users" WHERE "id" = '03e614d1-5b47-5c8a-841c-79ef914afcc5')
  AND NOT EXISTS (SELECT 1 FROM "event_members" WHERE "event_id" = '2778d900-6607-55ac-8c04-5bc4f94694a0' AND "user_id" = '03e614d1-5b47-5c8a-841c-79ef914afcc5');
