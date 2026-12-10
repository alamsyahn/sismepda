import {
  portalOptions,
  portalResponse,
  verifyPortalWrite,
} from "@/lib/server-euks-portal"
import {
  readClassAccounts,
  mutateClassAccount,
  smallCredentialBody,
} from "@/lib/server-class-accounts"
import { ApiError } from "@/lib/api-errors"
export const OPTIONS = portalOptions
export function GET(request: Request) {
  return portalResponse(request, async () => {
    if (new URL(request.url).search)
      throw new ApiError(400, "Parameter tidak valid.")
    return readClassAccounts()
  })
}
export function POST(request: Request) {
  return portalResponse(request, async () => {
    verifyPortalWrite(request)
    return mutateClassAccount(await smallCredentialBody(request))
  })
}
