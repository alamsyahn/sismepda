import type { AuthorizationContext } from "./rbac-access"
import { sipintarWorkspaceMenu } from "./sipintar-workspace"

/** UI capabilities only; every destination still applies its server guard. */
export function sipintarCapabilities(context: AuthorizationContext, hasStudent: boolean) {
  const guardian = context.roles.some(role => role.key === "wali_murid")
  if (guardian) return {
    guardian: true, counseling: false, student: false, scan: false, nutrition: false, overview: false,
    summary: false, workspace: false, profile: false, magazineManage: false, counselingReply: false,
  }
  return {
    guardian: false, counseling: true,
    student: hasStudent,
    scan: context.grants.has("scan.uks.use") && context.grants.has("euks.visits.create"),
    nutrition: context.grants.has("euks.measurements.read"),
    overview: context.grants.has("euks.overview.read"),
    summary: context.grants.has("euks.measurements.read") || context.grants.has("euks.overview.read"),
    workspace: (!hasStudent || context.isSystemAdmin === true) && sipintarWorkspaceMenu(context.grants).length > 0,
    profile: context.grants.has("euks.content.read"),
    magazineManage: context.grants.has("euks.content.read") && context.grants.has("euks.magazines.manage"),
    counselingReply: context.roles.some(role => role.key === "tim_konseling"
      && role.permissionKeys.includes("euks.counseling.manage")),
  }
}
