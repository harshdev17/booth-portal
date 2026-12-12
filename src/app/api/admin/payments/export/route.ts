import { type NextRequest } from 'next/server'

import { getPaymentStatusConfig } from '@/lib/applications/status-config'
import { logAudit } from '@/lib/audit/log'
import { query } from '@/lib/db/client'
import { toCsvField } from '@/lib/export/csv'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'
import { getOfflinePaymentSettings, OFFLINE_PAYMENT_MARKER_SQL } from '@/lib/settings/offline-payment'

// Depends on request.nextUrl.searchParams — must stay dynamic, same reason
// as api/admin/applications/export/route.ts's own comment.
export const dynamic = 'force-dynamic'

const PURPOSE_LABELS: Record<string, string> = {
  registration: 'Registration Fee',
  pay_now: 'Allotment Payment',
  auction_fee: 'Auction Participation Fee',
  auction_final: 'Auction Final Payment'
}

type ExportRow = {
  application_number: string
  representative_name: string
  category_name: string
  purpose: string
  amount_paise: number
  status: string
  razorpay_order_id: string | null
  created_at: string
  updated_at: string
}

/**
 * CSV export for the Payments page — honours the same q/status/category/
 * purpose filters currently applied on screen, same pattern as every other
 * admin list's "Export to CSV" (applications, inventory, reports).
 */
export async function GET(request: NextRequest) {
  try {
    const session = await requirePermission('payment:view')

    const q = request.nextUrl.searchParams.get('q')
    const statusParam = request.nextUrl.searchParams.get('status')
    const categoryParam = request.nextUrl.searchParams.get('category')
    const purposeParam = request.nextUrl.searchParams.get('purpose')
    const methodParam = request.nextUrl.searchParams.get('method')

    const conditions: string[] = []
    const params: unknown[] = []

    if (statusParam && statusParam !== 'all') {
      conditions.push('p.status = ?')
      params.push(statusParam)
    }

    if (categoryParam && categoryParam !== 'all') {
      conditions.push('c.slug = ?')
      params.push(categoryParam)
    }

    if (purposeParam && purposeParam !== 'all') {
      conditions.push('p.purpose = ?')
      params.push(purposeParam)
    }

    if (q && q.trim()) {
      conditions.push('(a.application_number LIKE ? OR a.representative_name LIKE ? OR p.razorpay_order_id LIKE ?)')
      const pattern = `%${q.trim()}%`

      params.push(pattern, pattern, pattern)
    }

    const { countInReports } = await getOfflinePaymentSettings()

    // Same override rule as the Payments page itself: an explicit
    // method=offline/online (from the on-screen filter) always wins over
    // the toggle's own blanket exclusion, so exporting what's on screen
    // actually matches what's on screen.
    if (methodParam === 'offline') {
      conditions.push(`p.${OFFLINE_PAYMENT_MARKER_SQL}`)
    } else if (methodParam === 'online') {
      conditions.push(`NOT (p.${OFFLINE_PAYMENT_MARKER_SQL})`)
    } else if (!countInReports) {
      conditions.push(`NOT (p.${OFFLINE_PAYMENT_MARKER_SQL})`)
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    const rows = await query<ExportRow[]>(
      `SELECT a.application_number, a.representative_name, c.name AS category_name,
              p.purpose, p.amount_paise, p.status, p.razorpay_order_id, p.created_at, p.updated_at
       FROM payments p
       JOIN applications a ON a.id = p.application_id
       JOIN categories c ON c.id = a.category_id
       ${whereClause}
       ORDER BY p.created_at DESC`,
      params
    )

    const header = [
      'Application Number',
      'Applicant',
      'Category',
      'Payment Type',
      'Amount (₹)',
      'Status',
      'Razorpay Order ID',
      'Created At',
      'Updated At'
    ]

    const body = rows.map(row => [
      row.application_number,
      row.representative_name,
      row.category_name,
      PURPOSE_LABELS[row.purpose] ?? row.purpose.replace(/_/g, ' '),
      (row.amount_paise / 100).toString(),
      getPaymentStatusConfig(row.status).label,
      row.razorpay_order_id ?? '',
      new Date(row.created_at).toISOString(),
      new Date(row.updated_at).toISOString()
    ])

    // UTF-8 BOM prefix — Excel otherwise garbles any non-ASCII text (Hindi/
    // Punjabi applicant names) on open.
    const csv = '﻿' + [header, ...body].map(line => line.map(toCsvField).join(',')).join('\r\n')

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'payments.exported',
      module: 'payments',
      entityType: 'payment',
      entityId: 'filtered',
      newValue: { rowCount: rows.length, status: statusParam, category: categoryParam, purpose: purposeParam, q }
    })

    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="payments-${new Date().toISOString().slice(0, 10)}.csv"`
      }
    })
  } catch (error) {
    logServerError('api.admin.payments.export', error)

    return new Response('Failed to generate export.', { status: 500 })
  }
}
