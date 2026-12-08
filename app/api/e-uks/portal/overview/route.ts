import { ApiError } from "@/lib/api-errors"
import { requirePermission } from "@/lib/rbac-access"
import { readEuksTrendVisits, readEuksVisitDateRange } from "@/lib/server-euks"
import { portalResponse, portalOptions } from "@/lib/server-euks-portal"
import { summaryRange, summarizePortalVisits } from "@/lib/sipintar-summary"

export function GET(request: Request) {
  return portalResponse(request, async () => {
    await requirePermission("euks.overview.read")
    let requested
    try { requested = summaryRange(new URL(request.url).searchParams) }
    catch { throw new ApiError(400, "Isi rentang tanggal yang valid.") }
    const available = await readEuksVisitDateRange()
    const range = requested ?? (available ? { from: available.first, to: available.last } : null)
    const visits = range ? await readEuksTrendVisits(range.from, range.to) : []
    return { range, available, ...summarizePortalVisits(visits) }
  })
}

export const OPTIONS = portalOptions
