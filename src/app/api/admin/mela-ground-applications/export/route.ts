import { type NextRequest } from 'next/server'

import { getApplicationStatusConfig } from '@/lib/applications/status-config'
import { logAudit } from '@/lib/audit/log'
import { query } from '@/lib/db/client'
import { toCsvField, toCsvTextField } from '@/lib/export/csv'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'

// Depends on request.nextUrl.searchParams — must stay dynamic, same reason
// as api/admin/applications/export/route.ts's own comment.
export const dynamic = 'force-dynamic'

type ExportRow = {
  application_number: string
  representative_name: string
  mobile_number: string
  email: string
  stall_number: string | null
  status: string
  payment_status: string | null
  payment_amount_paise: number | null
  created_at: string
}

/**
 * CSV export for the Mela Ground Applications page — fixed to the Mela
 * Ground category (resolved the same way page.tsx does), honours the
 * same status/q filters currently applied on screen (per explicit
 * request, 2026-12-04: "export ka option on basis of filters").
 */
export async function GET(request: NextRequest) {
  try {
    const session = await requirePermission('application:view')

    const statusParam = request.nextUrl.searchParams.get('status')
    const q = request.nextUrl.searchParams.get('q')

    const categoryRows = await query<Array<{ id: number }>>(
      `SELECT id FROM categories WHERE external_apply_url IS NOT NULL AND name LIKE '%Mela Ground%' LIMIT 1`
    )

    const category = categoryRows[0] ?? null

    if (!category) {
      return new Response('No category matching "Mela Ground" with an external-apply form was found.', { status: 404 })
    }

    const conditions = [`a.category_id = ?`]
    const params: unknown[] = [category.id]

    if (statusParam) {
      conditions.push(`a.status = ?`)
      params.push(statusParam)
    }

    if (q && q.trim()) {
      conditions.push(`(a.application_number LIKE ? OR a.representative_name LIKE ? OR a.mobile_number LIKE ? OR a.email LIKE ?)`)
      const pattern = `%${q.trim()}%`

      params.push(pattern, pattern, pattern, pattern)
    }

    const rows = await query<ExportRow[]>(
      `SELECT a.application_number, a.representative_name, a.mobile_number, a.email,
              COALESCE(su.stall_number, da_su.stall_number) AS stall_number,
              a.status,
              COALESCE(p.status, da.payment_status) AS payment_status,
              COALESCE(p.amount_paise, da.payment_amount_paise) AS payment_amount_paise,
              a.created_at
       FROM applications a
       LEFT JOIN shop_units su ON su.allotted_to_application_id = a.id
       LEFT JOIN direct_allotments da ON da.application_id = a.id AND da.status = 'active'
       LEFT JOIN shop_units da_su ON da_su.id = da.shop_unit_id
       LEFT JOIN (
         SELECT p1.application_id, p1.status, p1.amount_paise
         FROM payments p1
         JOIN (
           SELECT application_id, MAX(id) AS max_id
           FROM payments
           WHERE purpose IN ('pay_now', 'auction_final')
           GROUP BY application_id
         ) p_max ON p_max.max_id = p1.id
       ) p ON p.application_id = a.id
       WHERE ${conditions.join(' AND ')}
       ORDER BY a.created_at DESC`,
      params
    )

    const header = ['Application Number', 'Representative Name', 'Mobile Number', 'Email', 'Stall Number', 'Status', 'Payment Status', 'Amount (₹)', 'Created At']

    const body = rows.map(row => [
      row.application_number,
      row.representative_name,
      row.mobile_number,
      row.email,
      row.stall_number ?? '',
      getApplicationStatusConfig(row.status).label,
      row.payment_status ?? '',
      row.payment_amount_paise !== null ? (row.payment_amount_paise / 100).toString() : '',
      new Date(row.created_at).toISOString()
    ])

    // Mobile Number is a numeric-looking column forced to text — otherwise
    // Excel renders it in scientific notation (confirmed live, 2026-12-08).
    const mobileColumnIndex = header.indexOf('Mobile Number')

    // UTF-8 BOM prefix — without it, Excel renders Hindi/Punjabi text (e.g.
    // in representative_name) as mojibake (confirmed live, 2026-12-08).
    const csv =
      '﻿' +
      [header, ...body]
        .map(line => line.map((value, index) => (index === mobileColumnIndex ? toCsvTextField(value) : toCsvField(value))).join(','))
        .join('\r\n')

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'mela_ground_applications.exported',
      module: 'applications',
      entityType: 'application',
      entityId: 'filtered',
      newValue: { rowCount: rows.length, status: statusParam, q }
    })

    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="mela-ground-applications-${new Date().toISOString().slice(0, 10)}.csv"`
      }
    })
  } catch (error) {
    logServerError('api.admin.mela-ground-applications.export', error)

    return new Response('Failed to generate export.', { status: 500 })
  }
}
