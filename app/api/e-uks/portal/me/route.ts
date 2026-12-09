import { ApiError } from "@/lib/api-errors"
import { prisma } from "@/lib/prisma"
import { getAuthorizationContext } from "@/lib/rbac-access"
import { portalResponse } from "@/lib/server-euks-portal"
import { sipintarCapabilities } from "@/lib/sipintar-access"
import { sipintarWorkspaceMenu } from "@/lib/sipintar-workspace"

export function GET(request: Request) {
  return portalResponse(request, async () => {
    if (new URL(request.url).search) throw new ApiError(400, "Permintaan profil tidak valid.")
    const context = await getAuthorizationContext()
    const student = await prisma.student.findFirst({
      where: { active: true, account: { id: context.user.id, active: true } },
      select: { name: true, schoolClass: { select: { name: true } } },
    })
    const capabilities = sipintarCapabilities(context, student !== null)
    return {
      name: capabilities.student ? student!.name : context.user.name,
      className: capabilities.student ? student!.schoolClass.name : null,
      capabilities,
      workspace: { menu: capabilities.workspace ? sipintarWorkspaceMenu(context.grants) : [], isAdmin: context.isSystemAdmin },
    }
  })
}
