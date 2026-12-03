-- System administrators already reach known permissions through the existing
-- RBAC bypass. Other roles may be granted this permission explicitly.
INSERT INTO "Permission" ("id", "key", "resource", "action", "label", "module", "createdAt", "updatedAt")
VALUES ('perm:euks.magazines.manage', 'euks.magazines.manage', 'euks.magazines', 'manage', 'Kelola E-Magazine SIPINTAR', 'euks', NOW(), NOW());
