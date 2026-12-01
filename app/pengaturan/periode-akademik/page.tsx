import { PageContainer, PageHeading } from "@/components/layout/page-container"
import { AcademicPeriodManager } from "@/components/settings/academic-period-manager"
import { pageCan, requirePagePermission } from "@/lib/page-guards"
import { readAcademicPeriodAdmin } from "@/lib/server-academic-period"

export const dynamic = "force-dynamic"
export default async function AcademicPeriodsPage() {
  await requirePagePermission("school.settings.read")
  const [data, canManage, canCopyActivities] = await Promise.all([
    readAcademicPeriodAdmin(), pageCan("school.settings.update"), pageCan("kesiswaan.manage"),
  ])
  return <PageContainer>
    <PageHeading title="Periode Akademik" description="Siapkan semester berikutnya, periksa dampaknya, lalu aktifkan tanpa menghapus riwayat sekolah." />
    <AcademicPeriodManager data={data} canManage={canManage} canCopyActivities={canCopyActivities} />
  </PageContainer>
}
