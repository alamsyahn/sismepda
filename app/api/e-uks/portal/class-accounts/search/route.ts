import { ApiError } from "@/lib/api-errors"
import { portalOptions, portalResponse, verifyPortalWrite } from "@/lib/server-euks-portal"
import { readClassAccounts, smallCredentialBody } from "@/lib/server-class-accounts"

export const OPTIONS = portalOptions

export function POST(request: Request) {
  return portalResponse(request, async () => {
    verifyPortalWrite(request)
    const input = await smallCredentialBody(request)
    if (!input || typeof input !== "object") throw new ApiError(400, "Filter akun kelas tidak valid.")
    return readClassAccounts(undefined, input)
  })
}
