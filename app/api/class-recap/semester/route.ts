import { authFailureResponse } from "@/lib/api-errors"
import { requireClassScopeFor } from "@/lib/rbac-class-access"
import { readSemesterExportOptions } from "@/lib/server-semester-attendance"

export async function GET() {
  try {
    const scope = await requireClassScopeFor("attendance", "export")
    return Response.json(await readSemesterExportOptions(scope), { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) { return authFailureResponse(error, "Pilihan rekap semester gagal dimuat") }
}
