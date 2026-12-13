-- CreateEnum
CREATE TYPE "AnnouncementCategory" AS ENUM ('school', 'osis', 'library');

-- CreateTable
CREATE TABLE "Announcement" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "draftId" TEXT,
    "publishedId" TEXT,
    "publishedVersion" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnnouncementRevision" (
    "id" TEXT NOT NULL,
    "announcementId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "category" "AnnouncementCategory" NOT NULL,
    "important" BOOLEAN NOT NULL DEFAULT false,
    "allClasses" BOOLEAN NOT NULL,
    "attachmentKey" TEXT,
    "attachmentName" TEXT,
    "attachmentSize" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnnouncementRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnnouncementTarget" (
    "revisionId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,

    CONSTRAINT "AnnouncementTarget_pkey" PRIMARY KEY ("revisionId","classId")
);

-- CreateTable
CREATE TABLE "AnnouncementStudentState" (
    "announcementId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "readVersion" INTEGER NOT NULL DEFAULT 0,
    "reaction" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AnnouncementStudentState_pkey" PRIMARY KEY ("announcementId","studentId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Announcement_draftId_key" ON "Announcement"("draftId");

-- CreateIndex
CREATE UNIQUE INDEX "Announcement_publishedId_key" ON "Announcement"("publishedId");

-- CreateIndex
CREATE INDEX "Announcement_deletedAt_updatedAt_idx" ON "Announcement"("deletedAt", "updatedAt");

-- CreateIndex
CREATE INDEX "Announcement_deletedAt_publishedAt_idx" ON "Announcement"("deletedAt", "publishedAt");

-- CreateIndex
CREATE INDEX "AnnouncementRevision_announcementId_idx" ON "AnnouncementRevision"("announcementId");

-- CreateIndex
CREATE INDEX "AnnouncementTarget_classId_idx" ON "AnnouncementTarget"("classId");

-- CreateIndex
CREATE INDEX "AnnouncementStudentState_studentId_idx" ON "AnnouncementStudentState"("studentId");

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "AnnouncementRevision"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Announcement" ADD CONSTRAINT "Announcement_publishedId_fkey" FOREIGN KEY ("publishedId") REFERENCES "AnnouncementRevision"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementRevision" ADD CONSTRAINT "AnnouncementRevision_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "Announcement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementTarget" ADD CONSTRAINT "AnnouncementTarget_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "AnnouncementRevision"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementTarget" ADD CONSTRAINT "AnnouncementTarget_classId_fkey" FOREIGN KEY ("classId") REFERENCES "SchoolClass"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementStudentState" ADD CONSTRAINT "AnnouncementStudentState_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "Announcement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnnouncementStudentState" ADD CONSTRAINT "AnnouncementStudentState_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AnnouncementRevision" ADD CONSTRAINT "AnnouncementRevision_attachment_check"
CHECK (("attachmentKey" IS NULL AND "attachmentName" IS NULL AND "attachmentSize" IS NULL)
    OR ("attachmentKey" IS NOT NULL AND "attachmentName" IS NOT NULL AND "attachmentSize" IS NOT NULL
        AND "attachmentSize" BETWEEN 1 AND 10485760));

ALTER TABLE "AnnouncementStudentState" ADD CONSTRAINT "AnnouncementStudentState_reaction_check"
CHECK ("reaction" IS NULL OR "reaction" IN ('like', 'love', 'clap', 'celebrate', 'thanks'));

INSERT INTO "Permission" ("id", "key", "resource", "action", "scope", "label", "module", "updatedAt")
SELECT 'announcements-' || action || '-' || scope, 'announcements.' || action || '.' || scope, 'announcements',
       action, scope, label || CASE scope WHEN 'all' THEN ' di seluruh sekolah' ELSE ' di kelas binaan' END,
       'school', CURRENT_TIMESTAMP
FROM (VALUES ('read', 'Lihat pengumuman'), ('create', 'Tambah pengumuman'), ('update', 'Edit pengumuman'),
             ('publish', 'Terbitkan pengumuman'), ('delete', 'Hapus pengumuman')) actions(action, label)
CROSS JOIN (VALUES ('all'), ('assigned_classes')) scopes(scope)
ON CONFLICT ("key") DO NOTHING;
