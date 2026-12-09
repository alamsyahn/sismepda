import { z } from "zod"

export const selfSections = ["profile", "attendance", "schedule", "violations", "visits", "measurements", "fitness", "activities", "extra-attendance", "achievements"] as const
export type SelfSection = typeof selfSections[number]
export const selfQuerySchema = z.object({ section: z.enum(selfSections), page: z.coerce.number().int().min(1).max(10000).default(1) }).strict()
export function parseSelfQuery(params: URLSearchParams) {
  if ([...params.keys()].some(key => params.getAll(key).length !== 1)) return null
  const parsed = selfQuerySchema.safeParse(Object.fromEntries(params))
  return parsed.success ? parsed.data : null
}
export type SelfTable = { title: string; columns: string[]; rows: string[][]; page: number; hasMore: boolean; summary?: string }
export const selfMenu: readonly { section: SelfSection; label: string }[] = [
  { section: "profile", label: "Profil Saya" }, { section: "attendance", label: "Absensi Saya" },
  { section: "schedule", label: "Jadwal Kelas Saya" }, { section: "violations", label: "Poin Pelanggaran Saya" },
  { section: "visits", label: "Riwayat UKS Saya" }, { section: "measurements", label: "Pengukuran Saya" },
  { section: "fitness", label: "Kebugaran Saya" }, { section: "activities", label: "Ekstrakurikuler Saya" },
  { section: "extra-attendance", label: "Presensi Ekstra Saya" }, { section: "achievements", label: "Prestasi Saya" },
]
