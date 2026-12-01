import { eachSchoolDate, requireSchoolDate } from "@/lib/school-date"

export type SemesterAttendanceRecord = { studentId: string; date: string; status: string; note: string | null }
export type SemesterAttendanceInput = {
  schoolName: string
  schoolClass: { name: string; homeroom: string }
  period: { academicYear: string; semester: string; start: string; end: string }
  today: string
  students: { id: string; nis: string | null; name: string }[]
  records: SemesterAttendanceRecord[]
  submittedDates: string[]
  holidays: Map<string, string>
}
export const SEMESTER_STATUS_LABELS: Record<string, string> = { HADIR: "Hadir", SAKIT: "Sakit", IZIN: "Izin", ALFA: "Alfa", DISPENSASI: "Dispen", HOLIDAY: "Hari libur", MISSING: "Belum tercatat", FUTURE: "Belum berlangsung" }

/** Every calendar date is retained. Missing data is never inferred as an absence. */
export function buildSemesterAttendance(input: SemesterAttendanceInput) {
  const dates = eachSchoolDate(requireSchoolDate(input.period.start), requireSchoolDate(input.period.end), { maxDays: 200 })
  const records = new Map(input.records.map(record => [`${record.studentId}:${record.date}`, record]))
  const submitted = new Set(input.submittedDates)
  const rows = input.students.map(student => {
    const counts = { sakit: 0, izin: 0, alfa: 0, dispen: 0 }
    const days = dates.map(date => {
      const record = records.get(`${student.id}:${date}`)
      const holiday = input.holidays.get(date)
      const status = holiday ? "HOLIDAY" : date > input.today ? "FUTURE" : record?.status ?? "MISSING"
      if (status === "SAKIT") counts.sakit++
      if (status === "IZIN") counts.izin++
      if (status === "ALFA") counts.alfa++
      if (status === "DISPENSASI") counts.dispen++
      const context = holiday
        ? `${holiday}${record ? "; ada catatan tersimpan pada hari libur, tidak dihitung" : ""}`
        : status === "FUTURE" ? "Tanggal setelah tanggal rekap; tidak dihitung"
        : status === "MISSING" ? submitted.has(date) ? "Absensi kelas ada; status siswa belum tercatat" : "Absensi kelas belum tercatat"
        : "Hari sekolah"
      return { date, status, note: record?.note ?? "", context, recordedStatus: record ? SEMESTER_STATUS_LABELS[record.status] ?? record.status : "" }
    })
    return { ...student, counts, days }
  })
  return { ...input, rows, dates }
}
export type SemesterAttendance = ReturnType<typeof buildSemesterAttendance>
