import { ApiError } from "@/lib/api-errors"
import { prisma } from "@/lib/prisma"
import { getAuthorizationContext } from "@/lib/rbac-access"
import { portalOptions, portalResponse } from "@/lib/server-euks-portal"
export const OPTIONS = portalOptions
export function GET(request: Request) {
  return portalResponse(request, async () => {
    const context = await getAuthorizationContext()
    if (!context.roles.some((role) => role.key === "wali_murid"))
      throw new ApiError(403, "Hanya untuk akun wali.")
    const params = new URL(request.url).searchParams
    const section = params.get("section")
    if (
      params.size !== 1 ||
      !["visits", "measurements"].includes(section ?? "")
    )
      throw new ApiError(400, "Permintaan tidak valid.")
    const link = await prisma.studentGuardianAccount.findUnique({
      where: { userId: context.user.id },
      select: {
        student: {
          select: {
            id: true,
            name: true,
            active: true,
            schoolClass: { select: { name: true } },
          },
        },
      },
    })
    if (!link?.student.active)
      throw new ApiError(
        403,
        "Akun wali belum terhubung ke anak aktif. Hubungi operator sekolah.",
      )
    const student = link.student
    const child = { name: student.name, className: student.schoolClass.name }
    if (section === "visits") {
      const visits = await prisma.euksVisit.findMany({
        where: { studentId: student.id },
        select: {
          id: true,
          occurredAt: true,
          complaint: true,
          treatment: true,
          followUp: true,
        },
        orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
        take: 50,
      })
      return {
        child,
        visits: visits.map((row) => ({
          ...row,
          occurredAt: row.occurredAt.toISOString().slice(0, 10),
        })),
      }
    }
    const measurements = await prisma.studentHealthMeasurement.findMany({
      where: { studentId: student.id },
      select: { id: true, measuredAt: true, heightCm: true, weightKg: true },
      orderBy: [{ measuredAt: "desc" }, { id: "desc" }],
      take: 50,
    })
    return {
      child,
      measurements: measurements.map((row) => ({
        ...row,
        measuredAt: row.measuredAt.toISOString().slice(0, 10),
        heightCm: Number(row.heightCm),
        weightKg: Number(row.weightKg),
      })),
    }
  })
}
