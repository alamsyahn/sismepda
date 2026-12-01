import { createHash } from "node:crypto"
import { Prisma, type PrismaClient } from "@/app/generated/prisma/client"
import { prisma } from "@/lib/prisma"
import { ApiError } from "@/lib/api-errors"
import { recordAuditLog } from "@/lib/audit-log"
import { academicPeriodInput, transitionProblem, type AcademicPeriodView } from "@/lib/academic-period"
import { fromPrismaDate, requireSchoolDate, toPrismaDate, todayInSchoolTimeZone } from "@/lib/school-date"

type Db = Prisma.TransactionClient
type PeriodRow = Awaited<ReturnType<Db["academicPeriod"]["findMany"]>>[number]
export const periodView = (row: PeriodRow): AcademicPeriodView => ({
  id: row.id, academicYear: row.academicYear, semester: row.semester as AcademicPeriodView["semester"],
  start: fromPrismaDate(row.start), end: fromPrismaDate(row.end), status: row.status, version: row.version,
})

export async function readAcademicPeriodOptions(db: Db = prisma) {
  return (await db.academicPeriod.findMany({ where: { status: { in: ["ACTIVE", "ARCHIVED"] } }, orderBy: { start: "desc" } })).map(periodView)
}

export async function readAcademicPeriodAdmin() {
  return prisma.$transaction(async tx => {
    const [rows, setting, history] = await Promise.all([
      tx.academicPeriod.findMany({ orderBy: { start: "desc" } }),
      tx.schoolSetting.findUnique({ where: { id: "default" }, select: { academicYear: true, semester: true, timeZone: true } }),
      tx.academicPeriodTransition.findMany({ orderBy: { createdAt: "desc" }, take: 50, select: { id: true, periodId: true, actorName: true, reason: true, createdAt: true } }),
    ])
    return { periods: rows.map(periodView), setting, history: history.map(row => ({ ...row, createdAt: row.createdAt.toISOString() })), today: todayInSchoolTimeZone(undefined, setting?.timeZone ?? "Asia/Jakarta") }
  }, { isolationLevel: "RepeatableRead" })
}

/** Date filtering never reassigns or rewrites historic attendance. */
export async function resolveAttendancePeriod(value: string | null, db: Db = prisma) {
  if (value === "all") return null
  const period = value && value !== "active"
    ? await db.academicPeriod.findFirst({ where: { id: value, status: { in: ["ACTIVE", "ARCHIVED"] } } })
    : await db.academicPeriod.findFirst({ where: { status: "ACTIVE" } })
  if (value && value !== "active" && !period) throw new ApiError(404, "Periode tidak ditemukan")
  return period ? periodView(period) : null
}

export const attendancePeriodWhere = (period: AcademicPeriodView | null) => period
  ? { date: { gte: toPrismaDate(requireSchoolDate(period.start)), lte: toPrismaDate(requireSchoolDate(period.end)) } } : {}

export async function readAcademicSemesterContext() {
  const period = await prisma.academicPeriod.findFirst({ where: { status: "ACTIVE" } })
  const setting = period ?? await prisma.schoolSetting.findUnique({ where: { id: "default" }, select: { academicYear: true, semester: true } })
  return { setting, start: period ? fromPrismaDate(period.start) : null, end: period ? fromPrismaDate(period.end) : null }
}

export async function lockAcademicPeriod(tx: Db) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('sismepda:academic-period'))`
}

async function readPlan(tx: Db, targetId: string, copyActivities: boolean, now = new Date()) {
  const [target, current, setting, roster, classes, revision, links, statuses] = await Promise.all([
    tx.academicPeriod.findUnique({ where: { id: targetId } }),
    tx.academicPeriod.findFirst({ where: { status: "ACTIVE" } }),
    tx.schoolSetting.findUnique({ where: { id: "default" }, select: { academicYear: true, semester: true, timeZone: true } }),
    tx.student.findMany({ where: { active: true }, orderBy: { id: "asc" }, select: { id: true, name: true, classId: true } }),
    tx.schoolClass.findMany({ orderBy: { id: "asc" }, select: { id: true, name: true, grade: true, homeroomUserId: true } }),
    tx.scheduleRevision.findFirst({ where: { active: true }, include: { entries: { orderBy: { id: "asc" } }, _count: { select: { entries: true } } } }),
    tx.teacherWorkbook.findMany({ orderBy: { id: "asc" }, select: { userId: true, workbookId: true, url: true } }),
    tx.teacherWorkbookItemStatus.findMany({ orderBy: { id: "asc" }, select: { userId: true, workbookItemId: true, status: true, reviewedAt: true, reviewedById: true } }),
  ])
  if (!target || !setting) throw new ApiError(404, "Periode atau pengaturan sekolah tidak ditemukan")
  const today = todayInSchoolTimeZone(now, setting.timeZone)
  const problem = transitionProblem(current ? periodView(current) : null, periodView(target), today, setting)
  const sourceKs = current ? await tx.ksPeriod.findUnique({ where: { year_semester: { year: current.academicYear, semester: current.semester } } }) : null
  const destinationKs = await tx.ksPeriod.findUnique({ where: { year_semester: { year: target.academicYear, semester: target.semester } }, include: { _count: { select: { activities: true, achievements: true } } } })
  const activities = sourceKs && copyActivities ? await tx.ksActivity.findMany({
    where: { periodId: sourceKs.id, active: true }, orderBy: { id: "asc" },
    include: {
      coaches: { where: { user: { active: true } }, orderBy: { userId: "asc" } },
      members: { where: { left: null, student: { active: true } }, orderBy: { id: "asc" }, include: { student: { select: { classId: true } } } },
    },
  }) : []
  const blockers = problem ? [problem] : []
  if (copyActivities && !current) blockers.push("Periode pertama tidak mempunyai program sumber untuk disalin")
  if (copyActivities && destinationKs && (destinationKs._count.activities || destinationKs._count.achievements)) blockers.push("Periode Kesiswaan tujuan sudah berisi data; nonaktifkan pilihan salin untuk mempertahankannya")
  if (copyActivities && destinationKs && (destinationKs.start.getTime() !== target.start.getTime() || destinationKs.end.getTime() !== target.end.getTime()))
    blockers.push(`Tanggal periode Kesiswaan tujuan ${fromPrismaDate(destinationKs.start)}–${fromPrismaDate(destinationKs.end)} berbeda. Sesuaikan persiapan periode atau nonaktifkan salin ekstra`)
  // Existing Kesiswaan periods may use school-specific dates. Never alter them as a side effect.
  const snapshot = JSON.parse(JSON.stringify({ current, target, setting, roster, classes, revision, links, statuses, activities, destinationKs })) as Prisma.InputJsonObject
  const token = createHash("sha256").update(JSON.stringify({ snapshot, copyActivities, today })).digest("hex")
  return { target, current, setting, roster, classes, revision, activities, destinationKs, snapshot, token, blockers,
    summary: { students: roster.length, classes: classes.length, homerooms: classes.filter(c => c.homeroomUserId).length,
      scheduleEntries: revision?._count.entries ?? 0, workbookAssessments: statuses.length, activities: activities.length,
      members: activities.reduce((n, a) => n + a.members.length, 0), newSchoolYear: !!current && current.academicYear !== target.academicYear } }
}

export async function previewAcademicPeriod(targetId: string, copyActivities: boolean, db: PrismaClient = prisma, now = new Date()) {
  return db.$transaction(async tx => {
    const plan = await readPlan(tx, targetId, copyActivities, now)
    return { token: plan.token, blockers: plan.blockers, summary: plan.summary, target: periodView(plan.target), current: plan.current ? periodView(plan.current) : null }
  }, { isolationLevel: "RepeatableRead", timeout: 20000 })
}

export async function saveAcademicPeriod(input: unknown, actor: { id: string; name: string }, options: { id?: string; version?: number; reason: string; historical?: boolean }, db: PrismaClient = prisma) {
  const parsed = academicPeriodInput.safeParse(input)
  if (!parsed.success) throw new ApiError(400, parsed.error.issues[0].message)
  const values = parsed.data
  if (options.reason.trim().length < 5) throw new ApiError(400, "Isi alasan minimal 5 karakter")
  return db.$transaction(async tx => {
    await lockAcademicPeriod(tx)
    const old = options.id ? await tx.academicPeriod.findUnique({ where: { id: options.id } }) : null
    if (options.id && (!old || old.version !== options.version)) throw new ApiError(409, "Periode sudah berubah. Muat ulang daftar")
    if (old && old.status !== "DRAFT") throw new ApiError(409, "Tanggal periode yang sudah aktif/diarsipkan tidak dapat diubah")
    const start = toPrismaDate(requireSchoolDate(values.start)), end = toPrismaDate(requireSchoolDate(values.end))
    const overlap = await tx.academicPeriod.findFirst({ where: { id: { not: options.id ?? "" }, start: { lte: end }, end: { gte: start } } })
    if (overlap) throw new ApiError(409, "Rentang tanggal bertumpang tindih dengan periode lain")
    if (options.historical) {
      const active = await tx.academicPeriod.findFirst({ where: { status: "ACTIVE" } })
      if (!active || end >= active.start) throw new ApiError(409, "Periode historis harus berakhir sebelum periode aktif")
    }
    const row = old ? await tx.academicPeriod.update({ where: { id: old.id }, data: { ...values, start, end, version: { increment: 1 } } })
      : await tx.academicPeriod.create({ data: { ...values, start, end, status: options.historical ? "ARCHIVED" : "DRAFT" } })
    await recordAuditLog({ actorId: actor.id, action: "ACADEMIC_PERIOD_SAVED", entity: "AcademicPeriod", entityId: row.id,
      before: old ? periodView(old) : undefined, after: periodView(row), summary: options.reason.trim() }, tx)
    return periodView(row)
  }, { isolationLevel: "Serializable" })
}

export async function activateAcademicPeriod(input: { targetId: string; token: string; copyActivities: boolean; reason: string }, actor: { id: string; name: string }, db: PrismaClient = prisma, now = new Date()) {
  if (input.reason.trim().length < 5) throw new ApiError(400, "Isi alasan aktivasi minimal 5 karakter")
  return db.$transaction(async tx => {
    await lockAcademicPeriod(tx)
    const plan = await readPlan(tx, input.targetId, input.copyActivities, now)
    if (plan.token !== input.token) throw new ApiError(409, "Data berubah sejak pratinjau. Buka pratinjau terbaru sebelum aktivasi")
    if (plan.blockers.length) throw new ApiError(409, plan.blockers.join(". "))
    if (plan.current) await tx.academicPeriod.update({ where: { id: plan.current.id }, data: { status: "ARCHIVED", version: { increment: 1 } } })
    const active = await tx.academicPeriod.update({ where: { id: plan.target.id }, data: { status: "ACTIVE", version: { increment: 1 } } })
    await tx.schoolSetting.update({ where: { id: "default" }, data: { academicYear: active.academicYear, semester: active.semester } })
    const destination = plan.destinationKs ?? await tx.ksPeriod.create({ data: { year: active.academicYear, semester: active.semester, start: active.start, end: active.end } })
    const ksHistory = async (entity: string, entityId: string, after: unknown) => tx.ksHistory.create({ data: {
      actorId: actor.id, entity, entityId, before: Prisma.JsonNull,
      after: JSON.parse(JSON.stringify(after)), reason: `Periode Akademik: ${input.reason.trim()}`,
    } })
    if (!plan.destinationKs) await ksHistory("period", destination.id, destination)
    if (input.copyActivities) for (const activity of plan.activities) {
      const copied = await tx.ksActivity.create({ data: {
        periodId: destination.id, name: activity.name, kind: activity.kind, description: activity.description, venue: activity.venue, schedule: activity.schedule,
        coaches: { create: activity.coaches.map(c => ({ userId: c.userId })) },
        members: { create: activity.members.map(m => ({ studentId: m.studentId, joined: active.start, className: plan.classes.find(c => c.id === m.student.classId)?.name ?? m.className })) },
      }, include: { members: true, coaches: true } })
      await ksHistory("activity", copied.id, copied)
      for (const member of copied.members) await ksHistory("member", member.id, member)
    }
    const transition = await tx.academicPeriodTransition.create({ data: { periodId: active.id, actorId: actor.id, actorName: actor.name, reason: input.reason.trim(), snapshot: plan.snapshot } })
    await recordAuditLog({ actorId: actor.id, action: "ACADEMIC_PERIOD_ACTIVATED", entity: "AcademicPeriod", entityId: active.id,
      before: plan.current ? periodView(plan.current) : undefined, after: { ...periodView(active), transitionId: transition.id, ...plan.summary }, summary: input.reason.trim() }, tx)
    return periodView(active)
  }, { isolationLevel: "Serializable", timeout: 30000 })
}
