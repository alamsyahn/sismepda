import { z } from "zod"
import { ApiError } from "@/lib/api-errors"
import { chatCommand, chatId, messageId } from "@/lib/counseling-chat"
import {
  chatActor,
  chatHistory,
  chatThreads,
  chatTopic,
  chatUnread,
  executeChat,
  listChatMessages,
} from "@/lib/server-counseling-chat"
import { getUploadPolicy } from "@/lib/server-upload-policy"
import { readChatPayload } from "@/lib/server-counseling-upload"
import {
  portalOptions,
  portalResponse,
  verifyPortalWrite,
} from "@/lib/server-euks-portal"
const searchInput = z.strictObject({
  action: z.literal("search"),
  staff: z.boolean(),
  filter: z.enum(["all", "anonymous", "identity"]),
  query: z.string().trim().max(80),
})
export const OPTIONS = portalOptions
export function GET(request: Request) {
  return portalResponse(request, async () => {
    const actor = await chatActor()
    const params = new URL(request.url).searchParams
    const view = params.get("view") ?? "threads"
    const allowed =
      view === "threads"
        ? ["view", "staff", "filter"]
        : view === "unread"
          ? ["view"]
          : view === "history"
            ? ["view", "conversationId", "messageId"]
            : ["view", "conversationId", "before"]
    if (
      [...params.keys()].some(
        (key) => !allowed.includes(key) || params.getAll(key).length !== 1,
      )
    )
      throw new ApiError(400, "Permintaan tidak valid.")
    if (view === "unread") return chatUnread(actor)
    if (view === "threads") {
      const staff = params.get("staff")
      const filter = params.get("filter") ?? "all"
      if (
        (staff !== null && staff !== "1") ||
        !["all", "anonymous", "identity"].includes(filter)
      )
        throw new ApiError(400, "Filter tidak valid.")
      const result = await chatThreads(actor, staff === "1", filter, "")
      const policy = await getUploadPolicy("euks.counseling.attachment")
      return { ...result, maxAttachmentBytes: policy.maxBytes }
    }
    if (
      !["messages", "history"].includes(view) ||
      !chatId.safeParse(params.get("conversationId")).success
    )
      throw new ApiError(400, "Percakapan tidak valid.")
    const topic = await chatTopic(actor, params.get("conversationId")!)
    if (view === "history") {
      if (!messageId.safeParse(params.get("messageId")).success)
        throw new ApiError(400, "Pesan tidak valid.")
      return chatHistory(actor, topic, params.get("messageId")!)
    }
    const before = params.get("before")
    if (before !== null && !messageId.safeParse(before).success)
      throw new ApiError(400, "Batas pesan tidak valid.")
    return listChatMessages(actor, topic, before)
  })
}
export function POST(request: Request) {
  return portalResponse(request, async () => {
    verifyPortalWrite(request)
    const actor = await chatActor()
    const { command, file } = await readChatPayload(request)
    const search = searchInput.safeParse(command)
    if (search.success) {
      if (file) throw new ApiError(400, "Pencarian tidak menerima berkas.")
      const result = await chatThreads(
        actor,
        search.data.staff,
        search.data.filter,
        search.data.query,
      )
      const policy = await getUploadPolicy("euks.counseling.attachment")
      return { ...result, maxAttachmentBytes: policy.maxBytes }
    }
    const parsed = chatCommand.safeParse(command)
    if (!parsed.success || (file && parsed.data.action !== "send"))
      throw new ApiError(400, "Permintaan tidak valid.")
    return executeChat(actor, parsed.data, file)
  })
}
