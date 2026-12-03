import { ApiError, describeAuthFailure } from "@/lib/api-errors"
import { isEuksPortalOrigin } from "@/lib/euks-portal"

export function portalHeaders(request: Request) {
  const headers = new Headers({ "Cache-Control": "private, no-store", Vary: "Origin" })
  const origin = request.headers.get("origin")
  if (isEuksPortalOrigin(origin)) {
    headers.set("Access-Control-Allow-Origin", origin)
    headers.set("Access-Control-Allow-Credentials", "true")
  }
  return headers
}

export function portalOptions(request: Request) {
  const headers = portalHeaders(request)
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
  headers.set("Access-Control-Allow-Headers", "Content-Type")
  return new Response(null, { status: 204, headers })
}

export function verifyPortalWrite(request: Request) {
  if (!isEuksPortalOrigin(request.headers.get("origin"))) {
    throw new ApiError(403, "Permintaan ditolak.")
  }
}

export async function portalResponse(request: Request, work: () => Promise<unknown>) {
  const headers = portalHeaders(request)
  try {
    return Response.json(await work(), { headers })
  } catch (error) {
    const failure = describeAuthFailure(error)
    return Response.json({ error: failure.error }, { status: failure.status, headers })
  }
}
