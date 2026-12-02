export const EUKS_PORTAL_ORIGIN = "https://sipintar.smpn2blitar.sch.id"
// Keep already-open legacy clients working during the domain transition.
export const EUKS_PORTAL_LEGACY_ORIGIN = "https://uks.smpn2blitar.sch.id"

export function isEuksPortalOrigin(value: string | null): value is string {
  return value === EUKS_PORTAL_ORIGIN || value === EUKS_PORTAL_LEGACY_ORIGIN
}

export function loginDestination(value: string | null, origin: string): string {
  if (!value) return "/"
  try {
    const target = new URL(value, origin)
    if (target.origin === origin) return target.href
    if (isEuksPortalOrigin(target.origin) && target.pathname === "/" && !target.search) {
      return new URL("/", EUKS_PORTAL_ORIGIN).href
    }
  } catch {
    return "/"
  }
  return "/"
}
