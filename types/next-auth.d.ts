import "next-auth"
import "next-auth/jwt"

declare module "next-auth" {
  interface User {
    credentialVersion?: number
    passwordChangeRequired?: boolean
    role: "ADMIN" | "GURU"
    nip?: string | null
    canSuperviseWorkbooks?: boolean
    canViewWorkbookSupervision?: boolean
    canViewBos?: boolean
    canCreateBos?: boolean
    canEditBos?: boolean
    canManageBosCategories?: boolean
    canManageBosAccess?: boolean
    canViewSarpras?: boolean
    canEditSarpras?: boolean
    canViewEuks?: boolean
    canEditEuks?: boolean
  }
  interface Session {
    user: {
      credentialVersion?: number
      passwordChangeRequired?: boolean
      id: string
      role: "ADMIN" | "GURU"
      nip?: string | null
      name?: string | null
      email?: string | null
      image?: string | null
      canSuperviseWorkbooks?: boolean
      canViewWorkbookSupervision?: boolean
      canViewBos?: boolean
      canCreateBos?: boolean
      canEditBos?: boolean
      canManageBosCategories?: boolean
      canManageBosAccess?: boolean
      canViewSarpras?: boolean
      canEditSarpras?: boolean
      canViewEuks?: boolean
      canEditEuks?: boolean
    }
  }
}
declare module "next-auth/jwt" {
  interface JWT {
    credentialVersion?: number
    passwordChangeRequired?: boolean
    id?: string
    role?: "ADMIN" | "GURU"
    nip?: string | null
    canSuperviseWorkbooks?: boolean
    canViewWorkbookSupervision?: boolean
    canViewBos?: boolean
    canCreateBos?: boolean
    canEditBos?: boolean
    canManageBosCategories?: boolean
    canManageBosAccess?: boolean
    canViewSarpras?: boolean
    canEditSarpras?: boolean
    canViewEuks?: boolean
    canEditEuks?: boolean
  }
}
