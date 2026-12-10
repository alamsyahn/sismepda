import { chatActor } from "@/lib/server-counseling-chat"
import { counselingRevision } from "@/lib/server-counseling-revision"
import { portalHeaders, portalOptions, portalResponse } from "@/lib/server-euks-portal"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const OPTIONS = portalOptions

export async function GET(request: Request) {
  try {
    const actor = await chatActor()
    let revision = await counselingRevision(actor)
    const encoder = new TextEncoder()
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    let finish = () => {}
    const stop = () => {
      if (stopped) return
      stopped = true
      clearTimeout(timer)
      request.signal.removeEventListener("abort", stop)
      finish()
    }
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        finish = () => controller.close()
        const send = (value: string) => controller.enqueue(encoder.encode(value))
        const expires = Date.now() + 25000
        const tick = async () => {
          try {
            if (stopped) return
            // Bound the session/RBAC snapshot; EventSource reconnects and
            // authenticates again, including after account/permission changes.
            if (Date.now() >= expires) return stop()
            const next = await counselingRevision(actor)
            if (stopped) return
            send(next !== revision ? 'event: refresh\ndata: {}\n\n' : ': keepalive\n\n')
            revision = next
            timer = setTimeout(tick, 1000)
          } catch {
            stop()
          }
        }
        request.signal.addEventListener("abort", stop, { once: true })
        if (request.signal.aborted) return stop()
        send('retry: 1000\nevent: refresh\ndata: {}\n\n')
        timer = setTimeout(tick, 1000)
      },
      cancel() {
        finish = () => {}
        stop()
      },
    })
    const headers = portalHeaders(request)
    headers.set("Content-Type", "text/event-stream")
    headers.set("X-Accel-Buffering", "no")
    return new Response(stream, { headers })
  } catch (error) {
    return portalResponse(request, async () => { throw error })
  }
}
