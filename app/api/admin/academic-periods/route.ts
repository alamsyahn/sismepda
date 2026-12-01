import { z } from "zod"
import { ApiError, authFailureResponse } from "@/lib/api-errors"
import { requirePermission } from "@/lib/rbac-access"
import { verifySameOrigin } from "@/lib/same-origin"
import { activateAcademicPeriod, previewAcademicPeriod, readAcademicPeriodAdmin, saveAcademicPeriod } from "@/lib/server-academic-period"

export const dynamic = "force-dynamic"
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("save"), values: z.unknown(), id: z.string().min(1).optional(), version: z.number().int().positive().optional(), historical: z.boolean().optional(), reason: z.string().trim().min(5).max(500) }),
  z.strictObject({ action: z.literal("preview"), targetId: z.string().min(1), copyActivities: z.boolean() }),
  z.strictObject({ action: z.literal("activate"), targetId: z.string().min(1), copyActivities: z.boolean(), token: z.string().regex(/^[a-f0-9]{64}$/), reason: z.string().trim().min(5).max(500) }),
])

export async function GET() {
  try {
    await requirePermission("school.settings.read")
    return Response.json(await readAcademicPeriodAdmin(), { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) { return authFailureResponse(error) }
}

export async function POST(request: Request) {
  try {
    await requirePermission("school.settings.read")
    const { user } = await requirePermission("school.settings.update")
    const origin = verifySameOrigin(request)
    if (!origin.ok) throw new ApiError(origin.status, origin.error)
    const parsed = command.safeParse(await request.json().catch(() => null))
    if (!parsed.success) throw new ApiError(400, "Periksa isian dan alasan perubahan periode")
    const input = parsed.data
    if (input.action === "save") return Response.json(await saveAcademicPeriod(input.values, user, input))
    if (input.copyActivities) await requirePermission("kesiswaan.manage")
    if (input.action === "preview") return Response.json(await previewAcademicPeriod(input.targetId, input.copyActivities))
    return Response.json(await activateAcademicPeriod(input, user))
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && ["P2002", "P2034"].includes(String(error.code)))
      return Response.json({ error: "Periode berubah bersamaan atau sudah terdaftar. Muat ulang dan periksa kembali." }, { status: 409 })
    return authFailureResponse(error, "Perubahan periode gagal. Tidak ada aktivasi sebagian yang disimpan.")
  }
}
