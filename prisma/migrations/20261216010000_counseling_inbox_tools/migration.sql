BEGIN;

ALTER TABLE "CounselingConversation"
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD COLUMN "staffAlias" VARCHAR(60),
  ADD COLUMN "staffAliasVersion" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "CounselingMessage" ADD COLUMN "deletedAt" TIMESTAMP(3);
ALTER TABLE "AnonymousCounselingMessage" ADD COLUMN "deletedAt" TIMESTAMP(3);

COMMIT;
