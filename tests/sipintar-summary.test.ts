import assert from "node:assert/strict"
import test from "node:test"
import { summaryRange, summarizePortalVisits } from "../lib/sipintar-summary"
import { parseSchoolDate } from "../lib/school-date"

test("summary range rejects partial, impossible, duplicate, reversed and unknown filters", () => {
  assert.equal(summaryRange(new URLSearchParams()), null)
  assert.deepEqual(summaryRange(new URLSearchParams("from=2026-01-01&to=2026-02-28")), { from: "2026-01-01", to: "2026-02-28" })
  for (const query of ["from=2026-01-01", "from=2026-02-30&to=2026-03-01", "from=2026-03-01&to=2026-01-01", "classId=x", "from=2026-01-01&from=2026-01-02&to=2026-02-28"]) assert.throws(() => summaryRange(new URLSearchParams(query)))
})

test("visit aggregates deduplicate students, fill zero months and preserve complaint-treatment relation without identities", () => {
  const visits = [
    { occurredAt: parseSchoolDate("2026-01-01")!, complaint: "Pusing", treatment: "Istirahat", studentId: "fictional-a" },
    { occurredAt: parseSchoolDate("2026-01-02")!, complaint: " pusing ", treatment: "Minum", studentId: "fictional-a" },
    { occurredAt: parseSchoolDate("2026-03-03")!, complaint: "Luka", treatment: "Perban", studentId: "fictional-b" },
  ]
  const summary = summarizePortalVisits(visits)
  assert.equal(summary.total, 3)
  assert.equal(summary.students, 2)
  assert.equal(summary.average, 1)
  assert.deepEqual(summary.monthly.map(row => row.count), [2, 0, 1])
  assert.equal(summary.complaints[0].count, 2)
  assert.equal(summary.treatmentByComplaint.pusing.length, 2)
  assert.equal(summary.partialFinalMonth, true)
  assert.ok(!JSON.stringify(summary).includes("fictional-"))
  assert.equal(summarizePortalVisits([]).total, 0)
  assert.equal(summarizePortalVisits([]).peak, null)
})
