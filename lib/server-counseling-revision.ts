import { prisma } from "./prisma"
import type { ChatActor } from "./server-counseling-chat"

// Read only metadata, including legacy/native writers. No message bodies or
// anonymous owner mappings are selected or sent over the event stream.
export async function counselingRevision(actor: ChatActor) {
  const own = {
    conversation: { ownerId: actor.id },
    hiddenFor: { none: { userId: actor.id } },
  }
  const query = {
    by: ["fromSender", "readByCounselor", "readByParticipant"] as [
      "fromSender", "readByCounselor", "readByParticipant",
    ],
    where: actor.counselor
      ? { OR: [own, { conversation: { ownerId: { not: actor.id } } }] }
      : own,
    _count: { _all: true as const },
    _sum: { version: true as const },
    _max: { createdAt: true as const, editedAt: true as const, withdrawnAt: true as const },
    orderBy: [
      { fromSender: "asc" as const },
      { readByCounselor: "asc" as const },
      { readByParticipant: "asc" as const },
    ],
  }
  return JSON.stringify(await Promise.all([
    prisma.counselingMessage.groupBy(query),
    prisma.anonymousCounselingMessage.groupBy(query),
  ]))
}
