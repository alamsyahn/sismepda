"use client"

import Link from "next/link"
import { useEffect, useId, useState } from "react"
import { Download, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { AcademicPeriodView } from "@/lib/academic-period"

export function SemesterAttendanceExport() {
  const id = useId()
  const [options, setOptions] = useState<{ classes: { id: string; name: string }[]; periods: AcademicPeriodView[] } | null>(null)
  const [classId, setClassId] = useState("")
  const [periodId, setPeriodId] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const [denied, setDenied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError(""); setDenied(false)
    fetch("/api/class-recap/semester", { signal: controller.signal })
      .then(async response => { if (response.status === 403) { setDenied(true); return null }; const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "Pilihan gagal dimuat"); return body })
      .then(body => { if (controller.signal.aborted) return; setOptions(body); if (body) { setClassId(body.classes[0]?.id ?? ""); setPeriodId(body.periods.find((p: AcademicPeriodView) => p.status === "ACTIVE")?.id ?? body.periods[0]?.id ?? "") }; setLoading(false) })
      .catch(e => { if (!controller.signal.aborted) { setError(e instanceof Error ? e.message : "Pilihan gagal dimuat"); setLoading(false) } })
    return () => controller.abort()
  }, [retry])
  async function download() {
    setBusy(true); setError("")
    try {
      const response = await fetch(`/api/class-recap/semester/export?${new URLSearchParams({ classId, period: periodId })}`)
      if (!response.ok) { const body = await response.json(); throw new Error(body.error ?? "Unduhan gagal") }
      if (!response.headers.get("Content-Type")?.includes("spreadsheetml.sheet")) throw new Error("Berkas XLSX tidak diterima. Muat ulang halaman dan pastikan sesi masuk masih aktif.")
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement("a")
      link.href = url; link.download = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? "rekap-semester.xlsx"
      document.body.appendChild(link); link.click(); link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (e) { setError(e instanceof Error ? e.message : "Unduhan gagal") }
    finally { setBusy(false) }
  }
  if (denied) return null
  return <Card className="mb-5"><CardHeader><CardTitle>Rekap satu semester (XLSX)</CardTitle></CardHeader><CardContent className="space-y-4">
    <p className="text-sm text-muted-foreground">Dua tab: Ringkasan jumlah Sakit, Izin, Alfa, Dispen; dan Detail harian beserta catatan dari awal sampai akhir semester. Libur, belum tercatat, serta tanggal mendatang dibedakan dan tidak dianggap Alfa.</p>
    {loading ? <p role="status">Memuat pilihan rekap semester…</p> : options && <>
      <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-2"><label htmlFor={`${id}-class`} className="text-sm font-medium">Kelas rekap semester</label><select id={`${id}-class`} className="min-h-11 w-full rounded-md border bg-background px-3 text-sm" value={classId} disabled={busy} onChange={e => setClassId(e.target.value)}>{options.classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div className="space-y-2"><label htmlFor={`${id}-period`} className="text-sm font-medium">Periode semester</label><select id={`${id}-period`} className="min-h-11 w-full rounded-md border bg-background px-3 text-sm" value={periodId} disabled={busy} onChange={e => setPeriodId(e.target.value)}>{options.periods.map(p => <option key={p.id} value={p.id}>{p.academicYear} · {p.semester}{p.status === "ACTIVE" ? " (aktif)" : " (arsip)"}</option>)}</select></div></div>
      {!options.periods.length && <p className="text-sm">Belum ada semester aktif atau arsip. Daftarkan melalui <Link className="underline" href="/pengaturan/periode-akademik">Periode Akademik</Link> terlebih dahulu.</p>}
      {!options.classes.length && <p className="text-sm">Tidak ada kelas yang dapat diekspor oleh akun ini.</p>}
      {options.periods.find(p => p.id === periodId) && <p className="text-sm text-muted-foreground">Seluruh tanggal {options.periods.find(p => p.id === periodId)!.start} sampai {options.periods.find(p => p.id === periodId)!.end} disertakan. Daftar siswa mengikuti kelas saat ini; riwayat perpindahan kelas belum direkonstruksi.</p>}
      <Button disabled={busy || !classId || !periodId} onClick={() => void download()}>{busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}{busy ? "Menyiapkan XLSX…" : "Unduh XLSX semester"}</Button>
    </>}
    {error && <div role="alert" className="text-sm text-destructive"><p>{error}</p>{!options && <Button variant="outline" className="mt-2" onClick={() => setRetry(v => v + 1)}>Coba lagi</Button>}</div>}
  </CardContent></Card>
}
