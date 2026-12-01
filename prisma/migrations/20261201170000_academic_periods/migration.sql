CREATE TABLE "AcademicPeriod" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "academicYear" TEXT NOT NULL,
  "semester" TEXT NOT NULL,
  "start" DATE NOT NULL,
  "end" DATE NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AcademicPeriod_dates_check" CHECK ("start" <= "end"),
  CONSTRAINT "AcademicPeriod_semester_check" CHECK ("semester" IN ('Ganjil', 'Genap')),
  CONSTRAINT "AcademicPeriod_status_check" CHECK ("status" IN ('DRAFT', 'ACTIVE', 'ARCHIVED'))
);
CREATE UNIQUE INDEX "AcademicPeriod_academicYear_semester_key" ON "AcademicPeriod"("academicYear", "semester");
CREATE UNIQUE INDEX "AcademicPeriod_one_active" ON "AcademicPeriod"("status") WHERE "status" = 'ACTIVE';
CREATE INDEX "AcademicPeriod_start_end_idx" ON "AcademicPeriod"("start", "end");
CREATE TABLE "AcademicPeriodTransition" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "periodId" TEXT NOT NULL REFERENCES "AcademicPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorId" TEXT NOT NULL,
  "actorName" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "snapshot" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AcademicPeriodTransition_periodId_createdAt_idx" ON "AcademicPeriodTransition"("periodId", "createdAt");
