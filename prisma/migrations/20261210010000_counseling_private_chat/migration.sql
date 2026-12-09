BEGIN;
-- AlterTable
ALTER TABLE "CounselingMessage" ADD COLUMN     "conversationId" UUID,
ADD COLUMN     "editedAt" TIMESTAMP(3),
ADD COLUMN     "fingerprint" TEXT,
ADD COLUMN     "readByCounselor" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "withdrawnAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AnonymousCounselingMessage" ADD COLUMN     "conversationId" UUID,
ADD COLUMN     "editedAt" TIMESTAMP(3),
ADD COLUMN     "fingerprint" TEXT,
ADD COLUMN     "readByCounselor" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "withdrawnAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "CounselingConversation" (
    "id" UUID NOT NULL,
    "ownerId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "anonymous" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CounselingConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CounselingAttachment" (
    "id" UUID NOT NULL,
    "namedMessageId" TEXT,
    "anonymousMessageId" TEXT,
    "kind" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "content" BYTEA NOT NULL,

    CONSTRAINT "CounselingAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CounselingHiddenMessage" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "namedMessageId" TEXT,
    "anonymousMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CounselingHiddenMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CounselingRevision" (
    "id" UUID NOT NULL,
    "actorId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "namedMessageId" TEXT,
    "anonymousMessageId" TEXT,
    "version" INTEGER NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CounselingRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentGuardianAccount" (
    "userId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentGuardianAccount_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "CounselingConversation_ownerId_createdAt_id_idx" ON "CounselingConversation"("ownerId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CounselingConversation_ownerId_requestId_key" ON "CounselingConversation"("ownerId", "requestId");

-- CreateIndex
CREATE INDEX "CounselingAttachment_namedMessageId_idx" ON "CounselingAttachment"("namedMessageId");

-- CreateIndex
CREATE INDEX "CounselingAttachment_anonymousMessageId_idx" ON "CounselingAttachment"("anonymousMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "CounselingHiddenMessage_userId_namedMessageId_key" ON "CounselingHiddenMessage"("userId", "namedMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "CounselingHiddenMessage_userId_anonymousMessageId_key" ON "CounselingHiddenMessage"("userId", "anonymousMessageId");

-- CreateIndex
CREATE INDEX "CounselingRevision_namedMessageId_version_idx" ON "CounselingRevision"("namedMessageId", "version");

-- CreateIndex
CREATE INDEX "CounselingRevision_anonymousMessageId_version_idx" ON "CounselingRevision"("anonymousMessageId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "CounselingRevision_actorId_requestId_key" ON "CounselingRevision"("actorId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "StudentGuardianAccount_studentId_key" ON "StudentGuardianAccount"("studentId");

-- CreateIndex
CREATE INDEX "CounselingMessage_conversationId_createdAt_id_idx" ON "CounselingMessage"("conversationId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "AnonymousCounselingMessage_conversationId_createdAt_id_idx" ON "AnonymousCounselingMessage"("conversationId", "createdAt", "id");

-- AddForeignKey
ALTER TABLE "CounselingMessage" ADD CONSTRAINT "CounselingMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "CounselingConversation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnonymousCounselingMessage" ADD CONSTRAINT "AnonymousCounselingMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "CounselingConversation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounselingConversation" ADD CONSTRAINT "CounselingConversation_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounselingAttachment" ADD CONSTRAINT "CounselingAttachment_namedMessageId_fkey" FOREIGN KEY ("namedMessageId") REFERENCES "CounselingMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounselingAttachment" ADD CONSTRAINT "CounselingAttachment_anonymousMessageId_fkey" FOREIGN KEY ("anonymousMessageId") REFERENCES "AnonymousCounselingMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounselingHiddenMessage" ADD CONSTRAINT "CounselingHiddenMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounselingHiddenMessage" ADD CONSTRAINT "CounselingHiddenMessage_namedMessageId_fkey" FOREIGN KEY ("namedMessageId") REFERENCES "CounselingMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounselingHiddenMessage" ADD CONSTRAINT "CounselingHiddenMessage_anonymousMessageId_fkey" FOREIGN KEY ("anonymousMessageId") REFERENCES "AnonymousCounselingMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounselingRevision" ADD CONSTRAINT "CounselingRevision_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounselingRevision" ADD CONSTRAINT "CounselingRevision_namedMessageId_fkey" FOREIGN KEY ("namedMessageId") REFERENCES "CounselingMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CounselingRevision" ADD CONSTRAINT "CounselingRevision_anonymousMessageId_fkey" FOREIGN KEY ("anonymousMessageId") REFERENCES "AnonymousCounselingMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentGuardianAccount" ADD CONSTRAINT "StudentGuardianAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentGuardianAccount" ADD CONSTRAINT "StudentGuardianAccount_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A legacy thread keeps its original mode. No identity is made public.
INSERT INTO "CounselingConversation" ("id", "ownerId", "requestId", "anonymous", "createdAt")
SELECT gen_random_uuid(), "participantId", 'legacy-named', false, MIN("createdAt")
FROM "CounselingMessage" GROUP BY "participantId"
ON CONFLICT ("ownerId", "requestId") DO NOTHING;
INSERT INTO "CounselingConversation" ("id", "ownerId", "requestId", "anonymous", "createdAt")
SELECT gen_random_uuid(), t."ownerId", 'legacy-anonymous', true, MIN(m."createdAt")
FROM "AnonymousCounselingThread" t JOIN "AnonymousCounselingMessage" m ON m."participantId" = t."id"
GROUP BY t."ownerId"
ON CONFLICT ("ownerId", "requestId") DO NOTHING;
UPDATE "CounselingMessage" m SET "conversationId" = c."id"
FROM "CounselingConversation" c WHERE c."ownerId" = m."participantId" AND c."requestId" = 'legacy-named';
UPDATE "AnonymousCounselingMessage" m SET "conversationId" = c."id"
FROM "AnonymousCounselingThread" t, "CounselingConversation" c
WHERE m."participantId" = t."id" AND c."ownerId" = t."ownerId" AND c."requestId" = 'legacy-anonymous';
-- No prior counselor read receipts exist: keep the conservative unread default.
ALTER TABLE "CounselingAttachment" ADD CONSTRAINT "CounselingAttachment_one_message" CHECK (("namedMessageId" IS NULL) <> ("anonymousMessageId" IS NULL));
ALTER TABLE "CounselingHiddenMessage" ADD CONSTRAINT "CounselingHiddenMessage_one_message" CHECK (("namedMessageId" IS NULL) <> ("anonymousMessageId" IS NULL));
ALTER TABLE "CounselingRevision" ADD CONSTRAINT "CounselingRevision_one_message" CHECK (("namedMessageId" IS NULL) <> ("anonymousMessageId" IS NULL));
-- Catalogue only. Deliberately NO RolePermission insertion.
INSERT INTO "Permission" ("id", "key", "resource", "action", "label", "module", "createdAt", "updatedAt")
VALUES ('perm:euks.counseling.history', 'euks.counseling.history', 'euks.counseling', 'history', 'Baca riwayat versi pesan konseling', 'euks', NOW(), NOW())
ON CONFLICT ("key") DO NOTHING;
-- Old writers can finish a request while the backend is being replaced.
-- Assign their stream before INSERT so no message becomes invisible to v2.
CREATE FUNCTION "counseling_legacy_conversation"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  stream_owner TEXT;
  stream_anonymous BOOLEAN;
  stream_request TEXT;
BEGIN
  IF NEW."conversationId" IS NOT NULL THEN RETURN NEW; END IF;
  stream_anonymous := TG_TABLE_NAME = 'AnonymousCounselingMessage';
  IF stream_anonymous THEN
    EXECUTE format('SELECT "ownerId" FROM %I."AnonymousCounselingThread" WHERE "id" = $1', TG_TABLE_SCHEMA)
      INTO stream_owner USING NEW."participantId";
    stream_request := 'legacy-anonymous';
  ELSE
    stream_owner := NEW."participantId";
    stream_request := 'legacy-named';
  END IF;
  EXECUTE format('INSERT INTO %I."CounselingConversation" ("id", "ownerId", "requestId", "anonymous", "createdAt") VALUES ($1,$2,$3,$4,$5) ON CONFLICT ("ownerId", "requestId") DO UPDATE SET "ownerId" = EXCLUDED."ownerId" RETURNING "id"', TG_TABLE_SCHEMA)
    INTO NEW."conversationId" USING gen_random_uuid(), stream_owner, stream_request, stream_anonymous, NEW."createdAt";
  RETURN NEW;
END;
$$;
CREATE TRIGGER "CounselingMessage_legacy_conversation" BEFORE INSERT ON "CounselingMessage"
  FOR EACH ROW EXECUTE FUNCTION "counseling_legacy_conversation"();
CREATE TRIGGER "AnonymousCounselingMessage_legacy_conversation" BEFORE INSERT ON "AnonymousCounselingMessage"
  FOR EACH ROW EXECUTE FUNCTION "counseling_legacy_conversation"();
COMMIT;
