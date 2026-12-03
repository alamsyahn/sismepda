BEGIN;
CREATE TABLE "EuksMagazine" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceUrl" TEXT,
  "published" BOOLEAN NOT NULL DEFAULT false,
  "deleted" BOOLEAN NOT NULL DEFAULT false,
  "pdf" BYTEA,
  "pdfName" TEXT,
  "cover" BYTEA,
  "coverType" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EuksMagazine_source" CHECK ("sourceType" IN ('heyzine', 'drive', 'pdf')),
  CONSTRAINT "EuksMagazine_version" CHECK ("version" > 0)
);
CREATE INDEX "EuksMagazine_published_deleted_createdAt_id_idx" ON "EuksMagazine"("published", "deleted", "createdAt", "id");
COMMIT;
