import { test } from "node:test"
import assert from "node:assert/strict"
import { academicPeriodInput, clampDateToPeriod, initialAcademicPeriod, nextAcademicPeriod, previousAcademicPeriod, suggestedPeriod, transitionProblem, type AcademicPeriodView } from "../lib/academic-period"

const view = (year: string, semester: "Ganjil" | "Genap", status = "DRAFT"): AcademicPeriodView => ({ ...suggestedPeriod(year, semester)!, id: `${year}-${semester}`, version: 1, status })

test("semester progression never promotes classes and correctly crosses the school year", () => {
  assert.equal(nextAcademicPeriod(view("2026/2027", "Ganjil"))?.semester, "Genap")
  assert.deepEqual(nextAcademicPeriod(view("2026/2027", "Genap")), suggestedPeriod("2027/2028", "Ganjil"))
  assert.deepEqual(previousAcademicPeriod(view("2026/2027", "Ganjil")), suggestedPeriod("2025/2026", "Genap"))
  assert.equal(nextAcademicPeriod({ academicYear: "invalid", semester: "Ganjil" }), null)
})

test("period input rejects calendar errors, unknown properties and reversed or mismatched dates", () => {
  const base = suggestedPeriod("2026/2027", "Genap")!
  assert.ok(academicPeriodInput.safeParse(base).success)
  for (const values of [
    { ...base, academicYear: "2026/2028" }, { ...base, start: "2027-02-30" },
    { ...base, start: "2027-07-01" }, { ...base, end: "2026-12-31" },
    { ...base, semester: "2" }, { ...base, deleteOldData: true },
  ]) assert.equal(academicPeriodInput.safeParse(values).success, false)
})

test("activation refuses premature, expired, replayed, skipped and overlapping periods", () => {
  const current = view("2026/2027", "Ganjil", "ACTIVE"), target = view("2026/2027", "Genap")
  const setting = { academicYear: "2026/2027", semester: "Ganjil" }
  assert.equal(transitionProblem(current, target, "2027-01-04", setting), null)
  assert.ok(transitionProblem(current, target, "2026-12-01", setting))
  assert.ok(transitionProblem(current, target, "2027-07-01", setting))
  assert.ok(transitionProblem(current, { ...target, status: "ACTIVE" }, "2027-01-04", setting))
  assert.ok(transitionProblem(current, view("2027/2028", "Genap"), "2028-01-04", setting))
  assert.ok(transitionProblem({ ...current, end: "2027-01-05" }, target, "2027-01-04", setting))
  assert.equal(transitionProblem(null, target, "2027-01-04", setting), null)
  assert.equal(transitionProblem(null, current.status === "ACTIVE" ? { ...current, status: "DRAFT" } : current, "2026-12-01", setting), null)
})

test("initial registration recovers stale or invalid legacy settings without skipping an existing active period", () => {
  const stale = { academicYear: "2025/2026", semester: "Ganjil" }
  assert.deepEqual(initialAcademicPeriod(stale, "2026-12-01"), suggestedPeriod("2026/2027", "Ganjil"))
  assert.deepEqual(initialAcademicPeriod({ academicYear: "invalid", semester: "" }, "2027-01-04"), suggestedPeriod("2026/2027", "Genap"))
  assert.equal(initialAcademicPeriod(null, "invalid"), null)
  assert.equal(transitionProblem(null, view("2026/2027", "Ganjil"), "2026-12-01", stale), null)
  assert.ok(transitionProblem(view("2025/2026", "Ganjil", "ACTIVE"), view("2026/2027", "Ganjil"), "2026-12-01", stale))
})

test("historical report date is clamped inside the selected inclusive semester", () => {
  const period = suggestedPeriod("2026/2027", "Ganjil")!
  assert.equal(clampDateToPeriod("2027-02-01", period), "2026-12-31")
  assert.equal(clampDateToPeriod("2026-06-30", period), "2026-07-01")
  assert.equal(clampDateToPeriod("2026-08-17", period), "2026-08-17")
  assert.equal(clampDateToPeriod("2027-02-01", null), "2027-02-01")
})
