import type { AuthorizationContext } from "./rbac-access"

/** UI capabilities only; every destination still applies its server guard. */
export function sipintarCapabilities(context: AuthorizationContext, hasStudent: boolean) {
  return {
    student: hasStudent,
    scan: context.grants.has("scan.uks.use") && context.grants.has("euks.visits.create"),
    nutrition: context.grants.has("euks.measurements.read"),
    overview: context.grants.has("euks.overview.read"),
    summary: context.grants.has("euks.measurements.read") || context.grants.has("euks.overview.read"),
    profile: context.grants.has("euks.content.read"),
    magazineManage: context.grants.has("euks.content.read") && context.grants.has("euks.magazines.manage"),
    counselingReply: context.roles.some(role => role.key === "tim_konseling"
      && role.permissionKeys.includes("euks.counseling.manage")),
  }
}
