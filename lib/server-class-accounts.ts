import { randomBytes } from "node:crypto"
import { hash } from "bcryptjs"
import { z } from "zod"
import { Prisma } from "@/app/generated/prisma/client"
import { databaseSchema } from "./database-config"
import { prisma } from "./prisma"
import { getAuthorizationContext, requireCredentialUser } from "./rbac-access"
import { ApiError } from "./api-errors"
import { recordAuditLog } from "./audit-log"
import { lockSystemAdminPopulation } from "./rbac-invariants-db"
import { validPrivatePassword } from "./credential-policy"

const permission = "students.accounts.manage.assigned_classes"
export async function classAccountClass() {
  const context = await getAuthorizationContext()
  if (
    !context.user.isTeacher ||
    context.roles.some((r) => ["siswa", "wali_murid"].includes(r.key)) ||
    !context.grants.has(permission)
  )
    throw new ApiError(
      403,
      "Pengelolaan akun hanya untuk wali kelas yang berwenang.",
    )
  const cls = await prisma.schoolClass.findUnique({
    where: { homeroomUserId: context.user.id },
    select: { id: true, name: true },
  })
  if (!cls) throw new ApiError(403, "Belum ada penugasan wali kelas aktif.")
  return {
    actorId: context.user.id,
    actorVersion: (await requireCredentialUser()).credentialVersion,
    cls,
  }
}
export async function canManageClassAccounts() {
  try {
    await classAccountClass()
    return true
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return false
    throw error
  }
}
const accountSelect = {
  id: true,
  nip: true,
  email: true,
  active: true,
  passwordChangeRequired: true,
  passwordChangedAt: true,
  passwordResetAt: true,
  temporaryPasswordExpiresAt: true,
} as const
export async function readClassAccounts() {
  const { cls, actorId } = await classAccountClass()
  const rows = await prisma.student.findMany({
    where: {
      active: true,
      classId: cls.id,
      schoolClass: { homeroomUserId: actorId },
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      nis: true,
      account: { select: accountSelect },
      guardianAccount: { select: { user: { select: accountSelect } } },
    },
  })
  const describe = (
    row: (typeof rows)[number]["account"],
    login: string | null,
  ) =>
    row
      ? {
          login,
          active: row.active,
          state: row.passwordChangeRequired
            ? "temporary"
            : row.passwordChangedAt
              ? "changed"
              : "existing",
          expiresAt: row.temporaryPasswordExpiresAt?.toISOString() ?? null,
        }
      : null
  return {
    schoolClass: cls,
    students: rows.map((row) => ({
      id: row.id,
      name: row.name,
      nis: row.nis,
      student: describe(row.account, row.nis),
      guardian: describe(
        row.guardianAccount?.user ?? null,
        row.guardianAccount?.user.nip ??
          row.guardianAccount?.user.email ??
          null,
      ),
    })),
  }
}
const mutation = z
  .object({
    studentId: z.string().min(1).max(100),
    kind: z.enum(["student", "guardian"]),
    action: z.enum(["create", "reset"]),
    password: z.string().max(128).optional(),
  })
  .strict()

export async function mutateClassAccount(input: unknown) {
  const parsed = mutation.safeParse(input)
  if (!parsed.success) throw new ApiError(400, "Permintaan akun tidak valid.")
  const body = parsed.data
  if (body.password !== undefined && !validPrivatePassword(body.password))
    throw new ApiError(
      400,
      "Password sementara minimal 15 karakter dan maksimal 72 byte.",
    )
  const { actorId, actorVersion, cls } = await classAccountClass()
  // Random default, returned once over authenticated no-store response; never persisted plaintext.
  const temporaryPassword =
    body.password ?? randomBytes(18).toString("base64url")
  const passwordHash = await hash(temporaryPassword, 12)
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        await lockSystemAdminPopulation(tx)
        // Lock assignment and pupil together; reassignment/transfer cannot race reset.
        const schema = databaseSchema(process.env.DATABASE_URL!).replaceAll(
          '"',
          '""',
        )
        const locked = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT s."id" FROM ${Prisma.raw(`"${schema}"."Student"`)} s JOIN ${Prisma.raw(`"${schema}"."SchoolClass"`)} c ON c."id"=s."classId" WHERE s."id"=${body.studentId} AND s."active"=true AND c."id"=${cls.id} AND c."homeroomUserId"=${actorId} FOR UPDATE OF s,c`
        if (locked.length !== 1)
          throw new ApiError(404, "Siswa di kelas binaan tidak ditemukan.")
        // Fresh RBAC under the authority lock (same lock as role mutations).
        const current = await tx.user.findUniqueOrThrow({
          where: { id: actorId },
          select: {
            active: true,
            credentialVersion: true,
            passwordChangeRequired: true,
            isTeacher: true,
            rbacRoles: {
              select: {
                role: {
                  select: {
                    key: true,
                    permissions: {
                      select: { permission: { select: { key: true } } },
                    },
                  },
                },
              },
            },
          },
        })
        if (
          !current.active ||
          current.credentialVersion !== actorVersion ||
          current.passwordChangeRequired ||
          !current.isTeacher ||
          current.rbacRoles.some((r) =>
            ["siswa", "wali_murid"].includes(r.role.key),
          ) ||
          !current.rbacRoles.some(
            (r) =>
              r.role.key === "system_admin" ||
              r.role.permissions.some((p) => p.permission.key === permission),
          )
        )
          throw new ApiError(403, "Kewenangan wali kelas telah berubah.")
        const child = await tx.student.findUniqueOrThrow({
          where: { id: body.studentId },
          select: {
            id: true,
            name: true,
            nis: true,
            account: { select: { id: true } },
            guardianAccount: { select: { userId: true } },
          },
        })
        if (!child.nis || !/^[a-zA-Z0-9_-]+$/.test(child.nis))
          throw new ApiError(
            409,
            "NIS siswa perlu diperbaiki oleh pengelola data induk.",
          )
        const roleKey = body.kind === "student" ? "siswa" : "wali_murid"
        let userId =
          body.kind === "student"
            ? child.account?.id
            : child.guardianAccount?.userId
        let login = body.kind === "student" ? child.nis : `wali-${child.nis}`
        if (body.action === "create") {
          if (userId)
            throw new ApiError(
              409,
              "Akun sudah ada. Gunakan reset bila diperlukan.",
            )
          const role = await tx.role.findUnique({
            where: { key: roleKey },
            select: {
              id: true,
              isProtected: true,
              permissions: {
                select: { permission: { select: { key: true } } },
              },
            },
          })
          const allowed =
            body.kind === "student"
              ? [
                  "euks.menstruation.read.own",
                  "euks.menstruation.create.own",
                  "euks.menstruation.update.own",
                ]
              : []
          if (
            !role ||
            role.isProtected ||
            role.permissions.some((p) => !allowed.includes(p.permission.key))
          )
            throw new ApiError(
              503,
              "Konfigurasi peran akun perlu diperiksa administrator.",
            )
          const collision = await tx.user.findFirst({
            where: {
              OR: [
                { nip: login },
                { email: { equals: login, mode: "insensitive" } },
                { linkedStudent: { nis: login } },
              ],
            },
            select: { id: true },
          })
          if (
            collision ||
            (body.kind === "guardian" &&
              (await tx.student.findUnique({
                where: { nis: login },
                select: { id: true },
              })))
          )
            throw new ApiError(
              409,
              "Identitas login sudah digunakan. Hubungi administrator.",
            )
          const user = await tx.user.create({
            data: {
              name:
                body.kind === "student"
                  ? child.name
                  : `Wali dari ${child.name}`,
              passwordHash,
              passwordChangeRequired: true,
              temporaryPasswordExpiresAt: expiresAt,
              passwordResetAt: new Date(),
              isTeacher: false,
              workbookSupervised: false,
              studentId: body.kind === "student" ? child.id : null,
              nip: body.kind === "guardian" ? login : null,
              rbacRoles: { create: { roleId: role.id } },
            },
            select: { id: true },
          })
          userId = user.id
          if (body.kind === "guardian")
            await tx.studentGuardianAccount.create({
              data: { userId, studentId: child.id },
            })
        } else {
          if (!userId) throw new ApiError(404, "Akun belum dibuat.")
          const target = await tx.user.findUniqueOrThrow({
            where: { id: userId },
            select: {
              active: true,
              isTeacher: true,
              studentId: true,
              nip: true,
              email: true,
              rbacRoles: {
                select: {
                  role: {
                    select: {
                      key: true,
                      isProtected: true,
                      permissions: {
                        select: { permission: { select: { key: true } } },
                      },
                    },
                  },
                },
              },
            },
          })
          const allowed =
            body.kind === "student"
              ? [
                  "euks.menstruation.read.own",
                  "euks.menstruation.create.own",
                  "euks.menstruation.update.own",
                ]
              : []
          if (
            !target.active ||
            target.isTeacher ||
            target.rbacRoles.length !== 1 ||
            target.rbacRoles[0].role.key !== roleKey ||
            target.rbacRoles[0].role.isProtected ||
            target.rbacRoles[0].role.permissions.some(
              (p) => !allowed.includes(p.permission.key),
            ) ||
            (body.kind === "student"
              ? target.studentId !== child.id
              : target.studentId !== null)
          )
            throw new ApiError(
              403,
              "Akun ini perlu ditangani administrator; wali kelas tidak dapat meresetnya.",
            )
          if (body.kind === "guardian") {
            if (!target.nip && !target.email)
              throw new ApiError(
                409,
                "Identitas akun wali perlu diperiksa administrator.",
              )
            login = target.nip ?? target.email!
          }
          await tx.user.update({
            where: { id: userId },
            data: {
              passwordHash,
              passwordChangeRequired: true,
              temporaryPasswordExpiresAt: expiresAt,
              passwordResetAt: new Date(),
              credentialVersion: { increment: 1 },
            },
          })
        }
        await recordAuditLog(
          {
            actorId,
            action:
              body.action === "create"
                ? "RBAC_ACCOUNT_CREATED"
                : "RBAC_ACCOUNT_CREDENTIAL_CHANGED",
            entity: "UserAuthority",
            entityId: userId!,
            targetUserId: userId!,
            summary:
              body.action === "create"
                ? "Wali kelas membuat akun dengan password sementara."
                : "Wali kelas mereset password sementara dan mengakhiri sesi lama.",
            after: {
              studentId: child.id,
              kind: body.kind,
              classId: cls.id,
              expiresAt: expiresAt.toISOString(),
            },
          },
          tx,
        )
        return {
          saved: true as const,
          login,
          temporaryPassword,
          expiresAt: expiresAt.toISOString(),
        }
      },
      { isolationLevel: "Serializable", timeout: 20000 },
    )
    return result
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      ["P2002", "P2034"].includes(String(error.code))
    )
      throw new ApiError(
        409,
        "Data akun berubah bersamaan. Segarkan daftar sebelum mencoba lagi.",
      )
    throw error
  }
}

export async function smallCredentialBody(request: Request) {
  if (new URL(request.url).search)
    throw new ApiError(400, "Parameter tidak valid.")
  const reader = request.body?.getReader()
  if (!reader) throw new ApiError(400, "Isi permintaan diperlukan.")
  const parts: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > 4096) {
        await reader.cancel()
        throw new ApiError(413, "Permintaan terlalu besar.")
      }
      parts.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown
  } catch {
    throw new ApiError(400, "JSON tidak valid.")
  }
}
