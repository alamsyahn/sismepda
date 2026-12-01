"use client"

import Link from "next/link"
import { Suspense, useEffect, useMemo, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import type { AcademicPeriodView } from "@/lib/academic-period"
import { Search } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { PageContainer, PageHeading } from "@/components/layout/page-container"
import { DateFilter } from "@/components/date-filter"
import { formatSchoolDate, parseSchoolDate } from "@/lib/school-date"
import { useSchoolTimeZone } from "@/components/school-time-zone-provider"
import { StatusPill } from "@/components/dashboard/status-pill"
import type { StudentRow } from "@/lib/dashboard-data"
import { ExportButton } from "@/components/export/export-button"
import { tableRowNumber } from "@/lib/table-row-number"

const PAGE_SIZE = 15

export default function RekapSiswaPage() {
  return <Suspense fallback={<p className="p-6">Memuat rekap siswa…</p>}><RekapSiswaContent /></Suspense>
}

function RekapSiswaContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const periodId = searchParams.get("period") ?? "active"
  const [periods, setPeriods] = useState<AcademicPeriodView[]>([])
  const [period, setPeriod] = useState<AcademicPeriodView | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [retry, setRetry] = useState(0)
  const { today } = useSchoolTimeZone()
  const [students, setStudents] = useState<StudentRow[]>([])
  const [classes, setClasses] = useState<string[]>([])
  const [holiday, setHoliday] = useState<{ id: string; name: string } | null>(null)
  const [date, setDate] = useState<string>(() => today())
  const [cls, setCls] = useState("all")
  const [query, setQuery] = useState("")
  const [visible, setVisible] = useState(PAGE_SIZE)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError(""); setStudents([])
    fetch(`/api/recap-students?${new URLSearchParams({ date, period: periodId })}`, { signal: controller.signal })
      .then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error ?? "Rekap gagal dimuat"); return data })
      .then(data => { setStudents(data.students); setClasses(data.classes); setHoliday(data.holiday); setPeriods(data.periods); setPeriod(data.period); setDate(data.date); setLoading(false) })
      .catch(e => { if (!controller.signal.aborted) { setError(e instanceof Error ? e.message : "Rekap gagal dimuat"); setLoading(false) } })
    return () => controller.abort()
  }, [date, periodId, retry])
  const classFilterOptions = useMemo(() => [{ value: "all", label: "Semua Kelas" }, ...classes.map((name) => ({ value: name, label: name }))], [classes])

  const filtered = useMemo(() => {
    return students.filter((s) => {
      const matchCls = cls === "all" || s.className === cls
      const matchQuery =
        query.trim() === "" || s.name.toLowerCase().includes(query.toLowerCase()) || s.nis?.includes(query) || s.nisn?.includes(query)
      return matchCls && matchQuery
    })
  }, [students, cls, query])

  const shown = filtered.slice(0, visible)

  function resetVisible<T>(fn: (v: T) => void) {
    return (v: T) => {
      setVisible(PAGE_SIZE)
      fn(v)
    }
  }

  return (
    <PageContainer>
      <PageHeading
        title="Rekap Siswa"
        description={`Rekap kehadiran kumulatif beserta status pada ${formatSchoolDate(parseSchoolDate(date) ?? today())}.`}
        action={<><DateFilter value={date} onChange={setDate} ariaLabel="Tanggal status siswa" />{!loading && !error && <ExportButton type="attendance_students" params={{ date, class: cls, query, period: periodId }} />}</>}
      />

      <div className="space-y-2 rounded-xl border bg-card p-4"><label className="block text-sm font-medium" htmlFor="recap-period">Periode rekap</label><select id="recap-period" value={periodId} className="min-h-11 w-full rounded-md border bg-background px-3 sm:max-w-sm" onChange={e => { const params = new URLSearchParams(searchParams.toString()); params.set("period", e.target.value); setVisible(PAGE_SIZE); router.replace(`/rekap-siswa?${params}`) }}><option value="active">Semester aktif</option><option value="all">Seluruh riwayat</option>{periods.map(p => <option key={p.id} value={p.id}>{p.academicYear} · {p.semester}</option>)}</select><p className="text-sm text-muted-foreground">{period ? `Jumlah kumulatif dibatasi ${period.start} sampai ${period.end}. Tanggal status mengikuti rentang ini.` : "Jumlah kumulatif mencakup seluruh riwayat. Periode aktif belum didaftarkan atau seluruh riwayat dipilih."}</p></div>
      {loading && <p role="status">Memuat rekap…</p>}
      {error && <div role="alert" className="space-y-2 rounded-lg border border-destructive p-4"><p>{error}</p><button type="button" className="underline" onClick={() => setRetry(v => v + 1)}>Coba lagi</button></div>}

      <Card className="border-border/70">
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => resetVisible(setQuery)(e.target.value)}
              placeholder="Cari nama, NIS, atau NISN..."
              className="bg-card pl-9"
            />
          </div>
          <Select value={cls} onValueChange={(value) => value && resetVisible(setCls)(value)}>
            <SelectTrigger className="w-full bg-card sm:w-44">
              <SelectValue>
                {(value: string) =>
                  classFilterOptions.find((o) => o.value === value)?.label ?? "Pilih kelas"
                }
              </SelectValue>
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {classFilterOptions.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-12 text-center">No</TableHead>
                  <TableHead className="min-w-48">Nama Siswa</TableHead>
                  <TableHead>NIS</TableHead>
                  <TableHead>NISN</TableHead>
                  <TableHead>Kelas</TableHead>
                  <TableHead className="text-center">Hadir</TableHead>
                  <TableHead className="text-center">Sakit</TableHead>
                  <TableHead className="text-center">Izin</TableHead>
                  <TableHead className="text-center">Disp.</TableHead>
                  <TableHead className="text-center">Alfa</TableHead>
                  <TableHead>Status Tanggal Dipilih</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((s, index) => (
                  <TableRow key={s.id}>
                    <TableCell className="text-center text-muted-foreground tabular-nums">{tableRowNumber(index)}</TableCell>
                    <TableCell className="font-medium"><Link href={`/siswa/${s.id}`} className="text-foreground underline-offset-4 transition-colors hover:text-primary hover:underline">{s.name}</Link></TableCell>
                    <TableCell className="font-mono text-sm text-muted-foreground">{s.nis ?? "-"}</TableCell>
                    <TableCell className="font-mono text-sm text-muted-foreground">{s.nisn ?? "-"}</TableCell>
                    <TableCell className="text-muted-foreground">{s.className}</TableCell>
                    <TableCell className="text-center font-semibold text-[var(--chart-1)]">
                      {s.hadir}
                    </TableCell>
                    <TableCell className="text-center text-muted-foreground">{s.sakit}</TableCell>
                    <TableCell className="text-center text-muted-foreground">{s.izin}</TableCell>
                    <TableCell className="text-center text-muted-foreground">
                      {s.dispensasi}
                    </TableCell>
                    <TableCell className="text-center text-muted-foreground">{s.alfa}</TableCell>
                    <TableCell>
                      {holiday ? <span className="text-sm font-medium text-primary">Libur</span> : s.todayStatus ? <StatusPill status={s.todayStatus} /> : <span className="text-sm text-muted-foreground">Belum diinput</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Menampilkan {shown.length} dari {filtered.length} siswa
        </p>
        {visible < filtered.length ? (
          <button
            onClick={() => setVisible((v) => v + PAGE_SIZE)}
            className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
          >
            Muat lebih banyak
          </button>
        ) : null}
      </div>
    </PageContainer>
  )
}
