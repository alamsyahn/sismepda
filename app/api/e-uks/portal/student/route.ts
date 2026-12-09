import QRCode from "qrcode"
import { ApiError } from "@/lib/api-errors"
import { prisma } from "@/lib/prisma"
import { requireUser } from "@/lib/rbac-access"
import { portalResponse } from "@/lib/server-euks-portal"
import { qrHash, shortStudentQr } from "@/lib/student-qr-code"

/** No student identifier accepted: ownership always comes from the current account. */
export function GET(request: Request) {
  return portalResponse(request, async () => {
    const params = new URL(request.url).searchParams
    const section = params.get("section")
    if ([...params.keys()].some(key => key !== "section") || params.getAll("section").length !== 1
      || !["card", "visits", "measurements"].includes(section ?? "")) {
      throw new ApiError(400, "Permintaan data pribadi tidak valid.")
    }
    const user = await requireUser()
    if (await prisma.userRole.findFirst({ where: { userId: user.id, role: { key: "wali_murid" } }, select: { userId: true } })) throw new ApiError(403, "Gunakan layanan anak yang terhubung.")
    const student = await prisma.student.findFirst({
      where: { active: true, account: { id: user.id, active: true } },
      select: { id: true, name: true, schoolClass: { select: { name: true } } },
    })
    if (!student) throw new ApiError(403, "Akun ini tidak terhubung ke siswa aktif.")
    if (section === "card") {
      const credential = await prisma.studentQrCredential.findFirst({
        where: { studentId: student.id, revokedAt: null }, orderBy: { issuedAt: "desc" },
        select: { tokenHash: true, shortTokenHash: true },
      })
      // Display only a credential already accepted by the existing scanner. Never issue/rotate here.
      const code = credential ? shortStudentQr(credential.tokenHash) : null
      const qrImage = code && credential?.shortTokenHash === qrHash(code)
        ? await QRCode.toDataURL(code, { errorCorrectionLevel: "M", width: 360, margin: 3 }) : null
      return { name: student.name, className: student.schoolClass.name, qrImage }
    }
    if (section === "visits") {
      const visits = await prisma.euksVisit.findMany({
        where: { studentId: student.id }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: 50,
        select: { id: true, occurredAt: true, complaint: true, treatment: true, followUp: true },
      })
      return { visits: visits.map(row => ({ ...row, occurredAt: row.occurredAt.toISOString().slice(0, 10) })) }
    }
    const measurements = await prisma.studentHealthMeasurement.findMany({
      where: { studentId: student.id }, orderBy: [{ measuredAt: "desc" }, { id: "desc" }], take: 50,
      select: { id: true, measuredAt: true, heightCm: true, weightKg: true },
    })
    return { measurements: measurements.map(row => ({
      id: row.id, measuredAt: row.measuredAt.toISOString().slice(0, 10),
      heightCm: Number(row.heightCm), weightKg: Number(row.weightKg),
    })) }
  })
}
