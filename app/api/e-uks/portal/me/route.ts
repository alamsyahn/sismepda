import { ApiError } from "@/lib/api-errors"
import { prisma } from "@/lib/prisma"
import {
  getAuthorizationContext,
  requireCredentialUser,
} from "@/lib/rbac-access"
import { canManageClassAccounts } from "@/lib/server-class-accounts"
import { portalResponse } from "@/lib/server-euks-portal"
import { sipintarCapabilities } from "@/lib/sipintar-access"
import { sipintarWorkspaceMenu } from "@/lib/sipintar-workspace"

export function GET(request: Request) {
  return portalResponse(request, async () => {
    if (new URL(request.url).search)
      throw new ApiError(400, "Permintaan profil tidak valid.")
    const credential = await requireCredentialUser()
    if (credential.passwordChangeRequired)
      return {
        name: credential.name,
        className: null,
        passwordChangeRequired: true,
        capabilities: {
          guardian: false,
          counseling: false,
          student: false,
          scan: false,
          nutrition: false,
          overview: false,
          summary: false,
          workspace: false,
          profile: false,
          counselingReply: false,
          magazineManage: false,
          classAccounts: false,
        },
      }
    const context = await getAuthorizationContext()
    const student = await prisma.student.findFirst({
      where: { active: true, account: { id: context.user.id, active: true } },
      select: { name: true, schoolClass: { select: { name: true } } },
    })
    const capabilities = sipintarCapabilities(context, student !== null)
    return {
      name: capabilities.student ? student!.name : context.user.name,
      className: capabilities.student ? student!.schoolClass.name : null,
      passwordChangeRequired: false,
      capabilities: {
        ...capabilities,
        classAccounts: await canManageClassAccounts(),
      },
      workspace: {
        menu: capabilities.workspace
          ? sipintarWorkspaceMenu(context.grants)
          : [],
        isAdmin: context.isSystemAdmin,
      },
    }
  })
}
