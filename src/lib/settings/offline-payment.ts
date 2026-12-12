import 'server-only'

import { query } from '@/lib/db/client'
import { logServerError } from '@/lib/security/error-log'

export type OfflinePaymentSettings = {
  countInReports: boolean
}

// Fails closed toward NOT counting offline payments — the more conservative
// failure mode given the client's current instruction, so a DB error never
// accidentally surfaces a payment that's supposed to stay hidden.
const DEFAULT_SETTINGS: OfflinePaymentSettings = {
  countInReports: false
}

type Row = {
  count_in_reports: number
}

// Marks a `payments` row created by the "Mark as Paid" offline/cash flow
// (mark-paid, mark-auction-fee-paid) — reuse this exact fragment anywhere a
// query needs to exclude them, rather than re-typing the literal string.
export const OFFLINE_PAYMENT_MARKER_SQL = "razorpay_order_id LIKE 'OFFLINE-%'"

/**
 * Admin-editable toggle (migration 0103) for whether offline/cash payments
 * recorded via "Mark as Paid" count in the Payments list, dashboard revenue
 * totals, and reports/exports. Defaults to OFF (excluded) per explicit
 * request (2026-12-13): "client ko chahiye ki payment entry count na ho,
 * bas likha aaye ki payment in bank — lekin iska bharosa nahi hai, kal bole
 * ga ki ye payments show honi chahiye" — a toggle, not a hardcoded removal,
 * so reversing this decision later needs one setting flip, not a redeploy.
 * Reverting an offline payment (revert-offline-payment/revert-auction-fee-
 * payment routes) and the application's own detail page always still show
 * and can act on these payments regardless of this setting — only
 * aggregate/list views respect it.
 */
export async function getOfflinePaymentSettings(): Promise<OfflinePaymentSettings> {
  try {
    const rows = await query<Row[]>(`SELECT count_in_reports FROM offline_payment_settings WHERE id = 1 LIMIT 1`)

    const row = rows[0]

    if (!row) return DEFAULT_SETTINGS

    return { countInReports: Boolean(row.count_in_reports) }
  } catch (error) {
    logServerError('settings.offline-payment', error)

    return DEFAULT_SETTINGS
  }
}
