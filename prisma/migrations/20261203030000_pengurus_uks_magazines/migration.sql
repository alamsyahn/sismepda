BEGIN;
-- Apply the requested grant to the existing role, retaining its other grants.
WITH granted AS (
  INSERT INTO "RolePermission" ("roleId", "permissionId")
  SELECT role."id", permission."id"
  FROM "RbacRole" role
  CROSS JOIN "Permission" permission
  WHERE role."key" = 'pengurus_uks'
    AND permission."key" IN ('euks.content.read', 'euks.magazines.manage')
  ON CONFLICT DO NOTHING
  RETURNING "roleId"
)
UPDATE "RbacRole"
SET "version" = "version" + 1, "updatedAt" = NOW()
WHERE "id" IN (SELECT "roleId" FROM granted);
COMMIT;
