import { authFailureResponse } from "@/lib/api-errors"
import { requireClassScopeFor } from "@/lib/rbac-class-access"
import { readSemesterAttendance } from "@/lib/server-semester-attendance"
import { semesterAttendanceWorkbook } from "@/lib/semester-attendance-xlsx"
import { xlsxDownload } from "@/lib/class-recap-xlsx"

export async function GET(request: Request) {
  try {
    const scope = await requireClassScopeFor("attendance", "export")
    const params = new URL(request.url).searchParams
    const data = await readSemesterAttendance(scope, params.get("classId")?.trim() ?? "", params.get("period")?.trim() ?? "")
    return xlsxDownload(await semesterAttendanceWorkbook(data), `rekap-semester-${data.schoolClass.name}-${data.period.academicYear.replace("/", "-")}-${data.period.semester}-${data.period.start}-${data.period.end}.xlsx`)
  } catch (error) { return authFailureResponse(error, "Unduhan rekap semester gagal dibuat") }
}
