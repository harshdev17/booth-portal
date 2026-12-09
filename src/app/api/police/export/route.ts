import { NextResponse } from 'next/server'

import { query } from '@/lib/db/client'
import { decryptAadhaar } from '@/lib/applications/aadhaar-crypto'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'

type PoliceExportRow = {
  stall_number: string | null
  shop_type: string | null
  direction: string | null
  category_name: string
  application_number: string
  representative_name: string
  organisation_name: string
  father_name: string
  mobile_number: string
  alternate_mobile: string | null
  aadhaar_last4: string
  aadhaar_ciphertext: Buffer | null
  direct_aadhaar_number: string | null
  address: string | null
  district: string
  state: string
  pin_code: string | null
  police_station_name: string
  police_station_address: string | null
  work_purpose: string | null
  submitted_at: string | null
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  const str = String(value).replace(/\r?\n/g, ' ').trim()
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

// Numeric-looking columns (Mobile Number, Alternate Mobile, full Aadhaar,
// PIN Code) are forced to text — a bare numeric CSV cell is auto-converted
// by Excel: a 10-digit mobile number renders in scientific notation and a
// leading zero in a PIN code/Aadhaar is lost (confirmed live, 2026-12-08).
function escapeCsvCellAsText(value: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  const str = String(value).replace(/\r?\n/g, ' ').trim()
  return str ? `"=""${str.replace(/"/g, '""')}"""` : ''
}

export async function GET(request: Request) {
  try {
    await requirePermission('police:view')

    const { searchParams } = new URL(request.url)
    const q = searchParams.get('q')?.trim() || ''
    const category = searchParams.get('category')?.trim() || ''

    const conditions: string[] = [
      'c.external_apply_url IS NULL',
      'su.stall_number IS NOT NULL',
      "su.status = 'allotted'",
      "(a.id IS NULL OR a.status = 'allotted')",
      "(da.id IS NULL OR da.payment_status IS NULL OR da.payment_status IN ('paid', 'success', 'exempt', 'not_required'))",
      "((da.id IS NOT NULL AND da.status = 'active') OR su.allotted_to_application_id IS NOT NULL)"
    ]
    const params: unknown[] = []

    if (category) {
      conditions.push('c.slug = ?')
      params.push(category)
    }

    if (q) {
      const term = `%${q}%`
      conditions.push(
        '(COALESCE(a.application_number, da.application_number) LIKE ? OR COALESCE(a.representative_name, da.contact_person, da.allottee_name) LIKE ? OR COALESCE(a.organisation_name, da.allottee_name) LIKE ? OR COALESCE(a.mobile_number, da.mobile_number) LIKE ? OR a.police_station_name LIKE ? OR su.stall_number LIKE ?)'
      )
      params.push(term, term, term, term, term, term)
    }

    const whereClause = conditions.join(' AND ')

    const rows = await query<PoliceExportRow[]>(
      `SELECT 
          su.stall_number,
          su.shop_type,
          su.direction,
          c.name AS category_name,
          COALESCE(a.application_number, da.application_number, CONCAT('STALL-', su.stall_number)) AS application_number,
          COALESCE(a.representative_name, da.contact_person, da.allottee_name, 'Allotted Vendor') AS representative_name,
          COALESCE(a.organisation_name, da.allottee_name, '—') AS organisation_name,
          COALESCE(a.father_name, da.father_name, '—') AS father_name,
          COALESCE(a.mobile_number, da.mobile_number, '—') AS mobile_number,
          a.alternate_mobile,
          COALESCE(a.aadhaar_last4, RIGHT(da.aadhaar_number, 4), '—') AS aadhaar_last4,
          a.aadhaar_ciphertext,
          da.aadhaar_number AS direct_aadhaar_number,
          COALESCE(a.address, da.address, '—') AS address,
          COALESCE(a.district, '—') AS district,
          COALESCE(a.state, '—') AS state,
          a.pin_code,
          COALESCE(a.police_station_name, '—') AS police_station_name,
          a.police_station_address,
          COALESCE(a.work_purpose, da.work_purpose) AS work_purpose,
          COALESCE(a.submitted_at, da.allotted_at, su.created_at) AS submitted_at
       FROM shop_units su
       JOIN categories c ON c.id = su.category_id
       LEFT JOIN applications a ON a.id = su.allotted_to_application_id
       LEFT JOIN (
         SELECT da1.*
         FROM direct_allotments da1
         JOIN (
           SELECT shop_unit_id, MAX(id) AS max_id
           FROM direct_allotments
           WHERE status = 'active'
           GROUP BY shop_unit_id
         ) da_max ON da_max.max_id = da1.id
       ) da ON da.shop_unit_id = su.id
       WHERE ${whereClause}
       ORDER BY CAST(su.stall_number AS UNSIGNED) ASC, su.stall_number ASC, su.id DESC`,
      params
    )

    const headers = [
      'Stall Number',
      'Shop Type',
      'Direction',
      'Category',
      'Application Number',
      'Representative / Vendor Name',
      'Organisation / Allottee Name',
      'Father Name',
      'Mobile Number',
      'Alternate Mobile',
      'Aadhaar Number',
      'Address',
      'District',
      'State',
      'PIN Code',
      'Police Station',
      'Police Station Address',
      'Work / Business Purpose',
      'Allotted / Submitted Date'
    ]

    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map(row => {
        let fullAadhaar = '—'
        if (row.aadhaar_ciphertext) {
          try {
            fullAadhaar = decryptAadhaar(row.aadhaar_ciphertext) || (row.aadhaar_last4 !== '—' ? `•••• ${row.aadhaar_last4}` : '—')
          } catch {
            fullAadhaar = row.aadhaar_last4 !== '—' ? `•••• ${row.aadhaar_last4}` : '—'
          }
        } else if (row.direct_aadhaar_number) {
          fullAadhaar = row.direct_aadhaar_number
        } else if (row.aadhaar_last4 && row.aadhaar_last4 !== '—') {
          fullAadhaar = `•••• ${row.aadhaar_last4}`
        }

        const textColumns = new Set([8, 9, 10, 14]) // Mobile Number, Alternate Mobile, Aadhaar Number, PIN Code

        return [
          row.stall_number,
          row.shop_type,
          row.direction,
          row.category_name,
          row.application_number,
          row.representative_name,
          row.organisation_name,
          row.father_name,
          row.mobile_number,
          row.alternate_mobile,
          fullAadhaar,
          row.address,
          row.district,
          row.state,
          row.pin_code,
          row.police_station_name,
          row.police_station_address,
          row.work_purpose,
          row.submitted_at ? new Date(row.submitted_at).toISOString().slice(0, 10) : ''
        ]
          .map((value, index) => (textColumns.has(index) && /^\d+$/.test(String(value ?? '')) ? escapeCsvCellAsText(value) : escapeCsvCell(value)))
          .join(',')
      })
    ]

    // UTF-8 BOM so Excel opens Hindi/Unicode text cleanly
    const csvContent = '\uFEFF' + csvLines.join('\r\n')
    const dateStamp = new Date().toISOString().slice(0, 10)

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="police-allotted-stalls-${dateStamp}.csv"`,
        'Cache-Control': 'no-store'
      }
    })
  } catch (error) {
    logServerError('api.police.export', error)
    return NextResponse.json({ error: 'Failed to export allotted stalls' }, { status: 500 })
  }
}
