import { mainNav, isNavGroup, canSeeNavItem } from "./nav"

/** Use the actual E-UKS registry: adding a SISMEPDA module also adds it here. */
export function sipintarWorkspaceMenu(grants: ReadonlySet<string> | readonly string[]) {
  const group = mainNav.find(entry => isNavGroup(entry) && entry.id === "e-uks")
  if (!group || !isNavGroup(group)) return []
  return group.children.filter(item => canSeeNavItem(item, { grants })).map(item => ({
    title: item.title === "Halaman Utama" ? "Profil & Statistik Lengkap" : item.title.replace("E-UKS", "UKS"),
    href: item.href, description: item.description,
  }))
}

export function workspaceTarget(value: unknown, allowed: readonly { href: string }[]) {
  if (typeof value !== "string" || value.length > 2000 || !value.startsWith("/e-uks") || /[\\\r\n#]/.test(value)) return null
  try {
    const url = new URL(value, "https://sipintar.smpn2blitar.sch.id")
    if (url.origin !== "https://sipintar.smpn2blitar.sch.id" || !allowed.some(item => item.href === url.pathname)) return null
    return url.pathname + url.search
  } catch { return null }
}
