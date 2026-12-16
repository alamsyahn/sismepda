import { z } from "zod"

const endpoint = z.string().max(1500).refine((value) => {
  try {
    const url = new URL(value)
    const host = url.hostname
    return (
      url.href === value &&
      url.protocol === "https:" && !url.port && !url.username && !url.password &&
      !url.hash && url.pathname.length > 1 &&
      (host === "fcm.googleapis.com" ||
        host === "updates.push.services.mozilla.com" ||
        host.endsWith(".push.apple.com") ||
        host.endsWith(".notify.windows.com"))
    )
  } catch {
    return false
  }
})

const subscription = {
  endpoint,
  auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
}
export const pushCommand = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("register"), ...subscription }),
  z.strictObject({ action: z.literal("status"), ...subscription }),
  z.strictObject({ action: z.literal("remove"), ...subscription }),
])
