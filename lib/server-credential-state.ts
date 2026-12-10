import { compare } from "bcryptjs"
import { prisma } from "./prisma"
import { birthPassword } from "./credential-policy"

/** One-time legacy-default review, including already signed-in sessions.
 * Only an exact hash match sets the change requirement; personal passwords
 * are preserved. CAS prevents a concurrent reset from being overwritten. */
export async function currentCredentialState(id: string) {
  const row = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      active: true,
      credentialVersion: true,
      passwordChangeRequired: true,
      temporaryPasswordExpiresAt: true,
      credentialReviewedAt: true,
      passwordHash: true,
      linkedStudent: { select: { birthDate: true } },
      guardianAccount: { select: { student: { select: { birthDate: true } } } },
    },
  })
  if (
    !row ||
    row.credentialReviewedAt ||
    (!row.linkedStudent && !row.guardianAccount)
  )
    return row
  const defaultPassword = birthPassword(
    row.linkedStudent?.birthDate ?? row.guardianAccount?.student.birthDate,
  )
  const legacyDefault =
    !row.passwordChangeRequired &&
    defaultPassword !== null &&
    (await compare(defaultPassword, row.passwordHash))
  await prisma.user.updateMany({
    where: {
      id,
      credentialVersion: row.credentialVersion,
      passwordHash: row.passwordHash,
      credentialReviewedAt: null,
    },
    data: {
      credentialReviewedAt: new Date(),
      ...(legacyDefault ? { passwordChangeRequired: true } : {}),
    },
  })
  return prisma.user.findUnique({
    where: { id },
    select: {
      active: true,
      credentialVersion: true,
      passwordChangeRequired: true,
      temporaryPasswordExpiresAt: true,
    },
  })
}
