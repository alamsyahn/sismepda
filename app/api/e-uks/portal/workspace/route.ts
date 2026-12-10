import { encode, decode } from "next-auth/jwt"
import { ApiError, describeAuthFailure } from "@/lib/api-errors"
import { getAuthorizationContext } from "@/lib/rbac-access"
import { prisma } from "@/lib/prisma"
import { portalHeaders, verifyPortalWrite } from "@/lib/server-euks-portal"
import {
  sipintarWorkspaceMenu,
  workspaceTarget,
} from "@/lib/sipintar-workspace"
import { EUKS_PORTAL_ORIGIN } from "@/lib/euks-portal"
import { requireCredentialUser } from "@/lib/rbac-access"
import { credentialVersionMatches } from "@/lib/credential-policy"

const ticketSalt = "sipintar-workspace-handoff-v1"
const sessionSeconds = 60 * 60
function secret() {
  const value = process.env.AUTH_SECRET
  if (!value) throw new ApiError(503, "Sesi pengelolaan belum tersedia.")
  return value
}
function cookieName(request: Request) {
  return new URL(request.url).protocol === "https:" ||
    request.headers.get("x-forwarded-proto") === "https"
    ? "__Secure-authjs.session-token"
    : "authjs.session-token"
}
function sessionCookie(request: Request, token: string, maxAge: number) {
  const name = cookieName(request)
  return `${name}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${name.startsWith("__Secure-") ? "; Secure" : ""}`
}
function failure(request: Request, error: unknown) {
  const result = describeAuthFailure(error)
  return Response.json(
    { error: result.error },
    { status: result.status, headers: portalHeaders(request) },
  )
}
async function readBody(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > 12000)
    throw new ApiError(413, "Permintaan terlalu besar.")
  const reader = request.body?.getReader()
  if (!reader) throw new ApiError(400, "Permintaan kosong.")
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > 12000) {
        await reader.cancel()
        throw new ApiError(413, "Permintaan terlalu besar.")
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks).toString("utf8")
}

/** The proof stays in request bodies, never in a URL, logs or browser storage. */
export async function POST(request: Request) {
  try {
    verifyPortalWrite(request)
    if (request.headers.get("origin") !== EUKS_PORTAL_ORIGIN)
      throw new ApiError(403, "Origin tidak diizinkan.")
    const body = await readBody(request)
    const headers = portalHeaders(request)
    if (request.headers.get("content-type")?.includes("application/json")) {
      const context = await getAuthorizationContext()
      const menu = sipintarWorkspaceMenu(context.grants)
      let input
      try {
        input = JSON.parse(body)
      } catch {
        throw new ApiError(400, "Permintaan tidak valid.")
      }
      const target = workspaceTarget(input?.target, menu)
      if (!target)
        throw new ApiError(403, "Layanan UKS tidak tersedia untuk akun ini.")
      const ticket = await encode({
        secret: secret(),
        salt: ticketSalt,
        maxAge: 45,
        token: {
          purpose: ticketSalt,
          sub: context.user.id,
          credentialVersion: (await requireCredentialUser()).credentialVersion,
          target,
        },
      })
      return Response.json({ ticket }, { headers })
    }
    if (
      !request.headers
        .get("content-type")
        ?.startsWith("application/x-www-form-urlencoded")
    )
      throw new ApiError(400, "Permintaan sesi tidak valid.")
    const form = new URLSearchParams(body)
    if (form.getAll("ticket").length !== 1)
      throw new ApiError(400, "Sesi tidak valid.")
    const proof = await decode({
      token: form.get("ticket")!,
      secret: secret(),
      salt: ticketSalt,
    }).catch(() => null)
    const all = mainMenuTargets()
    const target = workspaceTarget(proof?.target, all)
    if (!proof?.sub || proof.purpose !== ticketSalt || !target)
      throw new ApiError(
        401,
        "Sesi pengelolaan kedaluwarsa. Buka kembali dari SIPINTAR.",
      )
    const user = await prisma.user.findUnique({
      where: { id: proof.sub },
      select: {
        id: true,
        name: true,
        active: true,
        credentialVersion: true,
        passwordChangeRequired: true,
      },
    })
    if (
      !user?.active ||
      !credentialVersionMatches(
        user.credentialVersion,
        proof.credentialVersion,
      ) ||
      user.passwordChangeRequired
    )
      throw new ApiError(401, "Sesi pengelolaan sudah tidak berlaku.")
    // This authenticates identity only. Every native page/API still rechecks
    // current database permissions, including changes since ticket issuance.
    const token = await encode({
      secret: secret(),
      salt: cookieName(request),
      maxAge: sessionSeconds,
      token: {
        id: user.id,
        sub: user.id,
        name: user.name,
        credentialVersion: user.credentialVersion,
      },
    })
    headers.set("Set-Cookie", sessionCookie(request, token, sessionSeconds))
    headers.set("Location", target)
    return new Response(null, { status: 303, headers })
  } catch (error) {
    return failure(request, error)
  }
}

// Only the known native UKS routes may be a handoff destination.
import { mainNav, isNavGroup } from "@/lib/nav"
function mainMenuTargets() {
  const group = mainNav.find(
    (entry) => isNavGroup(entry) && entry.id === "e-uks",
  )
  return group && isNavGroup(group) ? group.children : []
}

export function DELETE(request: Request) {
  try {
    verifyPortalWrite(request)
    const headers = portalHeaders(request)
    headers.append(
      "Set-Cookie",
      "__Secure-authjs.session-token=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
    )
    headers.append(
      "Set-Cookie",
      "authjs.session-token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
    )
    return Response.json({ cleared: true }, { headers })
  } catch (error) {
    return failure(request, error)
  }
}

export function OPTIONS(request: Request) {
  const headers = portalHeaders(request)
  headers.set("Access-Control-Allow-Methods", "POST, DELETE, OPTIONS")
  headers.set("Access-Control-Allow-Headers", "Content-Type")
  return new Response(null, { status: 204, headers })
}
