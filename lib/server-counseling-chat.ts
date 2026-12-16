import { createHash } from "node:crypto"
import { prisma } from "./prisma"
import { ApiError } from "./api-errors"
import { getAuthorizationContext } from "./rbac-access"
import {
  anonymousLabel,
  counselingRights,
  withdrawnText,
  type chatCommand,
} from "./counseling-chat"
import type { z } from "zod"
import type { Prisma } from "@/app/generated/prisma/client"

const attachmentSelect = {
  id: true,
  kind: true,
  mimeType: true,
  size: true,
  name: true,
} as const
const selection = {
  id: true,
  conversationId: true,
  authorId: true,
  body: true,
  fromSender: true,
  readByParticipant: true,
  readByCounselor: true,
  createdAt: true,
  version: true,
  editedAt: true,
  withdrawnAt: true,
  fingerprint: true,
  attachments: { select: attachmentSelect },
} as const
export type ChatActor = Awaited<ReturnType<typeof chatActor>>
export async function chatActor() {
  const context = await getAuthorizationContext()
  const rights = counselingRights(context)
  if (rights.guardian)
    throw new ApiError(403, "Ruang Curhat tidak tersedia untuk akun wali.")
  return { id: context.user.id, ...rights }
}
export async function chatTopic(actor: ChatActor, id: string, includeDeleted = false) {
  const topic = await prisma.counselingConversation.findUnique({
    where: { id },
    select: { id: true, ownerId: true, anonymous: true, deletedAt: true },
  })
  if (!topic || (!includeDeleted && topic.deletedAt) || (topic.ownerId !== actor.id && !actor.counselor))
    throw new ApiError(404, "Percakapan tidak ditemukan.")
  return topic
}
type Topic = Awaited<ReturnType<typeof chatTopic>>
export const activeChatMessage = {
  deletedAt: null,
  conversation: { deletedAt: null },
} as const
export const activeLegacyMessage = {
  deletedAt: null,
  AND: [{ OR: [{ conversationId: null }, { conversation: { deletedAt: null } }] }],
}
function hidden(actor: ChatActor, topic: Topic) {
  return topic.ownerId === actor.id
    ? { hiddenFor: { none: { userId: actor.id } } }
    : {}
}
export function chatMessageVisibility(actor: ChatActor, topic: Topic) {
  return { conversationId: topic.id, ...activeChatMessage, ...hidden(actor, topic) }
}
export async function chatMessage(actor: ChatActor, topic: Topic, id: string) {
  const query = {
    where: { id, ...chatMessageVisibility(actor, topic) },
    select: selection,
  }
  const row = topic.anonymous
    ? await prisma.anonymousCounselingMessage.findFirst(query)
    : await prisma.counselingMessage.findFirst(query)
  if (!row) throw new ApiError(404, "Pesan tidak ditemukan.")
  return row
}
export async function listChatMessages(
  actor: ChatActor,
  topic: Topic,
  before?: string | null,
) {
  if (before) await chatMessage(actor, topic, before)
  const staff = actor.counselor && topic.ownerId !== actor.id
  const query = {
    where: chatMessageVisibility(actor, topic),
    select: selection,
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
    take: 51,
    ...(before ? { cursor: { id: before }, skip: 1 } : {}),
  }
  const [rows, alias] = await Promise.all([
    topic.anonymous
      ? prisma.anonymousCounselingMessage.findMany(query)
      : prisma.counselingMessage.findMany(query),
    staff && topic.anonymous
      ? prisma.counselingConversation.findUnique({
          where: { id: topic.id, deletedAt: null },
          select: { staffAlias: true },
        })
      : null,
  ])
  const visible = rows.slice(0, 50)
  const authorIds = staff
    ? [...new Set(visible.filter((row) => !row.fromSender).map((row) => row.authorId))]
    : []
  const authors = authorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: authorIds } },
        select: { id: true, name: true },
      })
    : []
  const authorNames = new Map(authors.map(({ id, name }) => [id, name]))
  return {
    ...(alias ?? {}),
    messages: visible.reverse().map((row) => ({
      id: row.id,
      fromSender: row.fromSender,
      read: row.fromSender ? row.readByCounselor : row.readByParticipant,
      body: row.withdrawnAt ? withdrawnText : row.body,
      createdAt: row.createdAt.toISOString(),
      version: row.version,
      edited: row.editedAt !== null,
      withdrawn: row.withdrawnAt !== null,
      canEdit: row.authorId === actor.id && row.fromSender && !row.withdrawnAt,
      canHide: topic.ownerId === actor.id,
      canDelete: staff && row.fromSender,
      ...(staff && !row.fromSender ? { counselorName: authorNames.get(row.authorId) } : {}),
      canWithdraw:
        staff &&
        row.authorId === actor.id &&
        !row.fromSender &&
        !row.withdrawnAt,
      canHistory: actor.history,
      attachments: row.withdrawnAt ? [] : row.attachments,
    })),
    next: rows.length > 50 ? (visible[0]?.id ?? null) : null,
  }
}
export async function chatUnread(actor: ChatActor) {
  const own = {
    fromSender: false,
    readByParticipant: false,
    withdrawnAt: null,
    hiddenFor: { none: { userId: actor.id } },
    deletedAt: null,
    conversation: { ownerId: actor.id, deletedAt: null },
  }
  const staff = {
    fromSender: true,
    readByCounselor: false,
    withdrawnAt: null,
    deletedAt: null,
    conversation: { ownerId: { not: actor.id }, deletedAt: null },
  }
  const where = actor.counselor ? { OR: [own, staff] } : own
  const [named, anonymous] = await Promise.all([
    prisma.counselingMessage.count({ where }),
    prisma.anonymousCounselingMessage.count({ where }),
  ])
  return { count: named + anonymous }
}
export async function chatThreads(
  actor: ChatActor,
  staff: boolean,
  filter: string,
  search: string,
) {
  if (staff && !actor.counselor)
    throw new ApiError(403, "Hanya tim konseling berwenang.")
  const where = {
    deletedAt: null,
    ...(staff ? {} : { ownerId: actor.id }),
    ...(filter === "anonymous"
      ? { anonymous: true }
      : filter === "identity"
        ? { anonymous: false }
        : {}),
    ...(staff
      ? {
          OR: [
            { namedMessages: { some: { fromSender: true } } },
            { anonymousMessages: { some: { fromSender: true } } },
          ],
        }
      : {}),
  }
  // Intentionally split queries: anonymous threads NEVER select/join the owner.
  const [anonymous, named] = await Promise.all([
    prisma.counselingConversation.findMany({
      where: {
        ...where,
        anonymous: true,
        ...(filter === "identity" ? { id: { in: [] } } : {}),
      },
      select: { id: true, anonymous: true, createdAt: true, staffAlias: staff },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
    prisma.counselingConversation.findMany({
      where: {
        ...where,
        anonymous: false,
        ...(filter === "anonymous" ? { id: { in: [] } } : {}),
        ...(search
          ? { owner: { name: { contains: search, mode: "insensitive" } } }
          : {}),
      },
      select: {
        id: true,
        anonymous: true,
        createdAt: true,
        owner: {
          select: {
            name: true,
            linkedStudent: {
              select: { schoolClass: { select: { name: true } } },
            },
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
  ])
  const entries = [
    ...anonymous.map((row) => ({
      ...row,
      name: anonymousLabel(row.id),
      className: null as string | null,
    })),
    ...named.map(({ owner, ...row }) => ({
      ...row,
      staffAlias: null,
      name: staff ? owner.name : "Dengan identitas",
      className: staff ? (owner.linkedStudent?.schoolClass.name ?? null) : null,
    })),
  ]
  const searchTerm = search.toLowerCase()
  const threads = await Promise.all(
    entries.map(async (row) => {
      // A thread can be removed between the inbox query and this lookup.
      const topic = await prisma.counselingConversation.findUnique({
        where: { id: row.id, deletedAt: null },
        select: { id: true, ownerId: true, anonymous: true, deletedAt: true },
      })
      if (!topic) return null
      const participant = topic.ownerId === actor.id
      const staffAlias = staff && !participant ? row.staffAlias : null
      if (
        row.anonymous &&
        searchTerm &&
        ![row.name, staffAlias].some((label) =>
          label?.toLowerCase().includes(searchTerm),
        )
      )
        return null
      const query = {
        where: {
          ...chatMessageVisibility(actor, topic),
          withdrawnAt: null,
        },
        orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
        select: { fromSender: true, createdAt: true },
        take: 1,
      }
      const last = row.anonymous
        ? await prisma.anonymousCounselingMessage.findMany(query)
        : await prisma.counselingMessage.findMany(query)
      const count = {
        where: {
          ...chatMessageVisibility(actor, topic),
          withdrawnAt: null,
          fromSender: !participant,
          ...(participant
            ? { readByParticipant: false }
            : { readByCounselor: false }),
        },
      }
      const unread = row.anonymous
        ? await prisma.anonymousCounselingMessage.count(count)
        : await prisma.counselingMessage.count(count)
      return {
        id: row.id,
        anonymous: row.anonymous,
        participant,
        name: row.name,
        ...(staff && !participant && row.anonymous ? { staffAlias } : {}),
        className: row.className,
        unread,
        needsReply: !participant && !!last[0]?.fromSender,
        lastAt: (last[0]?.createdAt ?? row.createdAt).toISOString(),
      }
    }),
  )
  return {
    threads: threads
      .filter((thread) => thread !== null)
      .sort((a, b) => b.lastAt.localeCompare(a.lastAt)),
    canHistory: actor.history,
  }
}
export type ChatFile = {
  kind: string
  mimeType: string
  size: number
  name: string
  content: Uint8Array<ArrayBuffer>
}
const fingerprint = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex")
// Current and legacy sends use the same lock as conversation deletion.
export async function lockChatConversation(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"counseling:" + id}, 0))::text`
}
export async function executeChat(
  actor: ChatActor,
  command: z.infer<typeof chatCommand>,
  file?: ChatFile,
) {
  if (command.action === "start") {
    const row = await prisma.counselingConversation.upsert({
      where: {
        ownerId_requestId: { ownerId: actor.id, requestId: command.requestId },
      },
      create: {
        ownerId: actor.id,
        anonymous: command.anonymous,
        requestId: command.requestId,
      },
      update: {},
      select: { id: true, anonymous: true, deletedAt: true },
    })
    if (row.anonymous !== command.anonymous)
      throw new ApiError(409, "Permintaan sudah digunakan.")
    if (row.deletedAt) throw new ApiError(404, "Percakapan tidak ditemukan.")
    return { saved: true, id: row.id, anonymous: row.anonymous }
  }
  const topic = await chatTopic(actor, command.conversationId, command.action === "delete-conversation")
  const owner = topic.ownerId === actor.id
  if (
    command.action === "set-alias" ||
    command.action === "delete-message" ||
    command.action === "delete-conversation"
  ) {
    if (owner || !actor.counselor)
      throw new ApiError(403, "Hanya tim konseling berwenang.")
    if (command.action === "delete-conversation") {
      await prisma.$transaction(async (tx) => {
        await lockChatConversation(tx, topic.id)
        await tx.counselingConversation.updateMany({
          where: { id: topic.id, deletedAt: null },
          data: { deletedAt: new Date() },
        })
      })
    } else if (command.action === "set-alias") {
      if (!topic.anonymous) throw new ApiError(400, "Alias hanya untuk percakapan anonim.")
      const staffAlias = command.alias || null
      const updated = await prisma.counselingConversation.updateMany({
        where: {
          id: topic.id,
          deletedAt: null,
          ...(staffAlias === null ? { staffAlias: { not: null } } : { OR: [{ staffAlias: null }, { staffAlias: { not: staffAlias } }] }),
        },
        data: { staffAlias, staffAliasVersion: { increment: 1 } },
      })
      if (!updated.count) await chatTopic(actor, topic.id)
    } else {
      const where = { id: command.messageId, conversationId: topic.id, fromSender: true }
      const row = topic.anonymous
        ? await prisma.anonymousCounselingMessage.findFirst({ where, select: { id: true } })
        : await prisma.counselingMessage.findFirst({ where, select: { id: true } })
      if (!row) throw new ApiError(404, "Pesan siswa tidak ditemukan.")
      const query = { where: { ...where, ...activeChatMessage }, data: { deletedAt: new Date() } }
      if (topic.anonymous) await prisma.anonymousCounselingMessage.updateMany(query)
      else await prisma.counselingMessage.updateMany(query)
    }
    return { saved: true }
  }
  if (command.action === "send") {
    if (!command.body && !file)
      throw new ApiError(400, "Tulis pesan atau pilih lampiran.")
    if (file && topic.anonymous && !command.attachmentConsent)
      throw new ApiError(
        400,
        "Konfirmasi risiko identitas lampiran sebelum mengirim.",
      )
    const digest = fingerprint({
      conversationId: topic.id,
      body: command.body,
      file: file
        ? {
            kind: file.kind,
            hash: createHash("sha256").update(file.content).digest("hex"),
          }
        : null,
    })
    return prisma.$transaction(async (tx) => {
      await lockChatConversation(tx, topic.id)
      if (!(await tx.counselingConversation.findUnique({
        where: { id: topic.id, deletedAt: null },
        select: { id: true },
      }))) throw new ApiError(404, "Percakapan tidak ditemukan.")
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${actor.id + ":" + command.requestId}, 0))::text`
      const key = {
        authorId_requestId: {
          authorId: actor.id,
          requestId: command.requestId,
        },
      }
      const [existingNamed, existingAnon] = await Promise.all([
        tx.counselingMessage.findUnique({
          where: key,
          select: { fingerprint: true },
        }),
        tx.anonymousCounselingMessage.findUnique({
          where: key,
          select: { fingerprint: true },
        }),
      ])
      const existing = existingNamed ?? existingAnon
      if (existing) {
        if (existing.fingerprint !== digest)
          throw new ApiError(409, "Permintaan sudah digunakan.")
        return { saved: true }
      }
      // Resolve legacy anonymous participant server-side, never expose its owner mapping.
      const participantId = topic.anonymous
        ? (
            await tx.anonymousCounselingThread.upsert({
              where: { ownerId: topic.ownerId },
              create: { ownerId: topic.ownerId },
              update: {},
              select: { id: true },
            })
          ).id
        : topic.ownerId
      const data = {
        participantId,
        conversationId: topic.id,
        authorId: actor.id,
        requestId: command.requestId,
        body: command.body,
        fromSender: owner,
        readByParticipant: owner,
        readByCounselor: !owner,
        fingerprint: digest,
        ...(file ? { attachments: { create: file } } : {}),
      }
      // Unique author/request key makes concurrent retries atomic; re-check the stored fingerprint.
      const row = topic.anonymous
        ? await tx.anonymousCounselingMessage.upsert({
            where: key,
            create: data,
            update: {},
            select: { fingerprint: true },
          })
        : await tx.counselingMessage.upsert({
            where: key,
            create: data,
            update: {},
            select: { fingerprint: true },
          })
      if (row.fingerprint !== digest)
        throw new ApiError(409, "Permintaan sudah digunakan.")
      return { saved: true }
    })
  }

  if (command.action === "read") {
    const through = await chatMessage(actor, topic, command.through)
    const where = {
      ...chatMessageVisibility(actor, topic),
      fromSender: !owner,
      OR: [
        { createdAt: { lt: through.createdAt } },
        { createdAt: through.createdAt, id: { lte: through.id } },
      ],
    }
    const data = owner ? { readByParticipant: true } : { readByCounselor: true }
    if (topic.anonymous)
      await prisma.anonymousCounselingMessage.updateMany({ where, data })
    else await prisma.counselingMessage.updateMany({ where, data })
    return { saved: true }
  }
  if (command.action === "hide" && owner) {
    const found = await prisma.counselingHiddenMessage.findFirst({
      where: {
        userId: actor.id,
        ...(topic.anonymous
          ? {
              anonymousMessage: {
                id: command.messageId,
                conversationId: topic.id,
              },
            }
          : {
              namedMessage: { id: command.messageId, conversationId: topic.id },
            }),
      },
      select: { id: true },
    })
    if (found) return { saved: true }
  }
  const row = await chatMessage(actor, topic, command.messageId)
  const messageRef = topic.anonymous
    ? { anonymousMessageId: row.id }
    : { namedMessageId: row.id }
  if (command.action === "hide") {
    if (!owner)
      throw new ApiError(403, "Hanya untuk tampilan akun pemilik percakapan.")
    if (topic.anonymous)
      await prisma.counselingHiddenMessage.upsert({
        where: {
          userId_anonymousMessageId: {
            userId: actor.id,
            anonymousMessageId: row.id,
          },
        },
        create: { userId: actor.id, ...messageRef },
        update: {},
      })
    else
      await prisma.counselingHiddenMessage.upsert({
        where: {
          userId_namedMessageId: { userId: actor.id, namedMessageId: row.id },
        },
        create: { userId: actor.id, ...messageRef },
        update: {},
      })
    return { saved: true }
  }
  if (command.action === "withdraw") {
    if (
      owner ||
      !actor.counselor ||
      row.authorId !== actor.id ||
      row.fromSender
    )
      throw new ApiError(403, "Hanya dapat menarik balasan sendiri.")
    if (row.withdrawnAt) return { saved: true }
    const query = {
      where: { id: row.id, version: command.version, withdrawnAt: null, ...activeChatMessage },
      data: { withdrawnAt: new Date(), version: { increment: 1 } },
    }
    const updated = topic.anonymous
      ? await prisma.anonymousCounselingMessage.updateMany(query)
      : await prisma.counselingMessage.updateMany(query)
    if (!updated.count)
      throw new ApiError(409, "Pesan berubah. Muat ulang dahulu.")
    return { saved: true }
  }
  if (!owner || !row.fromSender || row.authorId !== actor.id || row.withdrawnAt)
    throw new ApiError(
      403,
      "Hanya dapat mengedit pesan sendiri yang masih tersedia.",
    )
  const digest = fingerprint(command)
  return prisma.$transaction(async (tx) => {
    const prior = await tx.counselingRevision.findUnique({
      where: {
        actorId_requestId: { actorId: actor.id, requestId: command.requestId },
      },
      select: { fingerprint: true },
    })
    if (prior) {
      if (prior.fingerprint !== digest)
        throw new ApiError(409, "Permintaan sudah digunakan.")
      return { saved: true }
    }
    const query = {
      where: {
        id: row.id,
        version: command.version,
        withdrawnAt: null,
        ...activeChatMessage,
        hiddenFor: { none: { userId: actor.id } },
      },
      data: {
        body: command.body,
        editedAt: new Date(),
        version: { increment: 1 },
      },
    }
    const updated = topic.anonymous
      ? await tx.anonymousCounselingMessage.updateMany(query)
      : await tx.counselingMessage.updateMany(query)
    if (!updated.count)
      throw new ApiError(409, "Pesan berubah. Muat ulang dahulu.")
    await tx.counselingRevision.create({
      data: {
        ...messageRef,
        actorId: actor.id,
        requestId: command.requestId,
        fingerprint: digest,
        version: row.version,
        body: row.body,
      },
    })
    return { saved: true }
  })
}
export async function chatHistory(actor: ChatActor, topic: Topic, id: string) {
  if (!actor.history)
    throw new ApiError(403, "Riwayat memerlukan izin khusus tim konseling.")
  const row = await chatMessage(actor, topic, id)
  const versions = await prisma.counselingRevision.findMany({
    where: topic.anonymous
      ? { anonymousMessageId: id }
      : { namedMessageId: id },
    orderBy: { version: "asc" },
    select: { version: true, body: true, createdAt: true },
  })
  return {
    versions: [
      ...versions.map((v) => ({ ...v, createdAt: v.createdAt.toISOString() })),
      {
        version: row.version,
        body: row.body,
        createdAt: (row.editedAt ?? row.createdAt).toISOString(),
      },
    ],
    withdrawn: !!row.withdrawnAt,
  }
}
