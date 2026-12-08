import { prisma } from "@/lib/prisma"
import { readPhotoFraming } from "@/lib/euks-photo-framing"
import { officerDisplayName } from "@/lib/euks-settings"
import { resolveMedia } from "@/lib/server-media"

export const showcaseKinds = ["hero", "officer", "facility"] as const
export type ShowcaseKind = typeof showcaseKinds[number]

function photoUrl(kind: ShowcaseKind, id: string, updatedAt: Date | null) {
  return updatedAt ? `/api/e-uks/portal/showcase/${kind}/${encodeURIComponent(id)}/photo?v=${updatedAt.getTime()}` : null
}

/** Public editorial content only. Never read student accounts or health records. */
export async function readEuksShowcase() {
  const [profile, images, officers, facilities] = await Promise.all([
    prisma.euksProfile.findUnique({
      where: { id: "default" },
      select: { name: true, description: true, location: true, serviceHours: true },
    }),
    prisma.euksHeroImage.findMany({
      where: { active: true, photoUpdatedAt: { not: null } },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, caption: true, photoUpdatedAt: true, photoFraming: true },
    }),
    prisma.euksOfficer.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true, name: true, role: true, category: true, photoUpdatedAt: true, photoFraming: true,
        user: { select: { name: true } },
      },
    }),
    prisma.euksFacility.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, quantity: true, note: true, photoUpdatedAt: true, photoFraming: true },
    }),
  ])
  return {
    profile: profile ?? { name: null, description: null, location: null, serviceHours: null },
    images: images.map(image => ({
      id: image.id, caption: image.caption,
      photoUrl: photoUrl("hero", image.id, image.photoUpdatedAt)!,
      photoFraming: readPhotoFraming(image.photoFraming),
    })),
    officers: officers.map(officer => ({
      id: officer.id, name: officerDisplayName(officer), role: officer.role, category: officer.category,
      photoUrl: photoUrl("officer", officer.id, officer.photoUpdatedAt),
      photoFraming: readPhotoFraming(officer.photoFraming),
    })),
    facilities: facilities.map(facility => ({
      id: facility.id, name: facility.name, quantity: facility.quantity, note: facility.note,
      photoUrl: photoUrl("facility", facility.id, facility.photoUpdatedAt),
      photoFraming: readPhotoFraming(facility.photoFraming),
    })),
  }
}

/** Resolve by active editorial record, never by a storage path supplied by the visitor. */
export async function readEuksShowcasePhoto(kind: ShowcaseKind, id: string) {
  const args = {
    where: { id, active: true, photoUpdatedAt: { not: null } },
    select: { photoKey: true, photoData: true, photoMimeType: true },
  }
  const row = kind === "hero" ? await prisma.euksHeroImage.findFirst(args)
    : kind === "officer" ? await prisma.euksOfficer.findFirst(args)
    : await prisma.euksFacility.findFirst(args)
  if (!row) return null
  const media = await resolveMedia({ key: row.photoKey, legacyBytes: row.photoData, mimeType: row.photoMimeType })
  return media && ["image/jpeg", "image/png", "image/webp"].includes(media.mimeType) ? media : null
}
