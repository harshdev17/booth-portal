import { NextResponse } from 'next/server'

import { query } from '@/lib/db/client'
import { requirePermission } from '@/lib/rbac/authorize'
import { encodeId } from '@/lib/security/opaque-id'

type Row = {
  id: number
  application_number: string
  representative_name: string
  organisation_name: string | null
  mobile_number: string
  category_id: number
  category_name: string
}

/**
 * Lookup used by the Direct Allotment page's "Existing Application" mode
 * (.ai/CHANGELOG.md 2026-12-05) — lets the admin allot a stall directly to
 * an application that already went through the normal apply flow, instead
 * of only ever creating a brand-new allottee record from scratch. Restricted
 * to status = 'approved' only, per explicit request: these are exactly the
 * applications "approved for draw" that are eligible for a booth, so this
 * can never be used to backdoor-allot a stall to an application still under
 * review, rejected, or already allotted elsewhere.
 */
export async function GET(request: Request) {
  await requirePermission('allotment:perform')

  const { searchParams } = new URL(request.url)
  const q = (searchParams.get('q') ?? '').trim()

  if (q.length < 3) {
    return NextResponse.json({ results: [] })
  }

  const like = `%${q}%`

  const rows = await query<Row[]>(
    `SELECT a.id, a.application_number, a.representative_name, a.organisation_name, a.mobile_number,
            a.category_id, c.name AS category_name
     FROM applications a
     JOIN categories c ON c.id = a.category_id
     WHERE a.status IN ('approved', 'auction_fee_paid')
       AND (a.application_number LIKE ? OR a.mobile_number LIKE ? OR a.representative_name LIKE ?)
     ORDER BY a.created_at DESC
     LIMIT 20`,
    [like, like, like]
  )

  return NextResponse.json({
    results: rows.map(row => ({
      id: encodeId(row.id),
      applicationNumber: row.application_number,
      representativeName: row.representative_name,
      organisationName: row.organisation_name,
      mobileNumber: row.mobile_number,
      categoryId: row.category_id,
      categoryName: row.category_name
    }))
  })
}
