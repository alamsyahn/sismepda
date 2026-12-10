import {
  portalOptions,
  portalResponse,
  verifyPortalWrite,
} from "@/lib/server-euks-portal"
import { changeOwnCredential } from "@/lib/server-credentials"
import { smallCredentialBody } from "@/lib/server-class-accounts"
export const OPTIONS = portalOptions
export function POST(request: Request) {
  return portalResponse(request, async () => {
    verifyPortalWrite(request)
    return changeOwnCredential(await smallCredentialBody(request), request)
  })
}
