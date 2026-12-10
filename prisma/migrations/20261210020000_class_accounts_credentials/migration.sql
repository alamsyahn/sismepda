BEGIN;
ALTER TABLE "User"
  ADD COLUMN "credentialVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "passwordChangeRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "temporaryPasswordExpiresAt" TIMESTAMP(3),
  ADD COLUMN "passwordChangedAt" TIMESTAMP(3),
  ADD COLUMN "passwordResetAt" TIMESTAMP(3),
  ADD COLUMN "credentialReviewedAt" TIMESTAMP(3);
INSERT INTO "Permission" ("id","key","resource","action","scope","label","module","updatedAt")
VALUES ('class-accounts-assigned','students.accounts.manage.assigned_classes','students.accounts','manage','assigned_classes','Kelola akun siswa dan wali di kelas wali sendiri','students',CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
INSERT INTO "RolePermission" ("roleId","permissionId")
SELECT r."id",p."id" FROM "RbacRole" r CROSS JOIN "Permission" p
WHERE r."key"='guru' AND p."key"='students.accounts.manage.assigned_classes'
ON CONFLICT DO NOTHING;
UPDATE "RbacRole" SET "version"="version"+1, "updatedAt"=CURRENT_TIMESTAMP WHERE "key"='guru';
-- Existing passwords and accounts are not replaced. Legacy date-of-birth
-- passwords are recognized on successful login and restricted before access.
COMMIT;
