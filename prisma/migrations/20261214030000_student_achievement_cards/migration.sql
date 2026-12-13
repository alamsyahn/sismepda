-- AlterTable
ALTER TABLE "KsEvidence" ADD COLUMN     "studentPhoto" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "KsAchievementStudentMessage" (
    "achievementId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "body" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KsAchievementStudentMessage_pkey" PRIMARY KEY ("achievementId","studentId")
);

-- CreateIndex
CREATE INDEX "KsAchievementStudentMessage_studentId_idx" ON "KsAchievementStudentMessage"("studentId");

-- CreateIndex
CREATE INDEX "KsParticipant_studentId_idx" ON "KsParticipant"("studentId");

-- AddForeignKey
ALTER TABLE "KsAchievementStudentMessage" ADD CONSTRAINT "KsAchievementStudentMessage_achievementId_fkey" FOREIGN KEY ("achievementId") REFERENCES "KsAchievement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KsAchievementStudentMessage" ADD CONSTRAINT "KsAchievementStudentMessage_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "KsEvidence_one_student_photo_per_achievement"
ON "KsEvidence"("achievementId") WHERE "studentPhoto";

ALTER TABLE "KsEvidence" ADD CONSTRAINT "KsEvidence_student_photo_mime_check"
CHECK (NOT "studentPhoto" OR "mimeType" IN ('image/jpeg', 'image/png', 'image/webp'));

ALTER TABLE "KsAchievementStudentMessage" ADD CONSTRAINT "KsAchievementStudentMessage_body_length_check"
CHECK ("body" IS NULL OR char_length("body") BETWEEN 1 AND 300);
