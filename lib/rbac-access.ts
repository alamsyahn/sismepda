/**
 * Konteks otorisasi sisi server.
 *
 * SERVER-ONLY: berkas ini mengimpor `lib/prisma.ts`. Komponen klien tidak boleh
 * mengimpor value dari sini (import type aman) — lihat catatan boundary bundel
 * di docs/architecture/overview.md.
 *
 * Otoritas backend adalah DATABASE SAAT INI. JWT/sesi hanya dipakai untuk
 * mengetahui SIAPA pemanggilnya; role dan permission di dalam token, payload
 * `update`, body permintaan, atau apa pun yang dikirim browser tidak pernah
 * ikut menentukan keputusan. Konsekuensinya: mencabut role yang sudah
 * ter-commit langsung berlaku pada permintaan berikutnya tanpa logout, dan
 * cookie lama tetap sah sebagai identitas.
 */

import { cache } from "react"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import {
  effectiveGrants,
  hasAnyPermission,
  hasPermission,
  isSystemAdmin,
  resolveClassScope,
  resolveScope,
  type AuthorizationSubject,
  type RoleSummary,
  type ScopeDecision,
} from "@/lib/rbac"
import { SYSTEM_ADMIN_ROLE_KEY } from "@/lib/rbac-permissions"
import { LEGACY_BACKFILL_KEY } from "@/lib/rbac-legacy"
import { evaluateReadiness, type RbacReadiness } from "@/lib/rbac-readiness"
import { credentialVersionMatches } from "@/lib/credential-policy"

export class PasswordChangeRequiredError extends Error {
  constructor() {
    super("Kata sandi sementara wajib diganti sebelum mengakses layanan.")
    this.name = "PasswordChangeRequiredError"
  }
}

export class RbacNotReadyError extends Error {
  constructor(readonly readiness: RbacReadiness) {
    super(`RBAC_NOT_READY:${readiness.state}:${readiness.reason}`)
    this.name = "RbacNotReadyError"
  }
}

/**
 * Status kesiapan RBAC, dibaca dari database pada tiap permintaan
 * (memoized request-local). Kegagalan query dipetakan ke `error`, bukan
 * dilempar, supaya pemanggil yang hanya ingin menampilkan status tetap bisa;
 * guard di bawah memperlakukan apa pun selain `ready` sebagai penolakan.
 */
export const getRbacReadiness = cache(async (): Promise<RbacReadiness> => {
  try {
    const [backfill, userCount] = await Promise.all([
      prisma.rbacMigration.findUnique({
        where: { key: LEGACY_BACKFILL_KEY },
        select: { key: true, status: true },
      }),
      prisma.user.count(),
    ])
    return evaluateReadiness({ backfill, userCount })
  } catch (error) {
    return {
      state: "error",
      reason: error instanceof Error ? error.message : String(error),
    }
  }
})

export class UnauthorizedError extends Error {
  constructor(message = "UNAUTHORIZED") {
    super(message)
    this.name = "UnauthorizedError"
  }
}

export class ForbiddenError extends Error {
  constructor(message = "FORBIDDEN") {
    super(message)
    this.name = "ForbiddenError"
  }
}

/// Identitas bisnis minimal. Sengaja tidak memuat permission apa pun supaya
/// tidak ada pemanggil yang tergoda memakainya sebagai keputusan akses.
export type CurrentUser = {
  readonly id: string
  readonly name: string
  readonly email: string | null
  readonly isTeacher: boolean
}

export type AuthorizationContext = {
  readonly user: CurrentUser
  readonly subject: AuthorizationSubject
  readonly roles: readonly RoleSummary[]
  /// Permission efektif hasil union seluruh role, sudah disaring registry.
  readonly grants: ReadonlySet<string>
  readonly isSystemAdmin: boolean
}

/**
 * Identitas pemanggil, diverifikasi ulang ke database.
 *
 * Sesi lama dengan user id yang masih valid tetap boleh dipakai, tetapi akun
 * yang dihapus atau dinonaktifkan langsung ditolak meski token-nya belum
 * kedaluwarsa.
 *
 * Dibungkus `cache()` sehingga satu permintaan React/Next hanya sekali
 * membaca. Memoization ini request-local — tidak ada cache lintas permintaan
 * atau lintas pengguna, jadi perubahan hak selalu terbaca pada request baru.
 */
export const requireCredentialUser = cache(async () => {
  const session = await auth()
  const sessionUserId = session?.user?.id
  if (!sessionUserId) throw new UnauthorizedError()

  const user = await prisma.user.findUnique({
    where: { id: sessionUserId },
    select: {
      id: true,
      name: true,
      email: true,
      active: true,
      isTeacher: true,
      studentId: true,
      credentialVersion: true,
      passwordChangeRequired: true,
      temporaryPasswordExpiresAt: true,
      guardianAccount: { select: { student: { select: { active: true } } } },
      linkedStudent: { select: { active: true } },
    },
  })

  if (
    !user ||
    !user.active ||
    !credentialVersionMatches(
      user.credentialVersion,
      session.user.credentialVersion,
    ) ||
    (user.studentId && !user.linkedStudent?.active) ||
    (user.guardianAccount && !user.guardianAccount.student.active) ||
    (user.passwordChangeRequired &&
      user.temporaryPasswordExpiresAt &&
      user.temporaryPasswordExpiresAt <= new Date())
  )
    throw new UnauthorizedError()

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    isTeacher: user.isTeacher,
    credentialVersion: user.credentialVersion,
    passwordChangeRequired: user.passwordChangeRequired,
  }
})

export const requireUser = cache(async (): Promise<CurrentUser> => {
  const user = await requireCredentialUser()
  if (user.passwordChangeRequired) throw new PasswordChangeRequiredError()
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    isTeacher: user.isTeacher,
  }
})

/**
 * Konteks otorisasi lengkap untuk permintaan ini.
 *
 * Kegagalan membaca database TIDAK pernah jatuh kembali ke flag legacy, ke
 * `User.role`, atau ke isi JWT: error dibiarkan naik sehingga permintaan gagal
 * tertutup. Memberi akses saat sumber kebenaran tidak terbaca adalah kegagalan
 * yang lebih buruk daripada menolak.
 *
 * Identitas diresolusi LEBIH DULU daripada kesiapan RBAC, dan urutan itu
 * disengaja. `requireUser()` memanggil `auth()`, yang membaca cookie; menyentuh
 * API dinamis sebelum query Prisma apa pun membuat Next menandai halaman
 * berotorisasi sebagai dinamis alih-alih mencoba memprerender-nya saat build.
 * Tanpa ini `next build` menjalankan query kesiapan di stage builder Docker —
 * yang tidak punya (dan tidak boleh punya) akses ke database — sehingga build
 * gagal dengan "Can't reach database server" pada halaman seperti `/bos`.
 *
 * Keamanan tidak berubah: kedua gerbang tetap dilewati sebelum satu permission
 * pun diberikan, dan keduanya gagal tertutup. Yang berubah hanyalah error yang
 * muncul bagi pemanggil anonim saat RBAC belum siap — `UnauthorizedError`, yang
 * memang lebih tepat daripada membocorkan status kesiapan ke pihak tak dikenal.
 */
export const getAuthorizationContext = cache(
  async (): Promise<AuthorizationContext> => {
    const user = await requireUser()

    const readiness = await getRbacReadiness()
    if (readiness.state !== "ready") throw new RbacNotReadyError(readiness)

    const memberships = await prisma.userRole.findMany({
      where: { userId: user.id },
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
    })

    let roles: RoleSummary[] = memberships.map(({ role }) => ({
      id: role.id,
      key: role.key,
      name: role.name,
      permissionKeys: role.permissions.map((entry) => entry.permission.key),
    }))

    const binding = await prisma.user.findUnique({
      where: { id: user.id },
      select: { studentId: true },
    })
    // A linked student cannot inherit school-wide grants, even after an accidental role assignment.
    if (binding?.studentId)
      roles = roles
        .filter((role) => role.key !== "system_admin")
        .map((role) => ({
          ...role,
          permissionKeys: role.permissionKeys.filter((key) =>
            [
              "euks.menstruation.read.own",
              "euks.menstruation.create.own",
              "euks.menstruation.update.own",
            ].includes(key),
          ),
        }))

    // Guardian logins have only the explicit linked-child resolver. Mixed role
    // assignments must not accidentally give school-wide or counseling access.
    if (roles.some((role) => role.key === "wali_murid"))
      roles = roles
        .filter((role) => role.key === "wali_murid")
        .map((role) => ({ ...role, permissionKeys: [] }))

    const subject: AuthorizationSubject = {
      userId: user.id,
      roles,
      isTeacher: user.isTeacher,
    }

    return {
      user,
      subject,
      roles,
      // Grant EFEKTIF, bukan baris RolePermission mentah. `system_admin` sengaja
      // tidak memiliki baris itu, sehingga modul yang menurunkan kemampuannya
      // dari baris mentah (Jadwal, BOS, Sarpras) akan menampilkan modul kosong
      // bagi Admin Sistem meski guard halamannya lolos. Derivasi kanonik membuat
      // `grants` sepakat dengan `hasPermission()` untuk semua pemakai.
      grants: effectiveGrants(subject),
      isSystemAdmin: isSystemAdmin(subject),
    }
  },
)

/// Pemeriksaan tanpa melempar, untuk menyusun menu/tombol.
export async function can(key: string): Promise<boolean> {
  const context = await getAuthorizationContext()
  return hasPermission(context.subject, key)
}

/**
 * Menuntut satu permission. Key di luar registry selalu ditolak, termasuk
 * untuk system admin.
 */
export async function requirePermission(
  key: string,
): Promise<AuthorizationContext> {
  const context = await getAuthorizationContext()
  if (!hasPermission(context.subject, key)) throw new ForbiddenError()
  return context
}

/// Menuntut minimal salah satu permission (mis. satu halaman yang melayani
/// beberapa peran berbeda).
export async function requireAnyPermission(
  keys: readonly string[],
): Promise<AuthorizationContext> {
  const context = await getAuthorizationContext()
  if (!hasAnyPermission(context.subject, keys)) throw new ForbiddenError()
  return context
}

/// Scope efektif satu operasi, tanpa memperhitungkan setelan kelas.
export async function requireScope(
  resource: string,
  action: string,
): Promise<ScopeDecision> {
  const context = await getAuthorizationContext()
  const decision = resolveScope(context.subject, resource, action)
  if (!decision.allowed) throw new ForbiddenError()
  return decision
}

/**
 * Scope kelas efektif, sudah memperhitungkan
 * `SchoolSetting.allowTeachersAccessAllClasses`.
 *
 * Setelan dibaca per permintaan dari database; ia hanya melebarkan permission
 * yang sudah dimiliki dan hanya untuk akun ber-`isTeacher`.
 */
export async function requireClassScope(
  resource: string,
  action: string,
): Promise<ScopeDecision> {
  const context = await getAuthorizationContext()
  const setting = await prisma.schoolSetting.findUnique({
    where: { id: "default" },
    select: { allowTeachersAccessAllClasses: true },
  })

  const decision = resolveClassScope({
    subject: context.subject,
    resource,
    action,
    allowTeachersAccessAllClasses:
      setting?.allowTeachersAccessAllClasses ?? false,
  })

  if (!decision.allowed) throw new ForbiddenError()
  return decision
}

/**
 * Kompatibilitas sementara untuk pemanggil legacy.
 *
 * Berbeda dari `requireAdmin()` lama yang memercayai role di dalam JWT, versi
 * ini memeriksa keanggotaan `system_admin` pada database saat ini. Ini BUKAN
 * model otorisasi akhir: tiap surface harus pindah ke `requirePermission()`
 * dengan key spesifik pada Phase 4, karena "admin" bukan sebuah kewenangan.
 */
export async function requireSystemAdmin(): Promise<AuthorizationContext> {
  const context = await getAuthorizationContext()
  if (!context.roles.some((role) => role.key === SYSTEM_ADMIN_ROLE_KEY)) {
    throw new ForbiddenError()
  }
  return context
}
