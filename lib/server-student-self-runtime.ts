import { z } from "zod"
import { changeOwnCredential } from "./server-credentials"
import QRCode from "qrcode"
import { prisma } from "./prisma"
import { ApiError } from "./api-errors"
import { getAuthorizationContext } from "./rbac-access"
import { linkedSelf, loadStudentSelf } from "./server-student-self"
import { parseSelfQuery } from "./student-self"
import { qrHash, shortStudentQr } from "./student-qr-code"
import {
  MenstruationError,
  readMenstruationCard,
  mutateMenstruation,
} from "./server-menstruation"
import { passwordUpdateSchema } from "./account-schemas"
import { menstruationMutationSchema } from "./menstruation"

export async function readStudentSelfRequest(request: Request) {
  const context = await getAuthorizationContext()
  const student = await linkedSelf(prisma, context.user.id)
  const params = new URL(request.url).searchParams
  const section = params.get("section")
  if (["card", "menstruation", "account"].includes(section ?? "")) {
    if (
      [...params.keys()].some((key) => key !== "section") ||
      params.getAll("section").length !== 1
    )
      throw new ApiError(400, "Permintaan tidak valid.")
    if (section === "account")
      return {
        name: student.name,
        className: student.schoolClass.name,
        menstruation:
          student.gender === "PEREMPUAN" &&
          context.grants.has("euks.menstruation.read.own"),
      }
    if (section === "card") {
      const credential = await prisma.studentQrCredential.findFirst({
        where: { studentId: student.id, revokedAt: null },
        orderBy: { issuedAt: "desc" },
        select: { tokenHash: true, shortTokenHash: true },
      })
      const code = credential ? shortStudentQr(credential.tokenHash) : null
      const qrImage =
        code && credential?.shortTokenHash === qrHash(code)
          ? await QRCode.toDataURL(code, {
              errorCorrectionLevel: "M",
              width: 360,
              margin: 3,
            })
          : null
      return {
        name: student.name,
        className: student.schoolClass.name,
        qrImage,
      }
    }
    try {
      const data = await readMenstruationCard()
      return {
        today: data.today,
        profile: data.profile,
        episodes: data.episodes.map(
          ({ id, version, startDate, endDate, complaint }) => ({
            id,
            version,
            startDate,
            endDate,
            complaint,
          }),
        ),
        weeks: data.weeks.map(({ weekStart, status }) => ({
          weekStart,
          status,
        })),
        canCreate: data.canCreate,
        canUpdate: data.canUpdate,
      }
    } catch (error) {
      if (error instanceof MenstruationError)
        throw new ApiError(error.status, error.message)
      throw error
    }
  }
  const query = parseSelfQuery(params)
  if (!query) throw new ApiError(400, "Permintaan data pribadi tidak valid.")
  return loadStudentSelf(prisma, context.user.id, query.section, query.page)
}

const ownPassword = passwordUpdateSchema
  .extend({ action: z.literal("password") })
  .strict()
export async function writeStudentSelfRequest(request: Request) {
  if (
    new URL(request.url).search ||
    Number(request.headers.get("content-length") ?? 0) > 12000
  )
    throw new ApiError(400, "Permintaan tidak valid.")
  const context = await getAuthorizationContext()
  await linkedSelf(prisma, context.user.id)
  const raw = await request.text()
  if (raw.length > 12000) throw new ApiError(413, "Permintaan terlalu besar.")
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    throw new ApiError(400, "JSON tidak valid.")
  }
  const password = ownPassword.safeParse(body)
  if (password.success) {
    return changeOwnCredential(
      {
        currentPassword: password.data.currentPassword,
        newPassword: password.data.newPassword,
      },
      request,
    )
  }
  const parsed = menstruationMutationSchema.safeParse(body)
  if (
    !parsed.success ||
    (parsed.data.action !== "episode" && parsed.data.action !== "profile") ||
    parsed.data.studentId !== undefined
  )
    throw new ApiError(400, "Permintaan data pribadi tidak valid.")
  try {
    const result = await mutateMenstruation(parsed.data)
    if (result.status !== 200)
      throw new ApiError(
        result.status,
        "Data berubah. Muat ulang kartu sebelum menyimpan lagi.",
      )
    return { saved: true }
  } catch (error) {
    if (error instanceof MenstruationError)
      throw new ApiError(error.status, error.message)
    throw error
  }
}
