// Shared, client-safe (no 'server-only') validation shape for a
// user/admin-supplied application number — deliberately NOT the same as
// declare-result.ts's own strict APPLICATION_NUMBER_PATTERN (which matches
// only the system's own auto-generated 6-digit format, for sheets that look
// up an EXISTING application by that exact generated number).
//
// This looser pattern additionally accepts an admin hand-assigned
// external-apply number with a category-code segment, e.g.
// "IGM-2026-MG-0120" (per explicit request, 2026-12-04) — used everywhere a
// client-supplied application number is validated for shape before a DB
// lookup (status check, print, receipt, allotment letter, summary, and the
// opaque application-number token's own shape check).
export const APPLICATION_NUMBER_LOOKUP_PATTERN = /^(?:IGM|KDB)-\d{4}-[A-Z0-9-]+$/i
