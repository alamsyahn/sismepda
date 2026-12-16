import { z } from "zod"
import type { AuthorizationContext } from "./rbac-access"

export const chatId = z.uuid()
export const messageId = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
export const chatCommand = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("start"),
    anonymous: z.boolean(),
    requestId: z.uuid(),
  }),
  z.strictObject({
    action: z.literal("send"),
    conversationId: chatId,
    requestId: z.uuid(),
    body: z.string().trim().max(500),
    attachmentConsent: z.boolean().default(false),
  }),
  z.strictObject({
    action: z.literal("edit"),
    conversationId: chatId,
    messageId,
    requestId: z.uuid(),
    version: z.number().int().positive(),
    body: z.string().trim().min(1).max(500),
  }),
  z.strictObject({
    action: z.literal("hide"),
    conversationId: chatId,
    messageId,
  }),
  z.strictObject({
    action: z.literal("withdraw"),
    conversationId: chatId,
    messageId,
    version: z.number().int().positive(),
  }),
  z.strictObject({
    action: z.literal("read"),
    conversationId: chatId,
    through: messageId,
  }),
  z.strictObject({
    action: z.literal("set-alias"),
    conversationId: chatId,
    alias: z.string().trim().max(60),
  }),
  z.strictObject({
    action: z.literal("delete-message"),
    conversationId: chatId,
    messageId,
  }),
  z.strictObject({
    action: z.literal("delete-conversation"),
    conversationId: chatId,
  }),
])
export function counselingRights(context: Pick<AuthorizationContext, "roles">) {
  const guardian = context.roles.some((role) => role.key === "wali_murid")
  const counselor =
    !guardian &&
    context.roles.some(
      (role) =>
        role.key === "tim_konseling" &&
        role.permissionKeys.includes("euks.counseling.manage"),
    )
  const history =
    counselor &&
    context.roles.some((role) =>
      role.permissionKeys.includes("euks.counseling.history"),
    )
  return { guardian, counselor, history }
}
export const anonymousLabel = (id: string) =>
  `Anonim · ${id.replaceAll("-", "").slice(0, 12).toUpperCase()}`
export const withdrawnText = "Pesan ditarik oleh guru BK"
