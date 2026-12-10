import { changeOwnCredential } from "@/lib/server-credentials"
import { authFailureResponse } from "@/lib/api-errors"
import { verifySameOrigin } from "@/lib/same-origin"
import { smallCredentialBody } from "@/lib/server-class-accounts"
export async function PATCH(request: Request) {
  const headers = { "Cache-Control": "private, no-store" }
  try {
    const origin = verifySameOrigin(request)
    if (!origin.ok)
      return Response.json(
        { error: origin.error },
        { status: origin.status, headers },
      )
    await changeOwnCredential(await smallCredentialBody(request), request)
    return Response.json({ success: true, signInRequired: true }, { headers })
  } catch (error) {
    const response = authFailureResponse(error, "Kata sandi gagal diperbarui.")
    response.headers.set("Cache-Control", "private, no-store")
    return response
  }
}
