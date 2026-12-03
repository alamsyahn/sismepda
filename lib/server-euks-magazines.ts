import { ApiError } from "@/lib/api-errors"
import { recordAuditLog } from "@/lib/audit-log"
import { builtinMagazines, isMagazinePdf, magazineId, magazineMetadata, normalizeMagazineUrl } from "@/lib/euks-magazines"
import { prisma } from "@/lib/prisma"
import { detectProfilePhotoType } from "@/lib/profile"
import { requirePermission } from "@/lib/rbac-access"
import { assertRequestSizeWithinSlot, assertUploadAllowedForSlot, getUploadPolicy } from "@/lib/server-upload-policy"

export async function requireMagazineManager() {
  const context = await requirePermission("euks.magazines.manage")
  await requirePermission("euks.content.read")
  return context
}

export async function readMagazineForm(request: Request) {
  const policy = await assertRequestSizeWithinSlot("euks.magazine.pdf", request, ["euks.magazine.cover"])
  const coverPolicy = await getUploadPolicy("euks.magazine.cover")
  const maximum = policy.maxBytes + coverPolicy.maxBytes + 64 * 1024
  const type = request.headers.get("content-type")
  if (!type || !/^multipart\/form-data\s*;/i.test(type) || !request.body) throw new ApiError(400, "Gunakan formulir majalah.")
  const reader = request.body.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maximum) {
        await reader.cancel().catch(() => undefined)
        throw new ApiError(413, "Unggahan melebihi batas. Kurangi ukuran PDF atau sampul.")
      }
      chunks.push(new Uint8Array(value))
    }
  } finally { reader.releaseLock() }
  const form = await new Response(new Blob(chunks), { headers: { "Content-Type": type } }).formData()
    .catch(() => { throw new ApiError(400, "Formulir majalah tidak valid.") })
  const allowed = new Set(["action", "id", "version", "title", "category", "sourceType", "sourceUrl", "published", "pdf", "cover", "removeCover"])
  for (const key of form.keys()) {
    if (!allowed.has(key) || form.getAll(key).length !== 1) throw new ApiError(400, "Formulir majalah tidak valid.")
  }
  return form
}

function fileField(form: FormData, name: string) {
  const value = form.get(name)
  if (value === null || (value instanceof File && value.size === 0 && !value.name)) return null
  if (!(value instanceof File) || !value.size) throw new ApiError(400, "Pilih berkas yang valid.")
  return value
}

export async function saveMagazine(form: FormData, actorId: string) {
  const action = form.get("action")
  if (action !== "save" && action !== "delete") throw new ApiError(400, "Tindakan tidak valid.")
  const id = magazineId.safeParse(form.get("id"))
  const versionValue = form.get("version")
  const version = typeof versionValue === "string" && /^\d+$/.test(versionValue) ? Number(versionValue) : NaN
  if (!id.success || !Number.isSafeInteger(version) || version < 0 || version > 2147483646) throw new ApiError(400, "Identitas atau versi majalah tidak valid.")
  const builtin = builtinMagazines.find(item => item.id === id.data)
  if (id.data.startsWith("legacy-") && !builtin) throw new ApiError(404, "Majalah tidak ditemukan.")
  const metadata = action === "save" ? magazineMetadata.safeParse(Object.fromEntries(
    ["id", "version", "title", "category", "sourceType", "sourceUrl", "published"].map(key => [key, form.get(key)]),
  )) : null
  if (metadata && !metadata.success) throw new ApiError(400, "Isi judul, kategori, sumber, dan status majalah dengan benar.")
  const data = metadata?.success ? metadata.data : null
  let sourceUrl: string | null = null
  if (data) {
    try { sourceUrl = normalizeMagazineUrl(data.sourceType, data.sourceUrl) }
    catch { throw new ApiError(400, "Gunakan link HTTPS Heyzine atau file Google Drive yang valid sesuai jenis sumber.") }
  }
  const pdfFile = fileField(form, "pdf")
  const coverFile = fileField(form, "cover")
  if (pdfFile && data?.sourceType !== "pdf") throw new ApiError(400, "PDF hanya dapat diunggah untuk sumber PDF.")
  let pdf: Uint8Array<ArrayBuffer> | undefined
  let cover: Uint8Array<ArrayBuffer> | undefined
  let coverType: string | undefined
  if (pdfFile) {
    const bytes = Buffer.from(await pdfFile.arrayBuffer())
    await assertUploadAllowedForSlot("euks.magazine.pdf", { size: bytes.length, detectedMimeType: isMagazinePdf(bytes) ? "application/pdf" : null })
    pdf = new Uint8Array(bytes)
  }
  if (coverFile) {
    const bytes = Buffer.from(await coverFile.arrayBuffer())
    const detected = detectProfilePhotoType(bytes)
    await assertUploadAllowedForSlot("euks.magazine.cover", { size: bytes.length, detectedMimeType: detected })
    cover = new Uint8Array(bytes)
    coverType = detected!
  }
  if (form.has("removeCover") && form.get("removeCover") !== "true") throw new ApiError(400, "Pilihan sampul tidak valid.")
  try {
    return await prisma.$transaction(async tx => {
      const current = await tx.euksMagazine.findUnique({ where: { id: id.data }, select: { version: true, deleted: true, sourceType: true, pdfName: true } })
      if ((current?.version ?? 0) !== version || current?.deleted || (action === "delete" && !current && !builtin)) {
        throw new ApiError(409, "Majalah sudah berubah atau dihapus. Muat ulang daftar sebelum menyimpan.")
      }
      if (data?.sourceType === "pdf" && !pdf && !(current?.sourceType === "pdf" && current.pdfName)) {
        throw new ApiError(400, "Pilih PDF yang akan diterbitkan.")
      }
      const values = action === "delete"
        ? { published: false, deleted: true, pdf: null, pdfName: null, cover: null, coverType: null }
        : {
          title: data!.title, category: data!.category, sourceType: data!.sourceType, sourceUrl,
          published: data!.published,
          ...(data!.sourceType !== "pdf" ? { pdf: null, pdfName: null } : pdf ? { pdf, pdfName: "majalah.pdf" } : {}),
          ...(cover ? { cover, coverType } : form.get("removeCover") === "true" ? { cover: null, coverType: null } : {}),
        }
      if (!current) {
        const initial = builtin ?? data!
        await tx.euksMagazine.create({ data: {
          id: id.data, title: initial.title, category: initial.category, sourceType: initial.sourceType,
          sourceUrl: initial.sourceUrl, ...values,
        } })
      } else {
        const changed = await tx.euksMagazine.updateMany({ where: { id: id.data, version, deleted: false }, data: { ...values, version: { increment: 1 } } })
        if (!changed.count) throw new ApiError(409, "Majalah sudah berubah. Muat ulang daftar.")
      }
      await recordAuditLog({ actorId, action: action === "delete" ? "EUKS_MAGAZINE_DELETED" : current || builtin ? "EUKS_MAGAZINE_UPDATED" : "EUKS_MAGAZINE_CREATED",
        entity: "EuksMagazine", entityId: id.data, after: { published: action === "save" && data!.published, version: version + 1 } }, tx)
      return { saved: true, id: id.data, version: version + 1 }
    })
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") throw new ApiError(409, "Majalah sudah tersimpan. Muat ulang daftar.")
    throw error
  }
}

export async function listMagazines(manage: boolean) {
  // Include unpublished/deleted IDs so they also override the original catalogue.
  const rows = await prisma.euksMagazine.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, title: true, category: true, sourceType: true, sourceUrl: true, published: true, deleted: true, pdfName: true, coverType: true, version: true } })
  const originals = builtinMagazines.filter(item => !rows.some(row => row.id === item.id))
  return [...rows.filter(row => !row.deleted && (manage || row.published)).map(row => ({
    id: row.id, title: row.title, category: row.category, sourceType: row.sourceType, sourceUrl: row.sourceUrl,
    published: row.published, pdfName: row.pdfName, version: row.version,
    coverUrl: row.coverType ? `/api/e-uks/portal/magazines/${row.id}/asset?kind=cover&v=${row.version}` : builtinMagazines.find(item => item.id === row.id)?.coverUrl ?? null,
  })), ...originals]
}
