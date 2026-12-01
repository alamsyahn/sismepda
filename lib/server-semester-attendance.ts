import type { PrismaClient } from "@/app/generated/prisma/client"
import { prisma } from "@/lib/prisma"
import { ApiError } from "@/lib/api-errors"
import type { ClassScope } from "@/lib/rbac-class-access"
import { periodView, resolveAttendancePeriod } from "@/lib/server-academic-period"
import { buildSemesterAttendance } from "@/lib/semester-attendance"
import { eachSchoolDate, fromNullablePrismaDate, fromPrismaDate, requireSchoolDate, toPrismaDate, todayInSchoolTimeZone } from "@/lib/school-date"
import { holidayNameFor, isWeekdayIndex } from "@/lib/holiday-rules"

export async function readSemesterExportOptions(scope: ClassScope) {
  const [classes, periods] = await Promise.all([
    prisma.schoolClass.findMany({ where: scope.where, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.academicPeriod.findMany({ where: { status: { in: ["ACTIVE", "ARCHIVED"] } }, orderBy: { start: "desc" } }),
  ])
  return { classes, periods: periods.map(periodView) }
}

export async function readSemesterAttendance(scope: ClassScope, classId: string, periodId: string, db: PrismaClient = prisma, now = new Date()) {
  if (!classId || !periodId || periodId === "all") throw new ApiError(400, "Pilih kelas dan satu periode semester")
  return db.$transaction(async tx => {
    const period = await resolveAttendancePeriod(periodId, tx)
    if (!period) throw new ApiError(409, "Daftarkan dan aktifkan periode akademik terlebih dahulu")
    const dateRange = { gte: toPrismaDate(requireSchoolDate(period.start)), lte: toPrismaDate(requireSchoolDate(period.end)) }
    const schoolClass = await tx.schoolClass.findFirst({ where: { id: classId, ...scope.where }, select: {
      name: true, homeroomUser: { select: { name: true } },
      students: { where: { OR: [{ active: true }, { attendances: { some: { attendanceDay: { classId, date: dateRange } } } }] }, select: { id: true, nis: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] },
      attendanceDays: { where: { date: dateRange }, select: { date: true, attendances: { select: { studentId: true, status: true, note: true } } } },
    } })
    if (!schoolClass) throw new ApiError(404, "Kelas tidak ditemukan atau tidak dapat diakses")
    const [setting, holidayRows] = await Promise.all([
      tx.schoolSetting.findUnique({ where: { id: "default" }, select: { schoolName: true, timeZone: true } }),
      tx.schoolHoliday.findMany({ orderBy: { date: "asc" } }),
    ])
    const rules = holidayRows.map(row => ({ ...row, date: fromNullablePrismaDate(row.date), startDate: fromNullablePrismaDate(row.startDate), endDate: fromNullablePrismaDate(row.endDate), weekday: isWeekdayIndex(row.weekday) ? row.weekday : null }))
    const input = {
      schoolName: setting?.schoolName ?? "Sekolah", schoolClass: { name: schoolClass.name, homeroom: schoolClass.homeroomUser?.name ?? "Belum ditentukan" }, period,
      today: todayInSchoolTimeZone(now, setting?.timeZone ?? "Asia/Jakarta"), students: schoolClass.students,
      records: schoolClass.attendanceDays.flatMap(day => day.attendances.map(record => ({ ...record, date: fromPrismaDate(day.date) }))),
      submittedDates: schoolClass.attendanceDays.map(day => fromPrismaDate(day.date)), holidays: new Map<string, string>(),
    }
    const dates = eachSchoolDate(requireSchoolDate(period.start), requireSchoolDate(period.end), { maxDays: 200 })
    for (const date of dates) { const name = holidayNameFor(date, rules); if (name !== null) input.holidays.set(date, name) }
    return buildSemesterAttendance(input)
  }, { isolationLevel: "RepeatableRead", timeout: 20000 })
}
