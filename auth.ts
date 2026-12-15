import NextAuth, { CredentialsSignin } from "next-auth"
import Credentials from "next-auth/providers/credentials"
import { compare } from "bcryptjs"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { clearLoginFailures, consumeLoginAttempt } from "@/lib/login-rate-limit"
import { isPublicRoute } from "@/lib/route-policy"
import {
  birthPassword,
  credentialVersionMatches,
} from "@/lib/credential-policy"
import { EUKS_PORTAL_ORIGIN, isEuksPortalOrigin } from "@/lib/euks-portal"
import { currentCredentialState } from "@/lib/server-credential-state"

class LoginRateLimited extends CredentialsSignin {
  code = "login_rate_limited"
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: { identifier: {}, password: {} },
      async authorize(raw, request) {
        const parsed = z
          .object({
            identifier: z.string().min(1),
            password: z.string().min(1),
          })
          .safeParse(raw)
        if (!parsed.success) return null
        const rawIdentifier = parsed.data.identifier.trim()
        const identifier = rawIdentifier.toLowerCase()
        if (!consumeLoginAttempt(request, identifier)) throw new LoginRateLimited()
        const select = {
          id: true,
          name: true,
          email: true,
          nip: true,
          role: true,
          passwordHash: true,
          credentialVersion: true,
          passwordChangeRequired: true,
          temporaryPasswordExpiresAt: true,
          linkedStudent: { select: { birthDate: true } },
          guardianAccount: {
            select: { student: { select: { active: true } } },
          },
          photoUpdatedAt: true,
          canSuperviseWorkbooks: true,
          canViewWorkbookSupervision: true,
          canViewBos: true,
          canCreateBos: true,
          canEditBos: true,
          canManageBosCategories: true,
          canManageBosAccess: true,
          canViewSarpras: true,
          canEditSarpras: true,
          canViewEuks: true,
          canEditEuks: true,
        } as const
        const user =
          (await prisma.user.findFirst({
            where: {
              active: true,
              studentId: null,
              OR: [
                { email: { equals: identifier, mode: "insensitive" } },
                { nip: rawIdentifier },
              ],
            },
            select,
          })) ??
          (rawIdentifier
            ? await prisma.user.findFirst({
                where: {
                  active: true,
                  isTeacher: false,
                  linkedStudent: { active: true, nis: rawIdentifier },
                },
                select,
              })
            : null)
        if (!user || !(await compare(parsed.data.password, user.passwordHash)))
          return null
        if (user.guardianAccount && !user.guardianAccount.student.active)
          return null
        if (
          user.passwordChangeRequired &&
          user.temporaryPasswordExpiresAt &&
          user.temporaryPasswordExpiresAt <= new Date()
        )
          return null
        // Recognize legacy student defaults only after successful authentication.
        // Do not reset or replace existing personally chosen passwords.
        if (
          !user.passwordChangeRequired &&
          parsed.data.password === birthPassword(user.linkedStudent?.birthDate)
        ) {
          const changed = await prisma.user.updateMany({
            where: {
              id: user.id,
              passwordHash: user.passwordHash,
              credentialVersion: user.credentialVersion,
            },
            data: { passwordChangeRequired: true },
          })
          if (changed.count !== 1) return null
          user.passwordChangeRequired = true
        }
        clearLoginFailures(request, identifier)
        return {
          id: user.id,
          credentialVersion: user.credentialVersion,
          passwordChangeRequired: user.passwordChangeRequired,
          name: user.name,
          email: user.email,
          role: user.role,
          nip: user.nip,
          canSuperviseWorkbooks: user.canSuperviseWorkbooks,
          canViewWorkbookSupervision: user.canViewWorkbookSupervision,
          canViewBos: user.canViewBos,
          canCreateBos: user.canCreateBos,
          canEditBos: user.canEditBos,
          canManageBosCategories: user.canManageBosCategories,
          canManageBosAccess: user.canManageBosAccess,
          canViewSarpras: user.canViewSarpras,
          canEditSarpras: user.canEditSarpras,
          canViewEuks: user.canViewEuks,
          canEditEuks: user.canEditEuks,
          image: user.photoUpdatedAt
            ? `/api/profile/photo?v=${user.photoUpdatedAt.getTime()}`
            : null,
        }
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user) {
        token.id = user.id
        token.credentialVersion = user.credentialVersion ?? 0
        token.role = user.role
        token.nip = user.nip
        token.canSuperviseWorkbooks = user.canSuperviseWorkbooks
        token.canViewWorkbookSupervision = user.canViewWorkbookSupervision
        token.canViewBos = user.canViewBos
        token.canCreateBos = user.canCreateBos
        token.canEditBos = user.canEditBos
        token.canManageBosCategories = user.canManageBosCategories
        token.canManageBosAccess = user.canManageBosAccess
        token.canViewSarpras = user.canViewSarpras
        token.canEditSarpras = user.canEditSarpras
        token.canViewEuks = user.canViewEuks
        token.canEditEuks = user.canEditEuks
        token.picture = user.image
      }
      if (trigger === "update" && token.id) {
        const current = await prisma.user.findUnique({
          where: { id: token.id },
          select: {
            name: true,
            email: true,
            nip: true,
            role: true,
            active: true,
            photoUpdatedAt: true,
            canSuperviseWorkbooks: true,
            canViewWorkbookSupervision: true,
            canViewBos: true,
            canCreateBos: true,
            canEditBos: true,
            canManageBosCategories: true,
            canManageBosAccess: true,
            canViewSarpras: true,
            canEditSarpras: true,
            canViewEuks: true,
            canEditEuks: true,
          },
        })
        if (current?.active) {
          token.name = current.name
          token.email = current.email
          token.nip = current.nip
          token.role = current.role
          token.canSuperviseWorkbooks = current.canSuperviseWorkbooks
          token.canViewWorkbookSupervision = current.canViewWorkbookSupervision
          token.canViewBos = current.canViewBos
          token.canCreateBos = current.canCreateBos
          token.canEditBos = current.canEditBos
          token.canManageBosCategories = current.canManageBosCategories
          token.canManageBosAccess = current.canManageBosAccess
          token.canViewSarpras = current.canViewSarpras
          token.canEditSarpras = current.canEditSarpras
          token.canViewEuks = current.canViewEuks
          token.canEditEuks = current.canEditEuks
          token.picture = current.photoUpdatedAt
            ? `/api/profile/photo?v=${current.photoUpdatedAt.getTime()}`
            : null
        }
      }
      if (token.id) {
        const credential = await currentCredentialState(token.id)
        if (
          !credential?.active ||
          !credentialVersionMatches(
            credential.credentialVersion,
            token.credentialVersion,
          ) ||
          (credential.passwordChangeRequired &&
            credential.temporaryPasswordExpiresAt &&
            credential.temporaryPasswordExpiresAt <= new Date())
        )
          return null
        token.passwordChangeRequired = credential.passwordChangeRequired
      }
      return token
    },
    session({ session, token }) {
      session.user.id = token.id as string
      session.user.credentialVersion = token.credentialVersion ?? 0
      session.user.passwordChangeRequired =
        token.passwordChangeRequired === true
      session.user.role = token.role as "ADMIN" | "GURU"
      session.user.nip = token.nip as string | null
      session.user.canSuperviseWorkbooks = token.canSuperviseWorkbooks === true
      session.user.canViewWorkbookSupervision =
        token.canViewWorkbookSupervision === true
      session.user.canViewBos = token.canViewBos === true
      session.user.canCreateBos = token.canCreateBos === true
      session.user.canEditBos = token.canEditBos === true
      session.user.canManageBosCategories =
        token.canManageBosCategories === true
      session.user.canManageBosAccess = token.canManageBosAccess === true
      session.user.canViewSarpras = token.canViewSarpras === true
      session.user.canEditSarpras = token.canEditSarpras === true
      session.user.canViewEuks = token.canViewEuks === true
      session.user.canEditEuks = token.canEditEuks === true
      Object.assign(session.user, {
        name: token.name ?? null,
        email: token.email ?? null,
        image: token.picture ?? null,
      })
      return session
    },
    authorized({ auth, request }) {
      const path = request.nextUrl.pathname
      const loggedIn = Boolean(auth?.user)
      if (auth?.user?.passwordChangeRequired && request.method !== "OPTIONS") {
        if (!path.startsWith("/api/"))
          return Response.redirect(
            new URL("/ganti-password", EUKS_PORTAL_ORIGIN),
          )
        if (
          ![
            "/api/e-uks/portal/me",
            "/api/e-uks/portal/password",
            "/api/profile/password",
          ].includes(path)
        ) {
          const headers = new Headers({
            "Cache-Control": "private, no-store",
            Vary: "Origin",
          })
          const origin = request.headers.get("origin")
          if (isEuksPortalOrigin(origin)) {
            headers.set("Access-Control-Allow-Origin", origin)
            headers.set("Access-Control-Allow-Credentials", "true")
          }
          return Response.json(
            {
              error:
                "Kata sandi sementara wajib diganti sebelum mengakses layanan.",
            },
            { status: 428, headers },
          )
        }
      }
      // Kebijakan publik/terautentikasi fail closed: path yang tidak terdaftar
      // publik selalu menuntut login. Lihat lib/route-policy.ts.
      if (isPublicRoute(path, request.method)) {
        if (path === "/login" && loggedIn) {
          return Response.redirect(new URL("/", request.nextUrl))
        }
        return true
      }
      if (!loggedIn) return false
      // Otorisasi seluruh domain dilakukan oleh guard server dengan context
      // RBAC database terkini. Proxy hanya memastikan sesi ada; klaim JWT yang
      // basi tidak boleh menghalangi grant baru atau mempertahankan grant lama.
      return true
    },
  },
})
