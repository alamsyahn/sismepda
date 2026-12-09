/** Personal reads never accept a student/class identifier from a caller. */
import type { PrismaClient } from "@/app/generated/prisma/client"
import { ApiError } from "./api-errors"
import { fromPrismaDate } from "./school-date"
import type { SelfSection, SelfTable } from "./student-self"

const size = 50
const day = (date: Date) => fromPrismaDate(date)
const text = (value: unknown) => value == null || value === "" ? "—" : String(value)
const days = ["", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"]
const clock = (minute: number) => `${Math.floor(minute / 60).toString().padStart(2, "0")}:${(minute % 60).toString().padStart(2, "0")}`

export async function linkedSelf(db: PrismaClient, userId: string) {
  if (await db.userRole.findFirst({ where: { userId, role: { key: "wali_murid" } }, select: { userId: true } })) throw new ApiError(403, "Gunakan layanan anak yang terhubung.")
  const user = await db.user.findFirst({
    where: { id: userId, active: true, isTeacher: false, rbacRoles: { some: { role: { key: "siswa" } } }, linkedStudent: { active: true } },
    select: { studentId: true, linkedStudent: { select: { id: true, name: true, nis: true, nisn: true, birthDate: true, gender: true, classId: true, schoolClass: { select: { name: true, homeroomUser: { select: { name: true } } } } } } },
  })
  if (!user?.linkedStudent || user.studentId !== user.linkedStudent.id) throw new ApiError(403, "Akun tidak terhubung ke siswa aktif.")
  return user.linkedStudent
}

export async function loadStudentSelf(db: PrismaClient, userId: string, section: SelfSection, page = 1): Promise<SelfTable> {
  const student = await linkedSelf(db, userId)
  const window = { skip: (page - 1) * size, take: size + 1 }
  const result = (title: string, columns: string[], rows: string[][], summary?: string): SelfTable => ({ title, columns, rows: rows.slice(0, size), page, hasMore: rows.length > size, ...(summary ? { summary } : {}) })
  if (section === "profile") return result("Profil Saya", ["Keterangan", "Data"], [
    ["Nama", student.name], ["NIS", text(student.nis)], ["NISN", text(student.nisn)],
    ["Kelas", student.schoolClass.name], ["Wali kelas", text(student.schoolClass.homeroomUser?.name)],
    ["Tanggal lahir", student.birthDate ? day(student.birthDate) : "—"],
  ])
  if (section === "attendance") {
    const [rows, counts] = await Promise.all([
      db.attendance.findMany({ where: { studentId: student.id }, select: { status: true, attendanceDay: { select: { date: true } } }, orderBy: [{ attendanceDay: { date: "desc" } }, { id: "desc" }], ...window }),
      db.attendance.groupBy({ by: ["status"], where: { studentId: student.id }, _count: { _all: true } }),
    ])
    const total = counts.reduce((sum, row) => sum + row._count._all, 0)
    const present = counts.find(row => row.status === "HADIR")?._count._all ?? 0
    return result("Absensi Saya", ["Tanggal", "Status"], rows.map(row => [day(row.attendanceDay.date), row.status]), total ? `${counts.map(row => `${row.status}: ${row._count._all}`).join(" · ")} · Kehadiran ${Math.round(present / total * 100)}% dari ${total} hari tercatat.` : "Belum ada absensi tercatat.")
  }
  if (section === "schedule") {
    const [rows, profile] = await Promise.all([
      db.scheduleEntry.findMany({ where: { classId: student.classId, revision: { active: true } }, select: { day: true, period: true, room: true, subject: { select: { name: true } }, teacher: { select: { name: true } } }, orderBy: [{ day: "asc" }, { period: "asc" }], ...window }),
      db.scheduleTimeProfile.findFirst({ where: { active: true }, select: { days: { select: { day: true, slots: { select: { ascPeriod: true, startMinute: true, endMinute: true, name: true, kind: true } } } } } }),
    ])
    return result(`Jadwal ${student.schoolClass.name}`, ["Hari", "Jam ke", "Waktu", "Pelajaran", "Guru", "Ruang"], rows.map(row => {
      const slot = profile?.days.find(d => d.day === row.day)?.slots.find(s => s.ascPeriod === row.period)
      return [days[row.day] ?? text(row.day), String(row.period), slot ? `${clock(slot.startMinute)}–${clock(slot.endMinute)}` : "Belum diatur", row.subject.name, text(row.teacher?.name), text(row.room)]
    }))
  }
  if (section === "violations") {
    const [rows, sum] = await Promise.all([
      db.studentViolationPoint.findMany({ where: { studentId: student.id }, select: { occurredAt: true, category: true, points: true }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], ...window }),
      db.studentViolationPoint.aggregate({ where: { studentId: student.id }, _sum: { points: true } }),
    ])
    // Notes have no publication flag: withhold internal free text and recorder identities.
    return result("Poin Pelanggaran Saya", ["Tanggal", "Kategori", "Poin"], rows.map(row => [day(row.occurredAt), row.category, String(row.points)]), `Total ${sum._sum.points ?? 0} poin. Hubungi wali kelas bila ada data yang perlu dikonfirmasi.`)
  }
  if (section === "visits") {
    const rows = await db.euksVisit.findMany({ where: { studentId: student.id }, select: { occurredAt: true, complaint: true, treatment: true, followUp: true }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], ...window })
    return result("Riwayat UKS Saya", ["Tanggal", "Keluhan", "Tindakan", "Tindak lanjut"], rows.map(row => [day(row.occurredAt), text(row.complaint), text(row.treatment), text(row.followUp)]))
  }
  if (section === "measurements") {
    const rows = await db.studentHealthMeasurement.findMany({ where: { studentId: student.id }, select: { measuredAt: true, heightCm: true, weightKg: true }, orderBy: [{ measuredAt: "desc" }, { id: "desc" }], ...window })
    return result("Pengukuran Saya", ["Tanggal", "Tinggi (cm)", "Berat (kg)"], rows.map(row => [day(row.measuredAt), text(row.heightCm), text(row.weightKg)]))
  }
  if (section === "fitness") {
    const rows = await db.fitnessResult.findMany({ where: { studentId: student.id }, select: { status: true, level: true, shuttle: true, session: { select: { testedAt: true, testType: true } } }, orderBy: [{ session: { testedAt: "desc" } }, { id: "desc" }], ...window })
    const labels = { TESTED: "Sudah tes", NOT_TESTED: "Belum tes", ABSENT: "Tidak hadir", INVALID: "Hasil tidak valid" }
    return result("Kebugaran Saya", ["Tanggal", "Tes", "Status", "Level", "Shuttle"], rows.map(row => [day(row.session.testedAt), row.session.testType, labels[row.status], text(row.level), text(row.shuttle)]))
  }
  if (section === "activities") {
    const rows = await db.ksMember.findMany({ where: { studentId: student.id }, select: { joined: true, left: true, activity: { select: { name: true, schedule: true, venue: true, coaches: { select: { user: { select: { name: true } } } } } } }, orderBy: [{ joined: "desc" }, { id: "desc" }], ...window })
    return result("Ekstrakurikuler Saya", ["Kegiatan", "Jadwal", "Tempat", "Pembina", "Bergabung", "Keluar"], rows.map(row => [row.activity.name, text(row.activity.schedule), text(row.activity.venue), text(row.activity.coaches.map(c => c.user.name).join(", ")), day(row.joined), row.left ? day(row.left) : "Masih terdaftar"]))
  }
  if (section === "extra-attendance") {
    const rows = await db.ksAttendance.findMany({ where: { member: { studentId: student.id }, session: { status: "FINAL" } }, select: { status: true, session: { select: { date: true, activity: { select: { name: true } } } } }, orderBy: [{ session: { date: "desc" } }, { id: "desc" }], ...window })
    return result("Presensi Ekstra Saya", ["Tanggal", "Kegiatan", "Status"], rows.map(row => [day(row.session.date), row.session.activity.name, text(row.status)]))
  }
  const rows = await db.ksAchievement.findMany({ where: { status: "VERIFIED", participants: { some: { studentId: student.id } } }, select: { date: true, title: true, organizer: true, level: true, result: true }, orderBy: [{ date: "desc" }, { id: "desc" }], ...window })
  return result("Prestasi Saya", ["Tanggal", "Prestasi", "Penyelenggara", "Tingkat", "Hasil"], rows.map(row => [day(row.date), row.title, row.organizer, row.level, row.result]))
}
