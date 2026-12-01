"use client"

import Link from "next/link"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { CalendarRange, CheckCircle2, Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { initialAcademicPeriod, nextAcademicPeriod, previousAcademicPeriod, suggestedPeriod, type AcademicPeriodInput, type AcademicPeriodView } from "@/lib/academic-period"
import { formatSchoolDate, requireSchoolDate, formatSchoolTime, schoolDateFromInstant } from "@/lib/school-date"
import type { previewAcademicPeriod, readAcademicPeriodAdmin } from "@/lib/server-academic-period"

type Data = Awaited<ReturnType<typeof readAcademicPeriodAdmin>>
type Preview = Awaited<ReturnType<typeof previewAcademicPeriod>>
const dateLabel = (value: string) => formatSchoolDate(requireSchoolDate(value), { day: "numeric", month: "short", year: "numeric" })
const statusLabels: Record<string, string> = { DRAFT: "Persiapan", ACTIVE: "Aktif", ARCHIVED: "Arsip" }
const selectClass = "min-h-11 w-full rounded-md border bg-background px-3 text-sm"

export function AcademicPeriodManager({ data, canManage, canCopyActivities }: { data: Data; canManage: boolean; canCopyActivities: boolean }) {
  const router = useRouter()
  const active = data.periods.find(p => p.status === "ACTIVE") ?? null
  const [form, setForm] = useState<AcademicPeriodInput | null>(null)
  const [editing, setEditing] = useState<AcademicPeriodView | null>(null)
  const [historical, setHistorical] = useState(false)
  const [reason, setReason] = useState("")
  const [copyActivities, setCopyActivities] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")

  async function request<T>(payload: object): Promise<T> {
    const response = await fetch("/api/admin/academic-periods", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
    const body = await response.json()
    if (!response.ok) throw new Error(body.error ?? "Perubahan gagal disimpan")
    return body as T
  }
  function openForm(period?: AcademicPeriodView, old = false) {
    const suggestion = active ? (old ? previousAcademicPeriod(active) : nextAcademicPeriod(active)) : initialAcademicPeriod(data.setting, data.today)
    setForm(period ? { academicYear: period.academicYear, semester: period.semester, start: period.start, end: period.end }
      : suggestion ?? { academicYear: "", semester: "Ganjil", start: "", end: "" })
    setEditing(period ?? null); setHistorical(old); setReason(""); setError(""); setMessage("")
  }
  async function save() {
    if (!form) return
    setBusy(true); setError(""); setMessage("")
    try {
      await request({ action: "save", values: form, id: editing?.id, version: editing?.version, historical, reason })
      setForm(null); setMessage(historical ? "Periode lama terdaftar. Data historis tidak diubah." : "Periode tersimpan. Buka pratinjau untuk mengaktifkannya."); router.refresh()
    } catch (e) { setError(e instanceof Error ? e.message : "Gagal menyimpan periode") }
    finally { setBusy(false) }
  }
  async function showPreview(target: AcademicPeriodView) {
    setBusy(true); setError(""); setMessage("")
    try { setPreview(await request<Preview>({ action: "preview", targetId: target.id, copyActivities })); setReason(""); setConfirmed(false) }
    catch (e) { setError(e instanceof Error ? e.message : "Gagal memuat pratinjau") }
    finally { setBusy(false) }
  }
  async function activate() {
    if (!preview || !confirmed) return
    setBusy(true); setError("")
    try {
      await request({ action: "activate", targetId: preview.target.id, token: preview.token, copyActivities, reason })
      setPreview(null); setMessage("Periode berhasil diaktifkan. Data lama tetap tersimpan."); router.refresh()
    } catch (e) { setError(e instanceof Error ? e.message : "Aktivasi gagal"); setPreview(null) }
    finally { setBusy(false) }
  }
  return <div className="space-y-6">
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><CalendarRange className="size-5" />{active ? `${active.academicYear} · ${active.semester}` : "Daftarkan periode berjalan"}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {active ? <p>{dateLabel(active.start)} – {dateLabel(active.end)} <Badge>Aktif</Badge></p> : <p>Pengaturan saat ini: {data.setting?.academicYear ?? "Belum diisi"} · {data.setting?.semester ?? ""}. Daftarkan periode berjalan, periksa tanggalnya, lalu aktifkan sebagai titik awal. Bila pengaturan lama sudah tertinggal, formulir menyarankan semester sesuai tanggal sekolah; aktivasi akan memperbarui pengaturan tanpa mengubah data lama.</p>}
        <p className="text-sm text-muted-foreground">Ganjil ke Genap: siswa tetap di kelas yang sama. Pergantian tahun ajaran memerlukan proses kenaikan kelas dan kelulusan tersendiri. Aktivasi hanya dapat dilakukan saat tanggal sekolah sudah masuk rentang periode tujuan.</p>
        <p className="text-sm text-muted-foreground">Absensi dan catatan kesehatan lama tetap tersimpan. Jadwal, wali kelas, dan penilaian supervisi saat ini diteruskan tanpa direset; salinan kondisi saat pergantian disimpan sebagai riwayat periode. BOS tetap mengikuti tahun anggaran tersendiri.</p>
        {active && <Link href={`/rekap-siswa?period=${active.id}`} className="text-sm text-primary underline">Buka rekap semester aktif</Link>}
        {canManage && <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => openForm()}><Plus className="size-4" />{active ? "Siapkan semester berikutnya" : "Daftarkan periode berjalan"}</Button>
          {active && <Button variant="outline" disabled={busy} onClick={() => openForm(undefined, true)}>Daftarkan periode lama</Button>}</div>}
      </CardContent></Card>
    {message && <p role="status" className="flex items-center gap-2 rounded-lg border p-3 text-sm"><CheckCircle2 className="size-4" />{message}</p>}
    {error && <p role="alert" className="rounded-lg border border-destructive p-3 text-sm text-destructive">{error}</p>}
    {form && <Card><CardHeader><CardTitle>{editing ? "Ubah persiapan" : historical ? "Daftarkan periode historis" : "Persiapan periode"}</CardTitle></CardHeader><CardContent>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); void save() }}>
        <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="period-year">Tahun ajaran</Label><Input id="period-year" placeholder="2026/2027" pattern="20[0-9]{2}/20[0-9]{2}" required value={form.academicYear} onChange={e => setForm({ ...form, academicYear: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="period-semester">Semester</Label><select id="period-semester" className={selectClass} value={form.semester} onChange={e => { const semester = e.target.value as "Ganjil" | "Genap"; setForm(suggestedPeriod(form.academicYear, semester) ?? { ...form, semester }) }}><option>Ganjil</option><option>Genap</option></select></div>
          <div className="space-y-2"><Label htmlFor="period-start">Tanggal mulai</Label><Input id="period-start" type="date" required value={form.start} onChange={e => setForm({ ...form, start: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="period-end">Tanggal selesai</Label><Input id="period-end" type="date" required min={form.start} value={form.end} onChange={e => setForm({ ...form, end: e.target.value })} /></div>
          <div className="space-y-2 sm:col-span-2"><Label htmlFor="period-reason">Alasan / catatan persiapan</Label><Input id="period-reason" required minLength={5} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></div>
        </fieldset>
        <p className="text-sm text-muted-foreground">Tanggal awal disarankan Juli–Desember untuk Ganjil dan Januari–Juni untuk Genap. Sesuaikan dengan kalender sekolah. Rentang antarperiode tidak boleh bertumpang tindih.</p>
        <div className="flex gap-2"><Button type="submit" disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />}Simpan periode</Button><Button type="button" variant="outline" disabled={busy} onClick={() => setForm(null)}>Batal</Button></div>
      </form>
    </CardContent></Card>}
    <Card><CardHeader><CardTitle>Daftar periode</CardTitle></CardHeader><CardContent className="space-y-4">
      {canManage && active && <label className="flex items-start gap-3 rounded-md border p-3 text-sm"><input type="checkbox" className="mt-1 size-4" checked={copyActivities} disabled={busy || !canCopyActivities} onChange={e => { setCopyActivities(e.target.checked); setPreview(null) }} /><span>Salin program ekstra aktif, pembina aktif, dan anggota aktif ke semester berikutnya. Pertemuan, presensi, prestasi, dan hasil evaluasi lama tidak disalin.{!canCopyActivities && <span className="block text-muted-foreground">Memerlukan izin pengelolaan Kesiswaan.</span>}</span></label>}
      {data.periods.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada periode terdaftar.</p> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left"><th className="p-3">Periode</th><th className="p-3">Rentang</th><th className="p-3">Status</th><th className="p-3">Tindakan</th></tr></thead><tbody>{data.periods.map(p => <tr key={p.id} className="border-b"><td className="p-3 font-medium">{p.academicYear} · {p.semester}</td><td className="whitespace-nowrap p-3">{dateLabel(p.start)} – {dateLabel(p.end)}</td><td className="p-3"><Badge variant={p.status === "ACTIVE" ? "default" : "secondary"}>{statusLabels[p.status]}</Badge></td><td className="p-3"><div className="flex flex-wrap gap-2">{p.status === "DRAFT" && canManage ? <><Button variant="outline" size="sm" disabled={busy} onClick={() => openForm(p)}>Ubah</Button><Button size="sm" disabled={busy} onClick={() => void showPreview(p)}>Pratinjau aktivasi</Button></> : p.status !== "DRAFT" && <Link className="text-primary underline" href={`/rekap-siswa?period=${p.id}`}>Lihat rekap</Link>}</div></td></tr>)}</tbody></table></div>}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Riwayat pergantian</CardTitle></CardHeader><CardContent>{data.history.length ? <ul className="space-y-3">{data.history.map(h => <li key={h.id} className="rounded-md border p-3 text-sm"><p className="font-medium">{data.periods.find(p => p.id === h.periodId)?.academicYear} · {data.periods.find(p => p.id === h.periodId)?.semester}</p><p>{h.actorName} · {formatSchoolTime(new Date(h.createdAt), data.setting?.timeZone ?? "Asia/Jakarta")} · {dateLabel(schoolDateFromInstant(new Date(h.createdAt), data.setting?.timeZone ?? "Asia/Jakarta"))}</p><p className="mt-1 break-words">{h.reason}</p></li>)}</ul> : <p className="text-sm text-muted-foreground">Belum ada aktivasi periode.</p>}</CardContent></Card>
    <Dialog open={!!preview} onOpenChange={open => { if (!busy && !open) setPreview(null) }}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>Pratinjau aktivasi semester</DialogTitle><DialogDescription>Periksa perubahan sebelum mengaktifkan periode. Aktivasi memerlukan pratinjau terbaru.</DialogDescription></DialogHeader>
      {preview && <div className="space-y-4"><p className="font-semibold">{preview.current ? `${preview.current.academicYear} ${preview.current.semester}` : "Pengaturan berjalan"} → {preview.target.academicYear} {preview.target.semester}</p>
        <ul className="list-disc space-y-2 pl-5 text-sm"><li>{preview.summary.students} siswa tetap di kelasnya; {preview.summary.homerooms} penugasan wali kelas dipertahankan.</li><li>{preview.summary.scheduleEntries} penempatan jadwal tetap berlaku.</li><li>{preview.summary.workbookAssessments} hasil pemeriksaan supervisi dipertahankan, tanpa pengosongan.</li><li>{copyActivities ? `${preview.summary.activities} ekstra dan ${preview.summary.members} keanggotaan akan disalin ke periode baru.` : "Program ekstra tidak disalin. Program periode lama tetap tersimpan."}</li><li>Periode aktif sebelumnya menjadi arsip. Tidak ada absensi, kesehatan, prestasi, atau transaksi BOS yang dihapus.</li></ul>
        {preview.summary.newSchoolYear && <p className="rounded-md border p-3 text-sm">Ini tahun ajaran baru. Kenaikan kelas dan kelulusan tidak dijalankan otomatis; siapkan penataan kelas melalui proses tersendiri.</p>}
        {preview.blockers.length ? <ul role="alert" className="list-disc rounded-md border border-destructive p-4 pl-8 text-sm text-destructive">{preview.blockers.map(b => <li key={b}>{b}</li>)}</ul> : <><div className="space-y-2"><Label htmlFor="activation-reason">Alasan aktivasi</Label><Input id="activation-reason" minLength={5} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} disabled={busy} /></div><label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1 size-4" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={busy} /><span>Saya sudah memeriksa tanggal, periode tujuan, dan dampak aktivasi di atas.</span></label></>}
        <div className="flex gap-2"><Button disabled={busy || !!preview.blockers.length || !confirmed || reason.trim().length < 5} onClick={() => void activate()}>{busy && <Loader2 className="size-4 animate-spin" />}Aktifkan periode</Button><Button variant="outline" disabled={busy} onClick={() => setPreview(null)}>Kembali</Button></div>
      </div>}
    </DialogContent></Dialog>
  </div>
}
