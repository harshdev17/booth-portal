import type { Metadata } from 'next'

import { query } from '@/lib/db/client'
import { decryptAadhaar } from '@/lib/applications/aadhaar-crypto'
import { requirePermission } from '@/lib/rbac/authorize'
import { parsePageSize, resolveLimit } from '@/lib/pagination'
import { getPhysicalBoothCount } from '@/lib/inventory/stall-range'
import PoliceAllottedStallsView, { type PoliceAllottedItem } from '@/views/police/PoliceAllottedStallsView'

export const metadata: Metadata = {
  title: 'Police & Security Allotment Verification Portal — IGM 2026'
}

const DEFAULT_PAGE_SIZE = 25

export default async function PoliceDashboardPage({
  searchParams
}: {
  searchParams: Promise<{
    q?: string
    category?: string
    page?: string
    pageSize?: string
    sort?: string
    dir?: string
  }>
}) {
  await requirePermission('police:view')

  const { q, category, page: pageParam, pageSize: pageSizeParam, sort: sortParam, dir: dirParam } = await searchParams

  const pageSize = parsePageSize(pageSizeParam, DEFAULT_PAGE_SIZE)
  const page = pageSize === 'all' ? 1 : Math.max(1, Number(pageParam) || 1)
  const limit = resolveLimit(pageSize)
  const offset = pageSize === 'all' ? 0 : (page - 1) * pageSize

  // Show all stalls on which allotment has actually been COMPLETED (Commercial with payment/exempt + Custom/Direct)
  // Pending payment applications (status = 'payment_required' or su.status = 'reserved' or da.payment_status = 'pending')
  // are strictly excluded until payment is confirmed.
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

  if (q && q.trim()) {
    const term = `%${q.trim()}%`
    conditions.push(
      '(COALESCE(a.application_number, da.application_number) LIKE ? OR COALESCE(a.representative_name, da.contact_person, da.allottee_name) LIKE ? OR COALESCE(a.organisation_name, da.allottee_name) LIKE ? OR COALESCE(a.mobile_number, da.mobile_number) LIKE ? OR a.police_station_name LIKE ? OR su.stall_number LIKE ?)'
    )
    params.push(term, term, term, term, term, term)
  }

  const whereClause = conditions.join(' AND ')

  // Fetch summary counts, categories, and rows
  const [totalRows, categoryList, totalUnitsCount] = await Promise.all([
    query<Array<{ count: number }>>(
      `SELECT COUNT(DISTINCT su.id) AS count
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
       WHERE ${whereClause}`,
      params
    ),
    query<Array<{ id: number; name: string; slug: string; is_direct_allotment: number }>>(
      `SELECT id, name, slug, is_direct_allotment FROM categories WHERE status != 'archived' AND external_apply_url IS NULL ORDER BY is_direct_allotment ASC, display_order ASC`
    ),
    query<Array<{ stall_number: string; application_id: number | null; da_id: number | null }>>(
      `SELECT su.stall_number, a.id AS application_id, da.id AS da_id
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
       WHERE c.external_apply_url IS NULL
         AND su.stall_number IS NOT NULL
         AND su.status = 'allotted'
         AND (a.id IS NULL OR a.status = 'allotted')
         AND (da.id IS NULL OR da.payment_status IS NULL OR da.payment_status IN ('paid', 'success', 'exempt', 'not_required'))
         AND ((da.id IS NOT NULL AND da.status = 'active') OR su.allotted_to_application_id IS NOT NULL)`
    )
  ])

  const total = totalRows[0]?.count ?? 0

  // See src/app/(admin)/admin/police-stalls/page.tsx for why these two are
  // computed separately instead of reusing the same raw shop_units row count
  // (confirmed live, 2026-12-13: both cards wrongly showed the same 676).
  const totalAllottedStalls = totalUnitsCount.reduce((sum, row) => sum + getPhysicalBoothCount(row.stall_number), 0)
  const distinctCandidateKeys = new Set(
    totalUnitsCount.map(row => (row.application_id ? `app:${row.application_id}` : row.da_id ? `da:${row.da_id}` : `su:${row.stall_number}`))
  )
  const totalAllottedCandidates = distinctCandidateKeys.size

  const queryParams = [...params]
  let limitClause = ''
  if (limit !== null) {
    limitClause = 'LIMIT ? OFFSET ?'
    queryParams.push(limit, offset)
  }

  const SORT_COLUMNS: Record<string, string> = {
    stall: 'CAST(su.stall_number AS UNSIGNED)',
    app_number: "COALESCE(a.application_number, da.application_number, CONCAT('STALL-', su.stall_number))",
    applicant: "COALESCE(a.representative_name, da.contact_person, da.allottee_name, 'Allotted Vendor')",
    category: 'c.name',
    police_station: "COALESCE(a.police_station_name, '')",
    status: "COALESCE(a.status, 'allotted')"
  }
  const activeSort = sortParam && SORT_COLUMNS[sortParam] ? sortParam : 'stall'
  const activeDir: 'asc' | 'desc' = dirParam === 'desc' ? 'desc' : 'asc'
  const orderByClause = `${SORT_COLUMNS[activeSort]} ${activeDir === 'desc' ? 'DESC' : 'ASC'}, su.stall_number ASC, su.id DESC`

  const allottedAppsRaw = await query<
    Array<PoliceAllottedItem & { aadhaar_ciphertext?: Buffer | null; direct_aadhaar_number?: string | null }>
  >(
    `SELECT 
        COALESCE(a.id, da.application_id, 0) AS id,
        COALESCE(a.application_number, da.application_number, CONCAT('STALL-', su.stall_number)) AS application_number,
        COALESCE(a.representative_name, da.contact_person, da.allottee_name, 'Allotted Vendor') AS representative_name,
        COALESCE(a.organisation_name, da.allottee_name, '—') AS organisation_name,
        COALESCE(a.father_name, da.father_name, '—') AS father_name,
        COALESCE(a.police_station_name, '—') AS police_station_name,
        a.police_station_address,
        COALESCE(a.address, da.address, '—') AS address,
        COALESCE(a.state, '—') AS state,
        COALESCE(a.district, '—') AS district,
        a.pin_code,
        COALESCE(a.mobile_number, da.mobile_number, '—') AS mobile_number,
        a.alternate_mobile,
        COALESCE(a.aadhaar_last4, RIGHT(da.aadhaar_number, 4), '—') AS aadhaar_last4,
        a.aadhaar_ciphertext,
        da.aadhaar_number AS direct_aadhaar_number,
        COALESCE(a.work_purpose, da.work_purpose) AS work_purpose,
        COALESCE(a.status, 'allotted') AS status,
        COALESCE(a.submitted_at, da.allotted_at, su.created_at) AS submitted_at,
        c.name AS category_name,
        c.slug AS category_slug,
        c.is_direct_allotment,
        su.stall_number,
        su.shop_type,
        su.direction,
        COALESCE((SELECT COUNT(*) FROM application_documents ad WHERE ad.application_id = a.id), 0) AS doc_count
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
     ORDER BY ${orderByClause}
     ${limitClause}`,
    queryParams
  )

  const allottedApps: PoliceAllottedItem[] = allottedAppsRaw.map(({ aadhaar_ciphertext, direct_aadhaar_number, ...rest }) => {
    let aadhaar_number = '—'
    if (aadhaar_ciphertext) {
      try {
        aadhaar_number = decryptAadhaar(aadhaar_ciphertext) || (rest.aadhaar_last4 !== '—' ? `•••• ${rest.aadhaar_last4}` : '—')
      } catch {
        aadhaar_number = rest.aadhaar_last4 !== '—' ? `•••• ${rest.aadhaar_last4}` : '—'
      }
    } else if (direct_aadhaar_number) {
      aadhaar_number = direct_aadhaar_number
    } else if (rest.aadhaar_last4 && rest.aadhaar_last4 !== '—') {
      aadhaar_number = `•••• ${rest.aadhaar_last4}`
    }
    return { ...rest, aadhaar_number }
  })

  const buildPageUrl = (targetPage: number) => {
    const sp = new URLSearchParams()
    if (q) sp.set('q', q)
    if (category) sp.set('category', category)
    if (pageSize !== DEFAULT_PAGE_SIZE) sp.set('pageSize', String(pageSize))
    if (sortParam && SORT_COLUMNS[sortParam]) sp.set('sort', sortParam)
    if (dirParam === 'desc') sp.set('dir', 'desc')
    if (targetPage > 1) sp.set('page', String(targetPage))
    const qs = sp.toString()
    return qs ? `/police/dashboard?${qs}` : '/police/dashboard'
  }

  const buildPageSizeUrl = (targetSize: number | 'all') => {
    const sp = new URLSearchParams()
    if (q) sp.set('q', q)
    if (category) sp.set('category', category)
    if (targetSize !== DEFAULT_PAGE_SIZE) sp.set('pageSize', String(targetSize))
    if (sortParam && SORT_COLUMNS[sortParam]) sp.set('sort', sortParam)
    if (dirParam === 'desc') sp.set('dir', 'desc')
    const qs = sp.toString()
    return qs ? `/police/dashboard?${qs}` : '/police/dashboard'
  }

  const buildSortUrl = (col: string) => {
    const sp = new URLSearchParams()
    if (q) sp.set('q', q)
    if (category) sp.set('category', category)
    if (pageSize !== DEFAULT_PAGE_SIZE) sp.set('pageSize', String(pageSize))
    const nextDir = activeSort === col && activeDir === 'asc' ? 'desc' : 'asc'
    sp.set('sort', col)
    sp.set('dir', nextDir)
    return `/police/dashboard?${sp.toString()}`
  }

  return (
    <PoliceAllottedStallsView
      allottedApps={allottedApps}
      total={total}
      categoryList={categoryList}
      totalAllottedCount={totalAllottedCandidates}
      totalUnitsCount={totalAllottedStalls}
      page={page}
      pageSize={pageSize}
      buildPageUrl={buildPageUrl}
      buildPageSizeUrl={buildPageSizeUrl}
      sort={activeSort}
      dir={activeDir}
      buildSortUrl={buildSortUrl}
      viewMode='police'
    />
  )
}
