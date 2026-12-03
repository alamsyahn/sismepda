import { ApiError } from "@/lib/api-errors"
import { magazineId } from "@/lib/euks-magazines"
import { prisma } from "@/lib/prisma"
import { requireMagazineManager } from "@/lib/server-euks-magazines"
import { portalHeaders, portalOptions, portalResponse } from "@/lib/server-euks-portal"

export const OPTIONS = portalOptions

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const id = magazineId.safeParse((await context.params).id)
    const params = new URL(request.url).searchParams
    const kind = params.get("kind")
    if (!id.success || !["pdf", "cover"].includes(kind ?? "") || params.getAll("kind").length !== 1 || [...params.keys()].some(key => !["kind", "v"].includes(key))) throw new ApiError(404, "Berkas tidak ditemukan.")
    const visibility = await prisma.euksMagazine.findUnique({ where: { id: id.data }, select: { published: true, deleted: true, version: true } })
    if (!visibility || visibility.deleted) throw new ApiError(404, "Berkas tidak ditemukan.")
    if (!visibility.published) await requireMagazineManager()
    const asset = await prisma.euksMagazine.findFirst({
      where: { id: id.data, deleted: false, version: visibility.version, published: visibility.published },
      select: { pdf: kind === "pdf", sourceType: true, cover: kind === "cover", coverType: true },
    })
    const content = kind === "pdf" ? asset?.sourceType === "pdf" ? asset.pdf : null : asset?.cover
    const type = kind === "pdf" ? "application/pdf" : asset?.coverType
    if (!content || !type) throw new ApiError(404, "Berkas tidak ditemukan.")
    const headers = portalHeaders(request)
    headers.set("Content-Type", type)
    headers.set("Content-Disposition", kind === "pdf" ? 'inline; filename="majalah.pdf"' : "inline")
    headers.set("X-Content-Type-Options", "nosniff")
    headers.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'self' https://sipintar.smpn2blitar.sch.id https://uks.smpn2blitar.sch.id" + (process.env.NODE_ENV === "development" ? " http://127.0.0.1:4173" : ""))
    headers.set("Content-Length", String(content.byteLength))
    return new Response(content, { headers })
  } catch (error) {
    return portalResponse(request, async () => { throw error })
  }
}
