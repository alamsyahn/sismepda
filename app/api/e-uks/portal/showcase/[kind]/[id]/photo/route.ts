import { euksErrorResponse } from "@/lib/euks-access"
import { portalHeaders } from "@/lib/server-euks-portal"
import { readEuksShowcasePhoto, showcaseKinds, type ShowcaseKind } from "@/lib/server-euks-showcase"

export const dynamic = "force-dynamic"

export async function GET(request: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const headers = portalHeaders(request)
  headers.set("X-Content-Type-Options", "nosniff")
  headers.set("X-Robots-Tag", "noindex, nofollow")
  try {
    const { kind, id } = await params
    if (!showcaseKinds.includes(kind as ShowcaseKind) || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) {
      return Response.json({ error: "Foto tidak ditemukan." }, { status: 404, headers })
    }
    const media = await readEuksShowcasePhoto(kind as ShowcaseKind, id)
    if (!media) return Response.json({ error: "Foto belum tersedia." }, { status: 404, headers })
    headers.set("Content-Type", media.mimeType)
    headers.set("Content-Length", String(media.bytes.byteLength))
    return new Response(media.bytes, { headers })
  } catch (error) {
    const { error: message, status } = euksErrorResponse(error)
    return Response.json({ error: message }, { status, headers })
  }
}

export function OPTIONS(request: Request) {
  const headers = portalHeaders(request)
  headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
  return new Response(null, { status: 204, headers })
}
