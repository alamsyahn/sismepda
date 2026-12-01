import { z } from "zod"
import { parseSchoolDate } from "@/lib/school-date"

export const academicPeriodInput = z.strictObject({
  academicYear: z.string().regex(/^20\d{2}\/20\d{2}$/, "Gunakan tahun ajaran seperti 2026/2027")
    .refine(v => Number(v.slice(5)) === Number(v.slice(0, 4)) + 1, "Tahun ajaran harus berurutan"),
  semester: z.enum(["Ganjil", "Genap"]),
  start: z.string().refine(v => !!parseSchoolDate(v), "Tanggal mulai tidak valid"),
  end: z.string().refine(v => !!parseSchoolDate(v), "Tanggal selesai tidak valid"),
}).superRefine((v, ctx) => {
  if (v.start > v.end) ctx.addIssue({ code: "custom", path: ["end"], message: "Tanggal selesai harus setelah tanggal mulai" })
  const bounds = suggestedPeriod(v.academicYear, v.semester)
  if (bounds && (v.start < bounds.start || v.end > bounds.end))
    ctx.addIssue({ code: "custom", path: ["start"], message: "Tanggal harus berada dalam semester yang dipilih (Juli–Desember atau Januari–Juni)" })
})

export type AcademicPeriodInput = z.infer<typeof academicPeriodInput>
export type AcademicPeriodView = AcademicPeriodInput & { id: string; status: string; version: number }

export function clampDateToPeriod(date: string, period: Pick<AcademicPeriodInput, "start" | "end"> | null): string {
  return period ? date < period.start ? period.start : date > period.end ? period.end : date : date
}

export function suggestedPeriod(academicYear: string, semester: string): AcademicPeriodInput | null {
  if (!/^20\d{2}\/20\d{2}$/.test(academicYear)) return null
  const first = Number(academicYear.slice(0, 4)), second = Number(academicYear.slice(5))
  if (second !== first + 1 || !["Ganjil", "Genap"].includes(semester)) return null
  return semester === "Ganjil"
    ? { academicYear, semester: "Ganjil", start: `${first}-07-01`, end: `${first}-12-31` }
    : { academicYear, semester: "Genap", start: `${second}-01-01`, end: `${second}-06-30` }
}

export function nextAcademicPeriod(current: Pick<AcademicPeriodInput, "academicYear" | "semester">): AcademicPeriodInput | null {
  if (!suggestedPeriod(current.academicYear, current.semester)) return null
  const first = Number(current.academicYear.slice(0, 4))
  return current.semester === "Ganjil" ? suggestedPeriod(current.academicYear, "Genap")
    : suggestedPeriod(`${first + 1}/${first + 2}`, "Ganjil")
}

export function initialAcademicPeriod(settings: { academicYear: string; semester: string } | null, today: string): AcademicPeriodInput | null {
  const legacy = settings && suggestedPeriod(settings.academicYear, settings.semester)
  if (legacy && legacy.start <= today && legacy.end >= today) return legacy
  if (!parseSchoolDate(today)) return null
  const year = Number(today.slice(0, 4)), secondHalf = Number(today.slice(5, 7)) >= 7
  return suggestedPeriod(`${secondHalf ? year : year - 1}/${secondHalf ? year + 1 : year}`, secondHalf ? "Ganjil" : "Genap")
}

export function previousAcademicPeriod(current: Pick<AcademicPeriodInput, "academicYear" | "semester">): AcademicPeriodInput | null {
  if (!suggestedPeriod(current.academicYear, current.semester)) return null
  const first = Number(current.academicYear.slice(0, 4))
  return current.semester === "Genap" ? suggestedPeriod(current.academicYear, "Ganjil")
    : suggestedPeriod(`${first - 1}/${first}`, "Genap")
}

export function transitionProblem(current: AcademicPeriodView | null, target: AcademicPeriodView, today: string, settings: { academicYear: string; semester: string }): string | null {
  if (target.status !== "DRAFT") return "Hanya periode persiapan yang dapat diaktifkan"
  if (target.start > today || target.end < today) return "Aktivasi hanya dapat dilakukan pada rentang tanggal periode tujuan"
  if (!current) {
    const legacy = suggestedPeriod(settings.academicYear, settings.semester)
    return legacy && legacy.start <= today && legacy.end >= today && (target.academicYear !== settings.academicYear || target.semester !== settings.semester)
      ? "Daftarkan dan aktifkan periode berjalan sesuai Pengaturan terlebih dahulu" : null
  }
  const next = nextAcademicPeriod(current)
  if (!next || next.academicYear !== target.academicYear || next.semester !== target.semester)
    return "Aktifkan semester berikutnya secara berurutan; periode tidak boleh dilompati"
  if (target.start <= current.end) return "Periode tujuan bertumpang tindih dengan periode aktif"
  return null
}
