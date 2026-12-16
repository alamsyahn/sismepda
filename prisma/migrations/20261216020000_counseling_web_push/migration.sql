BEGIN;

CREATE TABLE "CounselingPushSubscription" (
  "id" UUID NOT NULL,
  "userId" TEXT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "authHash" TEXT NOT NULL,
  "credentialVersion" INTEGER NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "pendingAt" TIMESTAMPTZ(3),
  "generation" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "CounselingPushSubscription_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CounselingPushSubscription_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CounselingPushSubscription_endpoint_key" ON "CounselingPushSubscription"("endpoint");
CREATE INDEX "CounselingPushSubscription_userId_idx" ON "CounselingPushSubscription"("userId");
CREATE INDEX "CounselingPushSubscription_expiresAt_idx" ON "CounselingPushSubscription"("expiresAt");
CREATE INDEX "CounselingPushSubscription_nextAttemptAt_idx" ON "CounselingPushSubscription"("nextAttemptAt");

-- This signal commits with the new student message, including legacy writes.
-- Each device gets at most one pending signal. No message data is copied.
CREATE FUNCTION "counseling_queue_web_push"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."fromSender" THEN
    EXECUTE format(
      'UPDATE %I."CounselingPushSubscription"
       SET "pendingAt" = statement_timestamp(),
           "generation" = "generation" + 1,
           "attempts" = 0,
           "nextAttemptAt" = CASE WHEN "pendingAt" IS NULL THEN statement_timestamp() ELSE "nextAttemptAt" END
       WHERE "userId" <> $1 AND "expiresAt" > statement_timestamp()',
      TG_TABLE_SCHEMA
    ) USING NEW."authorId";
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER "CounselingMessage_queueWebPush" AFTER INSERT ON "CounselingMessage"
  FOR EACH ROW EXECUTE FUNCTION "counseling_queue_web_push"();
CREATE TRIGGER "AnonymousCounselingMessage_queueWebPush" AFTER INSERT ON "AnonymousCounselingMessage"
  FOR EACH ROW EXECUTE FUNCTION "counseling_queue_web_push"();

COMMIT;
