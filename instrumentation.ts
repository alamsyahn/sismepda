export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.SIPINTAR_PUSH_WORKER !== "1")
    return
  const { startCounselingPush } = await import("./lib/server-counseling-push")
  startCounselingPush()
}
