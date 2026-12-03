// A stall_number is normally a single value ("101"), but can also be a
// range string ("103-105") when several adjacent physical booths were
// combined into one shop_units row (one large stall). Every count shown to
// an admin (KPI cards, tab badges, category/direction breakdowns) must count
// physical booths, not rows, or a combined "103-105" row silently undercounts
// by 2.
//
// NOT every "N-M" looking string is a real range, though — "270-1" and
// "442-1" are single booths using a "<main number>-<sub number>" suffix
// convention (confirmed live, 2026-11-28: these inflated the Total Units KPI
// from ~387 to 1097, since `|1 - 270| + 1 = 270` was being counted for what
// is really one booth). A genuine combined range always counts UP (the
// second number is the larger one, e.g. "396-401", "670-675", "91-92") —
// "270-1"'s second number being smaller than the first is exactly what
// distinguishes a suffix from a real range, confirmed by the admin: "270-1
// hai to ye single hai ... if 270-272 hai to ye range hai".
/**
 * Parses a stall_number into its numeric span: a plain value like "101"
 * is the single-point span [101, 101]; a genuine combined range like
 * "103-105" is [103, 105]. A "<main>-<sub>" suffix like "270-1" (second
 * number not larger than the first) is NOT a range — see the note above —
 * so it's also treated as a single-point span at its first number, with
 * `suffix` set to the second number so two different sub-units of the same
 * main number ("270-1" vs "270-2") are distinguishable — see
 * `stallSpansOverlap` below.
 */
export function parseStallSpan(
  stallNumber: string | null | undefined
): { start: number; end: number; suffix: number | null } | null {
  if (!stallNumber) return null

  const trimmed = stallNumber.trim()
  const rangeMatch = trimmed.match(/^(\d+)\s*-\s*(\d+)$/)

  if (rangeMatch) {
    const first = Number(rangeMatch[1])
    const second = Number(rangeMatch[2])

    if (second > first) return { start: first, end: second, suffix: null }

    return { start: first, end: first, suffix: second }
  }

  const singleMatch = trimmed.match(/^(\d+)$/)

  if (singleMatch) {
    const value = Number(singleMatch[1])

    return { start: value, end: value, suffix: null }
  }

  return null
}

/**
 * Whether two stall_number values' numeric spans overlap at all. Two
 * "<main>-<sub>" suffix-style numbers sharing the same main number (e.g.
 * "270-1" and "270-2") are DIFFERENT physical booths, not a clash — they
 * only overlap if their sub-numbers also match (confirmed live, 2026-12-03:
 * "270-1" existing as 'allotted' wrongly blocked adding "270-2" as a brand
 * new, distinct stall). A suffix-style number still correctly overlaps a
 * genuine range or plain number that covers its main number (e.g. "270-1"
 * vs a combined range "268-272", or vs a plain "270").
 */
export function stallSpansOverlap(a: string | null | undefined, b: string | null | undefined): boolean {
  const spanA = parseStallSpan(a)
  const spanB = parseStallSpan(b)

  if (!spanA || !spanB) return false

  if (spanA.suffix !== null && spanB.suffix !== null && spanA.start === spanB.start) {
    return spanA.suffix === spanB.suffix
  }

  return spanA.start <= spanB.end && spanB.start <= spanA.end
}

export function getPhysicalBoothCount(stallNumber: string | null | undefined): number {
  if (!stallNumber) return 0

  const span = parseStallSpan(stallNumber)

  if (!span) return 1

  return span.end - span.start + 1
}
