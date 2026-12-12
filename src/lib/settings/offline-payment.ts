import 'server-only'

// Marks a `payments` row created by the "Mark as Paid" offline/cash flow
// (mark-paid, mark-auction-fee-paid) — reuse this exact fragment anywhere a
// query needs to identify them (e.g. the revert routes, or the
// "Payment in Bank" badge's own `.startsWith('OFFLINE-')` check), regardless
// of whether that specific payment is currently counted in reports
// (see `payments.count_in_reports`, migration 0104).
export const OFFLINE_PAYMENT_MARKER_SQL = "razorpay_order_id LIKE 'OFFLINE-%'"
