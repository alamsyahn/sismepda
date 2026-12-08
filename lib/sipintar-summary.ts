import { isPartialFinalMonth, monthlyVisitStats, peakMonth, rankTerms, treatmentRankingByComplaint, type TrendVisit } from "./euks-trends"
import { parseSchoolDate } from "./school-date"

/** A pair is required; unknown/duplicate parameters never silently change scope. */
export function summaryRange(params: URLSearchParams) {
  for (const key of params.keys()) {
    if (!["from", "to"].includes(key) || params.getAll(key).length !== 1) throw new Error("Rentang tanggal tidak valid.")
  }
  if (!params.size) return null
  const from = parseSchoolDate(params.get("from")), to = parseSchoolDate(params.get("to"))
  if (!from || !to || from > to) throw new Error("Isi tanggal mulai dan akhir yang valid.")
  return { from, to }
}

export function summarizePortalVisits(visits: TrendVisit[]) {
  const monthly = monthlyVisitStats(visits)
  const lastVisitDate = visits.reduce<string | null>((last, visit) => !last || visit.occurredAt > last ? visit.occurredAt : last, null)
  return {
    total: visits.length,
    students: new Set(visits.map(visit => visit.studentId).filter(Boolean)).size,
    average: monthly.length ? visits.length / monthly.length : 0,
    monthly,
    peak: peakMonth(monthly),
    lastVisitDate,
    partialFinalMonth: lastVisitDate ? isPartialFinalMonth(parseSchoolDate(lastVisitDate)!) : false,
    complaints: rankTerms(visits.map(visit => visit.complaint), 10),
    treatments: rankTerms(visits.map(visit => visit.treatment), 10),
    treatmentByComplaint: treatmentRankingByComplaint(visits, 10),
  }
}
