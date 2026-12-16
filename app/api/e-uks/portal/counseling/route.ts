import { z } from "zod"
import { activeLegacyMessage, chatActor, lockChatConversation } from "@/lib/server-counseling-chat"
import { withdrawnText } from "@/lib/counseling-chat"
import { ApiError } from "@/lib/api-errors"
import { getAuthorizationContext, requireUser } from "@/lib/rbac-access"
import { prisma } from "@/lib/prisma"
import { portalOptions, portalResponse, verifyPortalWrite } from "@/lib/server-euks-portal"

const id = z.string().min(1).max(100)
const input = z.union([
  z.strictObject({
    threadId: id.optional(),
    anonymous: z.boolean().optional(),
    requestId: z.uuid(),
    body: z.string().trim().min(1).max(500),
  }).refine(value => !value.threadId || value.anonymous === undefined),
  z.strictObject({ action: z.literal("read"), anonymous: z.boolean(), through: id }),
])

type Topic = { participantId: string; anonymous: boolean }

async function counselingAccess() {
  const { roles } = await getAuthorizationContext()
  return roles.some(role => role.key === "tim_konseling"
    && role.permissionKeys.includes("euks.counseling.manage"))
}

async function requireCounselor() {
  if (!await counselingAccess()) throw new ApiError(403, "Balas Pesan hanya tersedia untuk Tim Konseling.")
}

async function ownTopic(ownerId: string, anonymous: boolean): Promise<Topic | null> {
  if (!anonymous) return { participantId: ownerId, anonymous }
  const thread = await prisma.anonymousCounselingThread.findUnique({ where: { ownerId }, select: { id: true } })
  return thread && { participantId: thread.id, anonymous }
}

async function replyTopic(threadId: string): Promise<Topic> {
  if (!id.safeParse(threadId).success) throw new ApiError(400, "Percakapan tidak valid.")
  const anonymous = threadId.startsWith("anon:")
  const participantId = anonymous ? threadId.slice(5) : threadId
  if (anonymous && !z.uuid().safeParse(participantId).success) throw new ApiError(404, "Percakapan tidak ditemukan.")
  const query = { where: { participantId, fromSender: true, ...activeLegacyMessage }, select: { id: true } } as const
  const exists = anonymous
    ? await prisma.anonymousCounselingMessage.findFirst(query)
    : await prisma.counselingMessage.findFirst(query)
  if (!exists) throw new ApiError(404, "Percakapan tidak ditemukan.")
  return { participantId, anonymous }
}

async function readMessages(topic: Topic | null, before: string | null, viewerId: string) {
  if (!topic) {
    if (before) throw new ApiError(404, "Pesan tidak ditemukan.")
    return { messages: [], next: null }
  }
  const { participantId, anonymous } = topic
  if (before) {
    const query = { where: { id: before, participantId, ...activeLegacyMessage, hiddenFor: { none: { userId: viewerId } } }, select: { id: true } } as const
    const cursor = anonymous
      ? await prisma.anonymousCounselingMessage.findFirst(query)
      : await prisma.counselingMessage.findFirst(query)
    if (!cursor) throw new ApiError(404, "Pesan tidak ditemukan.")
  }
  const query = {
    where: { participantId, ...activeLegacyMessage, hiddenFor: { none: { userId: viewerId } } },
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
    ...(before ? { cursor: { id: before }, skip: 1 } : {}),
    take: 51,
    select: { id: true, fromSender: true, body: true, withdrawnAt: true } as const,
  }
  const rows = anonymous
    ? await prisma.anonymousCounselingMessage.findMany(query)
    : await prisma.counselingMessage.findMany(query)
  const messages = rows.slice(0, 50)
  const next = rows.length > 50 ? messages.at(-1)?.id : null
  return { messages: messages.reverse().map(({ withdrawnAt, ...row }) => ({ ...row, body: withdrawnAt ? withdrawnText : row.body || "[Lampiran: buka SIPINTAR terbaru]" })), next }
}

async function inbox() {
  // Anonymous rows never join the owner, even on the counseling server path.
  const [named, anonymous] = await Promise.all([
    prisma.user.findMany({
      where: { counselingThreadMessages: { some: { fromSender: true, ...activeLegacyMessage } } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true, linkedStudent: { select: { schoolClass: { select: { name: true } } } } },
    }),
    prisma.anonymousCounselingThread.findMany({
      where: { messages: { some: { fromSender: true, ...activeLegacyMessage } } },
      orderBy: { id: "asc" },
      select: { id: true },
    }),
  ])
  return { threads: [
    ...named.map(({ id, name, linkedStudent }) => ({ id, name, className: linkedStudent?.schoolClass.name ?? null })),
    ...anonymous.map(({ id }) => ({
      id: "anon:" + id, name: "Anonim · " + id.slice(0, 8).toUpperCase(), className: null, anonymous: true,
    })),
  ] }
}

async function unread(ownerId: string) {
  const [named, anonymous] = await Promise.all([
    prisma.counselingMessage.findFirst({
      where: { participantId: ownerId, fromSender: false, readByParticipant: false, withdrawnAt: null, ...activeLegacyMessage, hiddenFor: { none: { userId: ownerId } } }, select: { id: true },
    }),
    prisma.anonymousCounselingMessage.findFirst({
      where: { participant: { ownerId }, fromSender: false, readByParticipant: false, withdrawnAt: null, ...activeLegacyMessage, hiddenFor: { none: { userId: ownerId } } }, select: { id: true },
    }),
  ])
  return { named: Boolean(named), anonymous: Boolean(anonymous) }
}

async function markRead(ownerId: string, anonymous: boolean, through: string) {
  const topic = await ownTopic(ownerId, anonymous)
  if (!topic) throw new ApiError(404, "Pesan tidak ditemukan.")
  const { participantId } = topic
  const lookup = { where: { participantId, id: through, fromSender: false, ...activeLegacyMessage }, select: { createdAt: true } } as const
  const message = anonymous
    ? await prisma.anonymousCounselingMessage.findFirst(lookup)
    : await prisma.counselingMessage.findFirst(lookup)
  if (!message) throw new ApiError(404, "Pesan tidak ditemukan.")
  const update = {
    where: { participantId, fromSender: false, readByParticipant: false, ...activeLegacyMessage, OR: [
      { createdAt: { lt: message.createdAt } },
      { createdAt: message.createdAt, id: { lte: through } },
    ] },
    data: { readByParticipant: true },
  }
  if (anonymous) await prisma.anonymousCounselingMessage.updateMany(update)
  else await prisma.counselingMessage.updateMany(update)
  return { saved: true }
}

export const OPTIONS = portalOptions

export function GET(request: Request) {
  return portalResponse(request, async () => {
    const actor = await chatActor()
    const params = new URL(request.url).searchParams
    const mode = params.get("mode")
    const before = params.get("before")
    const requested = params.get("threadId")

    if (mode === "access") return { canReply: await counselingAccess() }
    if (mode === "reply") {
      await requireCounselor()
      return requested === null ? inbox() : readMessages(await replyTopic(requested), before, actor.id)
    }

    const user = await requireUser()
    if (requested !== null || params.has("studentId")) throw new ApiError(400, "Permintaan percakapan tidak valid.")
    if (mode === "unread") return unread(user.id)
    if (mode !== null && mode !== "anonymous") throw new ApiError(400, "Permintaan percakapan tidak valid.")
    return readMessages(await ownTopic(user.id, mode === "anonymous"), before, actor.id)
  })
}

export function POST(request: Request) {
  return portalResponse(request, async () => {
    verifyPortalWrite(request)
    await chatActor()
    const user = await requireUser()
    const parsed = input.safeParse(await request.json().catch(() => null))
    if (!parsed.success) throw new ApiError(400, "Permintaan Curhat tidak valid.")
    if ("action" in parsed.data) return markRead(user.id, parsed.data.anonymous, parsed.data.through)
    const { threadId, body, requestId, anonymous } = parsed.data
    let topic: Topic
    if (threadId) {
      await requireCounselor()
      topic = await replyTopic(threadId)
    } else if (anonymous) {
      const thread = await prisma.anonymousCounselingThread.upsert({
        where: { ownerId: user.id }, create: { ownerId: user.id }, update: {}, select: { id: true },
      })
      topic = { participantId: thread.id, anonymous: true }
    } else {
      topic = { participantId: user.id, anonymous: false }
    }
    const ownerId = topic.anonymous
      ? (await prisma.anonymousCounselingThread.findUniqueOrThrow({ where: { id: topic.participantId }, select: { ownerId: true } })).ownerId
      : topic.participantId
    const fromSender = !threadId
    const { participantId } = topic
    return prisma.$transaction(async (tx) => {
      const key = { authorId_requestId: { authorId: user.id, requestId } }
      const select = { participantId: true, body: true, fromSender: true } as const
      const existing = topic.anonymous
        ? await tx.anonymousCounselingMessage.findUnique({ where: key, select })
        : await tx.counselingMessage.findUnique({ where: key, select })
      if (existing) {
        if (existing.participantId !== participantId || existing.body !== body || existing.fromSender !== fromSender)
          throw new ApiError(409, "Permintaan sudah digunakan.")
        return { saved: true }
      }
      const stream = { ownerId, anonymous: topic.anonymous }
      const orderBy = [{ createdAt: "desc" as const }, { id: "desc" as const }]
      let conversation = await tx.counselingConversation.findFirst({
        where: { ...stream, deletedAt: null }, orderBy, select: { id: true },
      })
      if (!conversation) {
        const last = await tx.counselingConversation.findFirst({
          where: stream, orderBy, select: { id: true, deletedAt: true },
        })
        if (last && !last.deletedAt) conversation = last
        else {
          if (last && !fromSender)
            throw new ApiError(404, "Percakapan tidak ditemukan.")
          const legacyKey = topic.anonymous ? "legacy-anonymous" : "legacy-named"
          const requestId = last ? legacyKey + ":" + last.id : legacyKey
          await tx.counselingConversation.createMany({
            data: { ...stream, requestId }, skipDuplicates: true,
          })
          conversation = await tx.counselingConversation.findUniqueOrThrow({
            where: { ownerId_requestId: { ownerId, requestId } }, select: { id: true },
          })
        }
      }
      await lockChatConversation(tx, conversation.id)
      if (!(await tx.counselingConversation.findUnique({
        where: { id: conversation.id, deletedAt: null }, select: { id: true },
      }))) throw new ApiError(404, "Percakapan tidak ditemukan.")
      const query = {
        where: key,
        create: { participantId, conversationId: conversation.id, authorId: user.id, requestId, body, fromSender, readByParticipant: fromSender, readByCounselor: !fromSender },
        update: {},
        select,
      } as const
      const message = topic.anonymous
        ? await tx.anonymousCounselingMessage.upsert(query)
        : await tx.counselingMessage.upsert(query)
      if (message.participantId !== participantId || message.body !== body || message.fromSender !== fromSender) {
        throw new ApiError(409, "Permintaan sudah digunakan.")
      }
      return { saved: true }
    })
  })
}
