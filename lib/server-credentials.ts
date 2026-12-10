import { compare, hash } from "bcryptjs"
import { prisma } from "./prisma"
import { ApiError } from "./api-errors"
import { requireCredentialUser } from "./rbac-access"
import { validPrivatePassword, birthPassword } from "./credential-policy"
import { recordAuditLog } from "./audit-log"
import { z } from "zod"
import { consumeLoginAttempt, clearLoginFailures } from "./login-rate-limit"

export const changeCredentialSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().max(128),
  })
  .strict()
export async function changeOwnCredential(input: unknown, request: Request) {
  const actor = await requireCredentialUser()
  const parsed = changeCredentialSchema.safeParse(input)
  if (!parsed.success || !validPrivatePassword(parsed.data.newPassword))
    throw new ApiError(
      400,
      "Gunakan kata sandi minimal 15 karakter (maksimal 72 byte), misalnya rangkaian beberapa kata.",
    )
  const { currentPassword, newPassword } = parsed.data
  if (!consumeLoginAttempt(request, `credential-change:${actor.id}`))
    throw new ApiError(
      429,
      "Terlalu banyak percobaan. Coba lagi setelah 15 menit.",
    )
  const row = await prisma.user.findUniqueOrThrow({
    where: { id: actor.id },
    select: {
      passwordHash: true,
      credentialVersion: true,
      linkedStudent: { select: { birthDate: true, nis: true } },
      guardianAccount: {
        select: { student: { select: { birthDate: true, nis: true } } },
      },
    },
  })
  if (!(await compare(currentPassword, row.passwordHash)))
    throw new ApiError(400, "Kata sandi saat ini tidak sesuai.")
  if (await compare(newPassword, row.passwordHash))
    throw new ApiError(400, "Kata sandi baru harus berbeda.")
  const child = row.linkedStudent ?? row.guardianAccount?.student
  if (
    newPassword === birthPassword(child?.birthDate) ||
    newPassword === child?.nis
  )
    throw new ApiError(
      400,
      "Jangan gunakan NIS atau tanggal lahir sebagai kata sandi.",
    )
  const passwordHash = await hash(newPassword, 12)
  await prisma.$transaction(async (tx) => {
    const changed = await tx.user.updateMany({
      where: {
        id: actor.id,
        active: true,
        credentialVersion: actor.credentialVersion,
        passwordHash: row.passwordHash,
      },
      data: {
        passwordHash,
        credentialVersion: { increment: 1 },
        passwordChangeRequired: false,
        temporaryPasswordExpiresAt: null,
        passwordChangedAt: new Date(),
        credentialReviewedAt: new Date(),
      },
    })
    if (changed.count !== 1)
      throw new ApiError(
        409,
        "Kredensial berubah. Masuk kembali sebelum mencoba lagi.",
      )
    await recordAuditLog(
      {
        actorId: actor.id,
        action: "RBAC_ACCOUNT_CREDENTIAL_CHANGED",
        entity: "UserAuthority",
        entityId: actor.id,
        targetUserId: actor.id,
        summary: "Pemilik akun mengganti kata sandi dan mengakhiri sesi lama.",
      },
      tx,
    )
  })
  clearLoginFailures(request, `credential-change:${actor.id}`)
  return { saved: true, signInRequired: true }
}
