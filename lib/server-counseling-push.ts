import { createECDH, createHash } from "node:crypto"
import webPush from "web-push"
import { ApiError } from "./api-errors"
import { counselingRights } from "./counseling-chat"
import { getAuthorizationContext, getRbacReadiness, requireCredentialUser } from "./rbac-access"
import { prisma } from "./prisma"
import type { z } from "zod"
import type { pushCommand } from "./counseling-push"

const subscriptionLifetime = 30 * 24 * 60 * 60 * 1000
const notificationLifetime = 5 * 60 * 1000
const interval = 5000

export function pushConfiguration() {
  const { SIPINTAR_PUSH_PUBLIC_KEY: publicKey, SIPINTAR_PUSH_PRIVATE_KEY: privateKey } = process.env
  if (!publicKey || !privateKey || !/^[A-Za-z0-9_-]{43}$/.test(privateKey))
    return null
  try {
    const ec = createECDH("prime256v1")
    ec.setPrivateKey(Buffer.from(privateKey, "base64url"))
    if (ec.getPublicKey().toString("base64url") !== publicKey) return null
    return { publicKey, privateKey, subject: "https://sipintar.smpn2blitar.sch.id" }
  } catch {
    return null
  }
}

export async function requireCounselingPushStaff() {
  const context = await getAuthorizationContext()
  if (!counselingRights(context).counselor)
    throw new ApiError(403, "Notifikasi ini hanya tersedia bagi Tim Konseling.")
  return requireCredentialUser()
}

export async function manageCounselingPush(command: z.infer<typeof pushCommand>) {
  const user = await requireCounselingPushStaff()
  const authHash = createHash("sha256").update(command.auth).digest("hex")
  const endpointProof = { endpoint: command.endpoint, authHash }
  const mine = { ...endpointProof, userId: user.id }
  if (command.action === "remove") {
    await prisma.counselingPushSubscription.deleteMany({ where: mine })
    return { active: false }
  }
  if (!pushConfiguration()) {
    if (command.action === "status") return { active: false }
    throw new ApiError(503, "Notifikasi latar belum tersedia.")
  }
  const now = Date.now()
  const expiresAt = new Date(now + subscriptionLifetime)
  if (command.action === "status") {
    const renewed = await prisma.counselingPushSubscription.updateMany({
      where: { ...mine, expiresAt: { gt: new Date(now) }, credentialVersion: user.credentialVersion },
      data: { expiresAt },
    })
    return { active: renewed.count > 0 }
  }
  const data = { userId: user.id, expiresAt, credentialVersion: user.credentialVersion }
  // Possession of the browser's auth secret is required to move an endpoint.
  await prisma.$transaction(async (tx) => {
    await tx.counselingPushSubscription.createMany({
      data: { ...endpointProof, ...data },
      skipDuplicates: true,
    })
    const updated = await tx.counselingPushSubscription.updateMany({
      where: endpointProof,
      data: { ...data, pendingAt: null, nextAttemptAt: new Date(now), attempts: 0 },
    })
    if (!updated.count)
      throw new ApiError(409, "Daftarkan ulang notifikasi pada perangkat ini.")
  })
  return { active: true }
}

export async function deliverCounselingPush(
  vapid: NonNullable<ReturnType<typeof pushConfiguration>>,
  { send = webPush.sendNotification, db = prisma, readiness = getRbacReadiness } = {},
) {
  const now = new Date()
  await db.counselingPushSubscription.deleteMany({ where: { expiresAt: { lte: now } } })
  const queued = await db.counselingPushSubscription.findMany({
    where: { pendingAt: { not: null }, nextAttemptAt: { lte: now } },
    orderBy: { nextAttemptAt: "asc" },
    take: 20,
    select: { id: true, generation: true, pendingAt: true },
  })
  if (!queued.length || (await readiness()).state !== "ready") return

  await Promise.all(queued.map(async (job) => {
    const key = { id: job.id, generation: job.generation }
    const lease = new Date(Date.now() + 30000)
    const claim = await db.counselingPushSubscription.updateMany({
      where: { ...key, pendingAt: { not: null }, nextAttemptAt: { lte: now } },
      data: { nextAttemptAt: lease, attempts: { increment: 1 } },
    })
    if (!claim.count) return
    const claimed = { id: job.id, nextAttemptAt: lease }
    const row = await db.counselingPushSubscription.findFirst({
      where: {
        ...claimed,
        expiresAt: { gt: new Date() },
        user: {
          active: true,
          studentId: null,
          passwordChangeRequired: false,
          rbacRoles: {
            none: { role: { key: "wali_murid" } },
            some: { role: { key: "tim_konseling", permissions: { some: { permission: { key: "euks.counseling.manage" } } } } },
          },
        },
      },
      select: { endpoint: true, attempts: true, credentialVersion: true, user: { select: { credentialVersion: true } } },
    })
    if (!row || row.credentialVersion !== row.user.credentialVersion) {
      await db.counselingPushSubscription.deleteMany({ where: claimed })
      return
    }
    let retry = false
    if (job.pendingAt && Date.now() - job.pendingAt.getTime() < notificationLifetime) {
      try {
        // No payload, names, message IDs, or counters leave the server.
        // The library's types require encryption keys even for a null body.
        await send({ endpoint: row.endpoint } as webPush.PushSubscription, null, {
          vapidDetails: vapid,
          TTL: 180,
          timeout: 8000,
          topic: "sipintar-message",
        })
      } catch (error) {
        const status = (error as { statusCode?: unknown } | null)?.statusCode
        if (status === 404 || status === 410) {
          await db.counselingPushSubscription.deleteMany({ where: claimed })
          return
        }
        retry = row.attempts < 4
      }
    }
    const finished = await db.counselingPushSubscription.updateMany({
      where: { ...claimed, generation: job.generation },
      data: retry
        ? { nextAttemptAt: new Date(Date.now() + row.attempts * 15000) }
        : { nextAttemptAt: new Date(), pendingAt: null, attempts: 0 },
    })
    // Keep a new message queued if it arrived while the previous send ran.
    if (!finished.count)
      await db.counselingPushSubscription.updateMany({
        where: claimed, data: { nextAttemptAt: new Date(), attempts: 0 },
      })
  }))
}

export function startCounselingPush() {
  const vapid = pushConfiguration()
  if (!vapid) return
  const run = async () => {
    try {
      await deliverCounselingPush(vapid)
    } catch {
      // Provider and database errors can contain private subscription data.
      console.error("SIPINTAR Web Push queue unavailable")
    } finally {
      setTimeout(() => void run(), interval).unref()
    }
  }
  setTimeout(() => void run(), interval).unref()
}
