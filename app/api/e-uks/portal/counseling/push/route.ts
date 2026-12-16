import { ApiError } from "@/lib/api-errors"
import { pushCommand } from "@/lib/counseling-push"
import { manageCounselingPush, pushConfiguration, requireCounselingPushStaff } from "@/lib/server-counseling-push"
import { portalOptions, portalResponse, verifyPortalWrite } from "@/lib/server-euks-portal"

export const OPTIONS = portalOptions

export function GET(request: Request) {
  return portalResponse(request, async () => {
    await requireCounselingPushStaff()
    return { publicKey: pushConfiguration()?.publicKey ?? null }
  })
}

export function POST(request: Request) {
  return portalResponse(request, async () => {
    verifyPortalWrite(request)
    // The browser only sends a push endpoint and its short proof.
    const reader = request.body?.getReader()
    if (!reader) throw new ApiError(400, "Pendaftaran perangkat tidak valid.")
    const decoder = new TextDecoder()
    let total = 0
    let body = ""
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > 4096) {
        await reader.cancel()
        throw new ApiError(413, "Pendaftaran perangkat terlalu besar.")
      }
      body += decoder.decode(value, { stream: true })
    }
    body += decoder.decode()
    const input: unknown = await new Response(body).json().catch(() => null)
    const parsed = pushCommand.safeParse(input)
    if (!parsed.success) throw new ApiError(400, "Pendaftaran perangkat tidak valid.")
    return manageCounselingPush(parsed.data)
  })
}
