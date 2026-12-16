import { ApiError, describeAuthFailure } from "@/lib/api-errors"
import { prisma } from "@/lib/prisma"
import { chatId } from "@/lib/counseling-chat"
import { chatActor, chatTopic, chatMessageVisibility } from "@/lib/server-counseling-chat"
import { portalHeaders, portalOptions } from "@/lib/server-euks-portal"
export const OPTIONS = portalOptions
export async function GET(request: Request) {
  const headers = portalHeaders(request)
  headers.set("X-Content-Type-Options", "nosniff")
  headers.set("Content-Security-Policy", "default-src 'none'; sandbox")
  headers.set("Referrer-Policy", "no-referrer")
  try {
    const actor = await chatActor()
    const params = new URL(request.url).searchParams
    if (
      [...params.keys()].some((key) => key !== "id") ||
      params.getAll("id").length !== 1 ||
      !chatId.safeParse(params.get("id")).success
    )
      throw new ApiError(400, "Lampiran tidak valid.")
    const item = await prisma.counselingAttachment.findUnique({
      where: { id: params.get("id")! },
      select: {
        id: true,
        namedMessageId: true,
        anonymousMessageId: true,
        namedMessage: { select: { conversationId: true } },
        anonymousMessage: { select: { conversationId: true } },
      },
    })
    const conversationId =
      item?.namedMessage?.conversationId ??
      item?.anonymousMessage?.conversationId
    const id = item?.namedMessageId ?? item?.anonymousMessageId
    if (!item || !conversationId || !id)
      throw new ApiError(404, "Lampiran tidak ditemukan.")
    const topic = await chatTopic(actor, conversationId)
    // Bytes are loaded only after current ownership/role/hidden/withdrawn checks.
    const message = { id, ...chatMessageVisibility(actor, topic), withdrawnAt: null }
    const file = await prisma.counselingAttachment.findFirst({
      where: {
        id: item.id,
        ...(topic.anonymous ? { anonymousMessage: message } : { namedMessage: message }),
      },
      select: { content: true, mimeType: true, name: true, size: true },
    })
    if (!file) throw new ApiError(404, "Lampiran tidak tersedia.")
    headers.set("Content-Type", file.mimeType)
    headers.set("Content-Length", String(file.size))
    headers.set("Content-Disposition", `attachment; filename="${file.name}"`)
    return new Response(new Uint8Array(file.content), { headers })
  } catch (error) {
    const failure = describeAuthFailure(error)
    return Response.json(
      { error: failure.error },
      { status: failure.status, headers },
    )
  }
}
