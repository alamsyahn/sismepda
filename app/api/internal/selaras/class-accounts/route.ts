import { createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import { ApiError, describeAuthFailure } from "@/lib/api-errors"
import {
  mutateClassAccount,
  parseCredentialPayload,
  readClassAccounts,
  smallCredentialPayload,
} from "@/lib/server-class-accounts"

const headers = { "Cache-Control": "private, no-store" }
const identity = {
  id: z.string().min(1).max(100),
  credentialVersion: z.number().int().nonnegative(),
}
const envelope = z.strictObject({
  actor: z.strictObject(identity),
  expiresAt: z.number().int(),
  request: z.discriminatedUnion("operation", [
    z.strictObject({
      operation: z.literal("roster"),
      criteria: z.record(z.string(), z.unknown()).optional(),
    }),
    z.strictObject({ operation: z.literal("mutate"), command: z.record(z.string(), z.unknown()) }),
  ]),
})

export async function POST(request: Request) {
  try {
    const key = process.env.SELARAS_CLASS_ACCOUNTS_KEY
    const signature = request.headers.get("authorization")?.match(/^Selaras-Class-Accounts ([0-9a-f]{64})$/)?.[1]
    if (!key || !/^[0-9a-f]{64}$/.test(key) || !signature || request.headers.has("origin"))
      throw new ApiError(401, "Identitas layanan tidak valid.")
    const payload = await smallCredentialPayload(request)
    const expected = createHmac("sha256", Buffer.from(key, "hex"))
      .update("selaras/class-accounts/v1\n").update(payload).digest()
    if (!timingSafeEqual(expected, Buffer.from(signature, "hex")))
      throw new ApiError(401, "Identitas layanan tidak valid.")

    const parsed = envelope.safeParse(parseCredentialPayload(payload))
    const now = Date.now()
    if (!parsed.success || parsed.data.expiresAt <= now || parsed.data.expiresAt > now + 30_000)
      throw new ApiError(401, "Identitas layanan tidak valid.")
    const { actor, request: operation } = parsed.data
    const data = operation.operation === "roster"
      ? await readClassAccounts(actor, operation.criteria)
      : await mutateClassAccount(operation.command, actor)
    return Response.json(data, { headers })
  } catch (error) {
    const failure = describeAuthFailure(error)
    return Response.json({ error: failure.error }, { headers, status: failure.status })
  }
}
