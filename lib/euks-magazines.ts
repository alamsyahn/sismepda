import { z } from "zod"

export const magazineId = z.string().regex(/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|legacy-[0-9a-f]{10})$/)
const label = (max: number) => z.string().trim().min(1).max(max).refine(value => !/[\p{Cc}\p{Cf}]/u.test(value))
export const magazineMetadata = z.object({
  id: magazineId,
  version: z.coerce.number().int().min(0).max(2147483646),
  title: label(160),
  category: label(80),
  sourceType: z.enum(["heyzine", "drive", "pdf"]),
  sourceUrl: z.string().max(2048),
  published: z.enum(["true", "false"]).transform(value => value === "true"),
})

/** Only canonical provider URLs enter readers; never fetch user URLs server-side. */
export function normalizeMagazineUrl(sourceType: "heyzine" | "drive" | "pdf", input: string): string | null {
  if (sourceType === "pdf") return null
  const url = new URL(input)
  if (url.protocol !== "https:" || url.username || url.password || url.port) throw new Error("Invalid URL")
  if (sourceType === "heyzine" && url.hostname === "heyzine.com") {
    const match = /^\/flip-book\/([0-9a-f]{10})\.html$/.exec(url.pathname)
    if (match) return `https://heyzine.com/flip-book/${match[1]}.html#page/1`
  }
  if (sourceType === "drive" && url.hostname === "drive.google.com") {
    const match = /^\/file\/d\/([A-Za-z0-9_-]{10,200})(?:\/(?:view|preview|edit))?\/?$/.exec(url.pathname)
    const id = match?.[1] ?? (/^\/(?:open|uc)$/.test(url.pathname) ? url.searchParams.get("id") : null)
    if (id && /^[A-Za-z0-9_-]{10,200}$/.test(id)) {
      const result = new URL(`https://drive.google.com/file/d/${id}/preview`)
      const resourceKey = url.searchParams.get("resourcekey")
      if (resourceKey && /^[A-Za-z0-9_-]{1,200}$/.test(resourceKey)) result.searchParams.set("resourcekey", resourceKey)
      return result.href
    }
  }
  throw new Error("Invalid URL")
}

export const builtinMagazines = [
  { key: "ebb6b60899", title: "Siaga dan Tanggap Bencana", category: "Kesiapsiagaan bencana" },
  { key: "230ea12391", title: "Di Balik Juara Ada Air Mata", category: "Komik sekolah" },
  { key: "5d92cff936", title: "Mengenal Stunting", category: "Gizi" },
  { key: "27ca70356f", title: "Kesehatan Anak", category: "Tumbuh kembang" },
  { key: "93fac03327", title: "Cermati dan Pahami Gizi Salah", category: "Gizi" },
  { key: "6b8b46aa7b", title: "Sistem Reproduksi Manusia", category: "Kesehatan reproduksi" },
].map(item => ({
  id: `legacy-${item.key}`, title: item.title, category: item.category,
  sourceType: "heyzine" as const, sourceUrl: `https://heyzine.com/flip-book/${item.key}.html#page/1`,
  published: true, version: 0, pdfName: null,
  coverUrl: `https://sipintar.smpn2blitar.sch.id/magazine/${item.key}.jpg`,
}))

export function isMagazinePdf(content: Uint8Array) {
  const buffer = Buffer.from(content)
  return /^%PDF-[12]\.\d/.test(buffer.toString("ascii", 0, 8)) && buffer.includes("%%EOF", Math.max(0, buffer.length - 1024))
}
