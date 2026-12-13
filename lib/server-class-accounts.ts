import { randomBytes } from "node:crypto"
import { hash } from "bcryptjs"
import { z } from "zod"
import { Prisma } from "@/app/generated/prisma/client"
import { databaseSchema } from "./database-config"
import { prisma } from "./prisma"
import {
  getRbacReadiness,
  PasswordChangeRequiredError,
  RbacNotReadyError,
  requireCredentialUser,
  UnauthorizedError,
} from "./rbac-access"
import { ApiError } from "./api-errors"
import { recordAuditLog } from "./audit-log"
import { resolveScope } from "./rbac"
import { lockSystemAdminPopulation } from "./rbac-invariants-db"
import { birthPassword, validPrivatePassword, PASSWORD_LENGTH_MESSAGE } from "./credential-policy"

const resetPolicy = "student_birth_date"
const rosterPageSize = 30
type ClassAccountActor = { id: string; credentialVersion: number }
const actorSelect = {
  id: true,
  active: true,
  credentialVersion: true,
  passwordChangeRequired: true,
  isTeacher: true,
  studentId: true,
  guardianAccount: { select: { userId: true } },
  rbacRoles: {
    select: {
      role: {
        select: {
          id: true,
          key: true,
          name: true,
          permissions: { select: { permission: { select: { key: true } } } },
        },
      },
    },
  },
} satisfies Prisma.UserSelect
type ClassAccountUser = Prisma.UserGetPayload<{ select: typeof actorSelect }>

function requireClassAccountScope(current: ClassAccountUser | null, credentialVersion: number) {
  if (!current?.active || current.credentialVersion !== credentialVersion)
    throw new UnauthorizedError()
  if (current.passwordChangeRequired) throw new PasswordChangeRequiredError()
  if (
    current.studentId ||
    current.guardianAccount ||
    current.rbacRoles.some(({ role }) => ["siswa", "wali_murid"].includes(role.key))
  )
    throw new ApiError(403, "Akun ini tidak memiliki izin untuk mengelola akun kelas.")

  const scope = resolveScope({
    userId: current.id,
    isTeacher: current.isTeacher,
    roles: current.rbacRoles.map(({ role }) => ({
      id: role.id,
      key: role.key,
      name: role.name,
      permissionKeys: role.permissions.map(({ permission }) => permission.key),
    })),
  }, "students.accounts", "manage")
  if (!scope.allowed || (scope.scope === "assigned_classes" && !current.isTeacher))
    throw new ApiError(403, "Akun ini tidak memiliki izin untuk mengelola akun kelas.")
  return scope.scope === "all" ? "all" : "assigned_classes"
}

async function classAccountAccess(delegatedActor?: ClassAccountActor) {
  const { id: actorId, credentialVersion: actorVersion } =
    delegatedActor ?? await requireCredentialUser()
  const readiness = await getRbacReadiness()
  if (readiness.state !== "ready") throw new RbacNotReadyError(readiness)
  const current = await prisma.user.findUnique({
    where: { id: actorId },
    select: actorSelect,
  })
  const scope = requireClassAccountScope(current, actorVersion)
  if (scope === "all") return { actorId, actorVersion, scope, schoolClass: null }
  const schoolClass = await prisma.schoolClass.findUnique({
    where: { homeroomUserId: actorId },
    select: { id: true, name: true },
  })
  if (!schoolClass) throw new ApiError(403, "Belum ada penugasan wali kelas aktif.")
  return { actorId, actorVersion, scope, schoolClass }
}
export async function canManageClassAccounts() {
  try {
    await classAccountAccess()
    return true
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return false
    throw error
  }
}
const accountSelect = {
  nip: true,
  email: true,
  active: true,
  passwordChangeRequired: true,
  passwordChangedAt: true,
  temporaryPasswordExpiresAt: true,
} as const
const rosterFilter = z.strictObject({
  classId: z.string().min(1).max(100).optional(),
  query: z.string().trim().max(100).optional(),
  page: z.number().int().min(1).max(1000).default(1),
})

export async function readClassAccounts(actor?: ClassAccountActor, criteria?: unknown) {
  const { scope, schoolClass, actorId } = await classAccountAccess(actor)
  if (scope === "assigned_classes" && criteria !== undefined)
    throw new ApiError(403, "Pencarian lintas kelas memerlukan izin khusus.")

  const parsed = rosterFilter.safeParse(criteria === undefined ? {} : criteria)
  if (!parsed.success) throw new ApiError(400, "Filter akun kelas tidak valid.")
  const { classId, query, page } = parsed.data
  const term = query?.replace(/[\\%_]/g, "\\$&")
  const rowsQuery = prisma.student.findMany({
    where: {
      active: true,
      ...(schoolClass ? { classId: schoolClass.id, schoolClass: { homeroomUserId: actorId } } : {}),
      ...(classId ? { classId } : {}),
      ...(term ? { OR: [
        { name: { contains: term, mode: "insensitive" } },
        { nis: { contains: term, mode: "insensitive" } },
      ] } : {}),
    },
    ...(scope === "all" ? { skip: (page - 1) * rosterPageSize, take: rosterPageSize + 1 } : {}),
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      nis: true,
      schoolClass: { select: { id: true, name: true } },
      account: { select: accountSelect },
      guardianAccount: { select: { user: { select: accountSelect } } },
    },
  })
  const [rows, classes] = await Promise.all([
    rowsQuery,
    scope === "all" ? prisma.schoolClass.findMany({
      orderBy: [{ grade: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }) : [],
  ])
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
    scope,
    schoolClass,
    classes,
    pagination: scope === "all" ? { page, hasNext: rows.length > rosterPageSize } : null,
    resetPolicy,
    students: (scope === "all" ? rows.slice(0, rosterPageSize) : rows).map((row) => ({
      id: row.id,
      name: row.name,
      nis: row.nis,
      schoolClass: row.schoolClass,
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
const targetAccount = {
  studentId: z.string().min(1).max(100),
  kind: z.enum(["student", "guardian"]),
}
const mutation = z.discriminatedUnion("action", [
  z.strictObject({
    ...targetAccount,
    action: z.literal("create"),
    password: z.string().max(128).optional(),
  }),
  z.strictObject({ ...targetAccount, action: z.literal("reset"), resetPolicy: z.literal(resetPolicy) }),
])

export async function mutateClassAccount(input: unknown, actor?: ClassAccountActor) {
  const parsed = mutation.safeParse(input)
  if (!parsed.success) {
    if (input && typeof input === "object" && "action" in input && input.action === "reset" && !("resetPolicy" in input))
      throw new ApiError(409, "Muat ulang aplikasi untuk memakai aturan reset terbaru.")
    throw new ApiError(400, "Permintaan akun tidak valid.")
  }
  const body = parsed.data
  if (body.action === "create" && body.password !== undefined && !validPrivatePassword(body.password))
    throw new ApiError(
      400,
      PASSWORD_LENGTH_MESSAGE,
    )
  const { actorId, actorVersion } = await classAccountAccess(actor)
  const initial = body.action === "create"
    ? await makeInitialCredential(body.password)
    : null
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        await lockSystemAdminPopulation(tx)
        const current = await tx.user.findUnique({ where: { id: actorId }, select: actorSelect })
        const scope = requireClassAccountScope(current, actorVersion)
        // Lock assignment and pupil together; reassignment/transfer cannot race reset.
        const schema = databaseSchema(process.env.DATABASE_URL!).replaceAll(
          '"',
          '""',
        )
        const locked = await tx.$queryRaw<
          Array<{ id: string }>
        >`SELECT s."id" FROM ${Prisma.raw(`"${schema}"."Student"`)} s JOIN ${Prisma.raw(`"${schema}"."SchoolClass"`)} c ON c."id"=s."classId"
          WHERE s."id"=${body.studentId} AND s."active"=true AND (${scope === "all"} OR c."homeroomUserId"=${actorId})
          FOR UPDATE OF s,c`
        if (locked.length !== 1)
          throw new ApiError(404, "Siswa di kelas binaan tidak ditemukan.")
        const child = await tx.student.findUniqueOrThrow({
          where: { id: body.studentId },
          select: {
            id: true,
            name: true,
            nis: true,
            classId: true,
            birthDate: true,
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
        if (initial) {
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
              passwordHash: initial.passwordHash,
              passwordChangeRequired: true,
              temporaryPasswordExpiresAt: initial.expiresAt,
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
              "Akun ini perlu ditangani melalui Pengaturan Pengguna oleh administrator.",
            )
          if (body.kind === "guardian") {
            if (!target.nip && !target.email)
              throw new ApiError(
                409,
                "Identitas akun wali perlu diperiksa administrator.",
              )
            login = target.nip ?? target.email!
          }
          const defaultPassword = birthPassword(child.birthDate)
          if (defaultPassword === null)
            throw new ApiError(
              409,
              "Tanggal lahir siswa belum tercatat. Hubungi pengelola data induk untuk melengkapinya.",
            )
          await tx.user.update({
            where: { id: userId },
            data: {
              passwordHash: await hash(defaultPassword, 12),
              passwordChangeRequired: true,
              temporaryPasswordExpiresAt: null,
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
                ? "Petugas membuat akun dengan password sementara."
                : "Petugas mereset password ke tanggal lahir siswa dan mengakhiri sesi lama.",
            after: {
              studentId: child.id,
              kind: body.kind,
              classId: child.classId,
              scope,
              expiresAt: initial?.expiresAt.toISOString() ?? null,
            },
          },
          tx,
        )
        return {
          saved: true as const,
          login,
          temporaryPassword: initial?.password ?? null,
          expiresAt: initial?.expiresAt.toISOString() ?? null,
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

async function makeInitialCredential(customPassword?: string) {
  const password = customPassword ?? randomBytes(18).toString("base64url")
  return {
    password,
    passwordHash: await hash(password, 12),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  }
}

export async function smallCredentialPayload(request: Request) {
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
  return Buffer.concat(parts)
}

export function parseCredentialPayload(payload: Buffer): unknown {
  try { return JSON.parse(payload.toString("utf8")) as unknown }
  catch { throw new ApiError(400, "JSON tidak valid.") }
}

export async function smallCredentialBody(request: Request) {
  return parseCredentialPayload(await smallCredentialPayload(request))
}
