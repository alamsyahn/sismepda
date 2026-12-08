import { portalOptions, portalResponse } from "@/lib/server-euks-portal"
import { readEuksShowcase } from "@/lib/server-euks-showcase"

export const dynamic = "force-dynamic"

export function GET(request: Request) {
  return portalResponse(request, readEuksShowcase)
}

export function OPTIONS(request: Request) {
  const response = portalOptions(request)
  response.headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS")
  return response
}
