import ExcelJS from "exceljs"
import { SEMESTER_STATUS_LABELS, type SemesterAttendance } from "@/lib/semester-attendance"
import { formatSchoolDate, requireSchoolDate } from "@/lib/school-date"

const statusColors: Record<string, string> = { SAKIT: "FEF3C7", IZIN: "DBEAFE", ALFA: "FECACA", DISPENSASI: "EDE9FE", HOLIDAY: "E2E8F0", MISSING: "FFEDD5", FUTURE: "F1F5F9" }
const dateLabel = (value: string) => formatSchoolDate(requireSchoolDate(value), { day: "numeric", month: "long", year: "numeric" })

// Split long/multiline notes into visible continuation rows without losing text.
function noteSegments(text: string) {
  const parts: string[] = []
  let part = "", lines = 1, column = 0
  for (const character of text) {
    if (lines >= 18 || part.length >= 900) { parts.push(part); part = ""; lines = 1; column = 0 }
    part += character
    if (character === "\n") { lines++; column = 0 }
    else if (++column >= 52) { lines++; column = 0 }
  }
  parts.push(part)
  return parts
}

function prepareSheet(workbook: ExcelJS.Workbook, name: string, widths: number[], data: SemesterAttendance, explanation: string) {
  // OOXML paper size 8 is A3; ExcelJS's type catalog omits that standard value.
  const paperSize = (name === "Detail" ? 8 : 9) as ExcelJS.PaperSize
  const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 7, xSplit: name === "Detail" ? 4 : 3, showGridLines: false }], pageSetup: { orientation: "landscape", paperSize, fitToPage: true, fitToWidth: 1, fitToHeight: 0 }, headerFooter: { oddFooter: "Halaman &P dari &N" } })
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width })
  const lines = [`REKAP ABSENSI SEMESTER — ${name.toUpperCase()}`, data.schoolName, `${data.period.academicYear} · ${data.period.semester} | ${dateLabel(data.period.start)} – ${dateLabel(data.period.end)}`, `Kelas ${data.schoolClass.name} | Wali kelas: ${data.schoolClass.homeroom} | Data per ${dateLabel(data.today)}`, explanation, "Daftar siswa mengikuti kelas saat ini; siswa nonaktif dengan catatan pada semester ini tetap disertakan. Riwayat perpindahan kelas belum direkonstruksi."]
  lines.forEach((line, index) => {
    sheet.mergeCells(index + 1, 1, index + 1, widths.length)
    const cell = sheet.getCell(index + 1, 1)
    cell.value = line
    cell.font = { name: "Calibri", size: index === 0 ? 16 : 11, bold: index === 0, color: { argb: index === 0 ? "FF17365D" : "FF475569" } }
    cell.alignment = { vertical: "middle", wrapText: true }
    sheet.getRow(index + 1).height = index === 0 ? 30 : index >= 4 ? 32 : 24
  })
  sheet.pageSetup.printTitlesRow = "1:7"
  return sheet
}

function header(sheet: ExcelJS.Worksheet, values: string[]) {
  const row = sheet.addRow(values)
  row.height = 30
  row.font = { name: "Calibri", bold: true, color: { argb: "FFFFFFFF" }, size: 11 }
  row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF17365D" } }
  row.alignment = { vertical: "middle", wrapText: true }
}
function styleRow(row: ExcelJS.Row, index: number) {
  row.font = { name: "Calibri", size: 11 }
  row.alignment = { vertical: "top", wrapText: true }
  row.height = 30
  if (index % 2 === 1) row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } }
}

export async function semesterAttendanceWorkbook(data: SemesterAttendance) {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = "SISMEPDA"
  const summary = prepareSheet(workbook, "Ringkasan", [6, 16, 36, 12, 12, 12, 12], data, "Jumlah hari per siswa. Libur, belum tercatat dan tanggal mendatang tidak dihitung sebagai Sakit/Izin/Alfa/Dispen.")
  summary.getColumn(2).numFmt = "@"
  header(summary, ["No", "NIS", "Nama siswa", "Sakit", "Izin", "Alfa", "Dispen"])
  data.rows.forEach((student, index) => {
    const row = summary.addRow([index + 1, student.nis ?? null, student.name, student.counts.sakit, student.counts.izin, student.counts.alfa, student.counts.dispen])
    styleRow(row, index)
    row.height = Math.max(30, 15 * Math.ceil(student.name.length / 32) + 8)
    row.alignment = { vertical: "middle", wrapText: true }
    for (let column = 4; column <= 7; column++) { row.getCell(column).numFmt = "0"; row.getCell(column).alignment = { horizontal: "center", vertical: "middle" } }
  })
  summary.autoFilter = `A7:G${Math.max(7, summary.rowCount)}`
  const totals = data.rows.reduce((total, row) => total.map((value, index) => value + [row.counts.sakit, row.counts.izin, row.counts.alfa, row.counts.dispen][index]), [0, 0, 0, 0])
  const totalRow = summary.addRow([null, null, "TOTAL HARI", ...totals])
  totalRow.font = { name: "Calibri", size: 11, bold: true }
  totalRow.height = 26
  totalRow.alignment = { vertical: "middle" }
  totalRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDBEAFE" } }

  const detail = prepareSheet(workbook, "Detail", [15, 12, 16, 32, 22, 60, 48, 20], data, "Satu baris per tanggal dan siswa, termasuk libur serta hari tanpa catatan. Status tersimpan dan catatan asli tetap ditampilkan jika bertentangan dengan kalender.")
  detail.getColumn(3).numFmt = "@"
  header(detail, ["Tanggal", "Hari", "NIS", "Nama siswa", "Status rekap", "Catatan absensi", "Keterangan hari", "Status tersimpan"])
  data.dates.forEach((date, dateIndex) => {
    data.rows.forEach(student => {
      const day = student.days[dateIndex]
      noteSegments(day.note).forEach((note, segment) => {
        const row = detail.addRow([new Date(`${date}T00:00:00Z`), formatSchoolDate(requireSchoolDate(date), { weekday: "long" }), student.nis ?? null, student.name, segment ? "Lanjutan catatan" : SEMESTER_STATUS_LABELS[day.status] ?? day.status, note || null, segment ? "Lanjutan catatan pada tanggal dan siswa yang sama; bukan kejadian absensi tambahan" : day.context, segment ? null : day.recordedStatus || null])
        styleRow(row, dateIndex)
        row.getCell(1).numFmt = "yyyy-mm-dd"
        const wrappedLines = (text: string, width: number) => text.split(/\r?\n/).reduce((n, line) => n + Math.max(1, Math.ceil(line.length / width)), 0)
        row.height = Math.min(409, Math.max(30, 15 * Math.max(wrappedLines(note, 52), wrappedLines(String(row.getCell(7).value), 42), wrappedLines(student.name, 28)) + 8))
        if (!segment && statusColors[day.status]) row.getCell(5).fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${statusColors[day.status]}` } }
      })
    })
    // Keep calendar coverage visible even when the class has no students.
    if (!data.rows.length) {
      const row = detail.addRow([new Date(`${date}T00:00:00Z`), formatSchoolDate(requireSchoolDate(date), { weekday: "long" }), null, "Tidak ada siswa dalam daftar", data.holidays.has(date) ? "Hari libur" : date > data.today ? "Belum berlangsung" : "Tidak ada siswa", null, data.holidays.get(date) ?? null, null])
      styleRow(row, dateIndex)
      row.getCell(1).numFmt = "yyyy-mm-dd"
    }
  })
  detail.autoFilter = `A7:H${Math.max(7, detail.rowCount)}`
  return Buffer.from(await workbook.xlsx.writeBuffer())
}
