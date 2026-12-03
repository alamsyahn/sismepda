import { ApiError } from "@/lib/api-errors"
import { listMagazines, readMagazineForm, requireMagazineManager, saveMagazine } from "@/lib/server-euks-magazines"
import { getUploadPolicy } from "@/lib/server-upload-policy"
import { portalOptions, portalResponse, verifyPortalWrite } from "@/lib/server-euks-portal"

export const OPTIONS = portalOptions

export function GET(request: Request) {
  return portalResponse(request, async () => {
    const params = new URL(request.url).searchParams
    if ([...params.keys()].some(key => key !== "manage") || params.getAll("manage").length > 1 || (params.has("manage") && params.get("manage") !== "1")) throw new ApiError(400, "Permintaan tidak valid.")
    const manage = params.get("manage") === "1"
    if (manage) await requireMagazineManager()
    const magazines = await listMagazines(manage)
    if (!manage) return { magazines }
    const [pdf, cover] = await Promise.all([getUploadPolicy("euks.magazine.pdf"), getUploadPolicy("euks.magazine.cover")])
    return { magazines, limits: { pdfBytes: pdf.maxBytes, coverBytes: cover.maxBytes } }
  })
}

export function POST(request: Request) {
  return portalResponse(request, async () => {
    verifyPortalWrite(request)
    const { user } = await requireMagazineManager()
    return saveMagazine(await readMagazineForm(request), user.id)
  })
}
