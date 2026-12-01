import assert from "node:assert/strict"
import test from "node:test"
import ExcelJS from "exceljs"
import { buildSemesterAttendance, type SemesterAttendanceInput } from "../lib/semester-attendance"
import { semesterAttendanceWorkbook } from "../lib/semester-attendance-xlsx"

const fixture = (): SemesterAttendanceInput => ({
  schoolName: "Sekolah Uji", schoolClass: { name: "VII A", homeroom: "Guru Uji" },
  period: { academicYear: "2026/2027", semester: "Ganjil", start: "2026-07-01", end: "2026-12-31" }, today: "2026-12-02",
  students: [{ id: "a", nis: "00101", name: "Siswa A" }, { id: "b", nis: "00102", name: "=SUM(A1:A9)" }],
  records: [
    { studentId: "a", date: "2026-07-01", status: "SAKIT", note: "Demam\nIstirahat di rumah" },
    { studentId: "a", date: "2026-07-02", status: "IZIN", note: "Urusan keluarga" },
    { studentId: "a", date: "2026-07-03", status: "ALFA", note: "Tidak ada keterangan" },
    { studentId: "a", date: "2026-07-04", status: "DISPENSASI", note: "Lomba sekolah" },
    { studentId: "a", date: "2026-07-05", status: "SAKIT", note: "Catatan lama pada libur" },
    { studentId: "a", date: "2026-07-06", status: "HADIR", note: null },
    { studentId: "a", date: "2026-12-31", status: "ALFA", note: "Catatan mendatang" },
  ],
  submittedDates: ["2026-07-01", "2026-07-02", "2026-07-03", "2026-07-04", "2026-07-05", "2026-07-06", "2026-12-31"],
  holidays: new Map([["2026-07-05", "Minggu"]]),
})

test("semester covers every calendar date and never turns holiday, missing or future data into absence", () => {
  const data = buildSemesterAttendance(fixture())
  assert.equal(data.dates.length, 184)
  assert.equal(data.dates[0], "2026-07-01")
  assert.equal(data.dates.at(-1), "2026-12-31")
  const first = data.rows[0]
  assert.deepEqual(first.counts, { sakit: 1, izin: 1, alfa: 1, dispen: 1 })
  assert.equal(first.days[4].status, "HOLIDAY")
  assert.equal(first.days[4].note, "Catatan lama pada libur")
  assert.equal(first.days[4].recordedStatus, "Sakit")
  assert.equal(first.days[5].status, "HADIR")
  assert.equal(first.days[6].status, "MISSING")
  assert.match(first.days[6].context, /kelas belum tercatat/)
  assert.match(data.rows[1].days[0].context, /status siswa belum tercatat/)
  assert.equal(first.days.at(-1)?.status, "FUTURE")
  assert.deepEqual(data.rows[1].counts, { sakit: 0, izin: 0, alfa: 0, dispen: 0 })
})

test("xlsx has exactly two readable tabs, matching summary/detail, original notes and safe strings", async () => {
  const data = buildSemesterAttendance(fixture())
  const workbook = new ExcelJS.Workbook()
  const buffer = await semesterAttendanceWorkbook(data)
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0])
  assert.deepEqual(workbook.worksheets.map(sheet => sheet.name), ["Ringkasan", "Detail"])
  const summary = workbook.getWorksheet("Ringkasan")!, detail = workbook.getWorksheet("Detail")!
  assert.deepEqual((summary.getRow(7).values as string[]).slice(1), ["No", "NIS", "Nama siswa", "Sakit", "Izin", "Alfa", "Dispen"])
  assert.deepEqual((summary.getRow(8).values as unknown[]).slice(4), [1, 1, 1, 1])
  assert.equal(summary.getCell("B8").value, "00101")
  assert.equal(summary.getCell("C9").value, "=SUM(A1:A9)")
  assert.equal(summary.getCell("C9").type, ExcelJS.ValueType.String)
  assert.equal(detail.rowCount, 7 + 184 * 2)
  assert.equal((detail.getCell("A8").value as Date).toISOString().slice(0, 10), "2026-07-01")
  assert.equal((detail.getCell(`A${detail.rowCount}`).value as Date).toISOString().slice(0, 10), "2026-12-31")
  assert.equal(detail.getCell("F8").value, "Demam\nIstirahat di rumah")
  assert.equal(detail.getCell("E16").value, "Hari libur")
  assert.equal(detail.getCell("H16").value, "Sakit")
  assert.equal(detail.getCell("E9").value, "Belum tercatat")
  assert.equal(detail.getCell(`E${detail.rowCount}`).value, "Belum berlangsung")
  assert.equal(detail.getCell("F8").alignment.wrapText, true)
  assert.equal(detail.views[0].state, "frozen")
  assert.equal(detail.pageSetup.printTitlesRow, "1:7")
  assert.ok(detail.autoFilter)
  assert.ok(detail.getColumn(6).width! >= 50)
})

test("long notes survive XLSX limits and remain readable in continuation rows without changing counts", async () => {
  const input = fixture()
  const note = "Catatan lengkap\n".repeat(2500)
  input.records[0].note = note
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await semesterAttendanceWorkbook(buildSemesterAttendance(input)) as unknown as Parameters<typeof workbook.xlsx.load>[0])
  const detail = workbook.getWorksheet("Detail")!
  let restored = "", sicknessRows = 0
  detail.eachRow((row, index) => {
    if (index > 7 && row.getCell(3).value === "00101" && (row.getCell(1).value as Date).toISOString().slice(0, 10) === "2026-07-01") {
      restored += row.getCell(6).value
      if (row.getCell(5).value === "Sakit") sicknessRows++
      assert.ok(row.height <= 409)
    }
  })
  assert.equal(restored, note)
  assert.equal(sicknessRows, 1)
  assert.equal(workbook.getWorksheet("Ringkasan")!.getCell("D8").value, 1)
})

test("Genap handles leap years, exact boundaries, empty rosters and oversized ranges", async () => {
  const input = fixture()
  input.period = { academicYear: "2027/2028", semester: "Genap", start: "2028-01-01", end: "2028-06-30" }
  input.students = []
  const data = buildSemesterAttendance(input)
  assert.equal(data.dates.length, 182)
  assert.ok(data.dates.includes("2028-02-29" as typeof data.dates[number]))
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await semesterAttendanceWorkbook(data) as unknown as Parameters<typeof workbook.xlsx.load>[0])
  assert.equal(workbook.getWorksheet("Detail")!.rowCount, 7 + 182)
  assert.throws(() => buildSemesterAttendance({ ...input, period: { ...input.period, end: "2028-12-31" } }))
})
