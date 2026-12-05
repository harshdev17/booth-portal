import type { Metadata } from 'next'

import { DownloadIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import TablePagination from '@/components/shared/TablePagination'
import { query } from '@/lib/db/client'
import { parsePageSize, resolveLimit } from '@/lib/pagination'
import { requirePermission } from '@/lib/rbac/authorize'
import { encodeId } from '@/lib/security/opaque-id'
import MelaGroundApplicationsFilterBar from '@/views/admin/mela-ground-applications/MelaGroundApplicationsFilterBar'
import MelaGroundApplicationsTableClient from '@/views/admin/mela-ground-applications/MelaGroundApplicationsTableClient'
import CategoryPaymentDeadlineBar from '@/views/admin/mela-ground-applications/CategoryPaymentDeadlineBar'

const DEFAULT_PAGE_SIZE = 25

export const metadata: Metadata = {
  title: 'Jyotisar SARAS Applications — IGM Admin Portal'
}

export type MelaGroundApplicationRow = {
  id: number
  encoded_id: string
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
 * Dedicated page for Jyotisar SARAS's own applications, created via its
 * Declare Result tab's Google-Form-applicant upload (or the Add dialog
 * here). Per explicit request (2026-12-04): a page named for Jyotisar SARAS
 * specifically, not a shared "External Category" list across every
 * external-apply category — Saras Jyotisar gets its own separate page when
 * that's asked for, rather than a category filter on this one.
 */
const JyotisarSarasApplicationsPage = async ({
  searchParams
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string; pageSize?: string }>
}) => {
  await requirePermission('application:view')

  const { status: statusParam, q, page: pageParam, pageSize: pageSizeParam } = await searchParams
  const pageSize = parsePageSize(pageSizeParam, DEFAULT_PAGE_SIZE)
  const page = pageSize === 'all' ? 1 : Math.max(1, Number(pageParam) || 1)
  const limit = resolveLimit(pageSize)
  const offset = pageSize === 'all' ? 0 : (page - 1) * pageSize

  const categoryRows = await query<Array<{ id: number; name: string; allotment_payment_deadline_at: string | null }>>(
    `SELECT id, name, allotment_payment_deadline_at FROM categories WHERE external_apply_url IS NOT NULL AND name LIKE '%Jyotisar%' LIMIT 1`
  )

  const category = categoryRows[0] ?? null

  const conditions = category ? [`a.category_id = ?`] : [`1 = 0`]
  const params: unknown[] = category ? [category.id] : []

  if (statusParam) {
    conditions.push(`a.status = ?`)
    params.push(statusParam)
  }

  if (q && q.trim()) {
    conditions.push(`(a.application_number LIKE ? OR a.representative_name LIKE ? OR a.mobile_number LIKE ? OR a.email LIKE ?)`)
    const pattern = `%${q.trim()}%`

    params.push(pattern, pattern, pattern, pattern)
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`

  const [rawRows, countRows] = await Promise.all([
    query<Omit<MelaGroundApplicationRow, 'encoded_id'>[]>(
      `SELECT a.id, a.application_number, a.representative_name, a.mobile_number, a.email,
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
       ${whereClause}
       ORDER BY a.created_at DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params
    ),
    query<Array<{ total: number }>>(`SELECT COUNT(*) AS total FROM applications a ${whereClause}`, params)
  ])

  const rows: MelaGroundApplicationRow[] = rawRows.map(r => ({ ...r, encoded_id: encodeId(r.id) }))

  const total = countRows[0]?.total ?? 0
  const totalPages = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(total / pageSize))

  const buildUrl = (overrides: { page?: number; pageSize?: number | 'all' }) => {
    const sp = new URLSearchParams()
    const merged = { page, pageSize, ...overrides }

    if (statusParam) sp.set('status', statusParam)
    if (q) sp.set('q', q)
    if (merged.pageSize !== DEFAULT_PAGE_SIZE) sp.set('pageSize', String(merged.pageSize))
    if (merged.page && merged.page > 1) sp.set('page', String(merged.page))

    const qs = sp.toString()

    return qs ? `/admin/jyotisar-saras-applications?${qs}` : '/admin/jyotisar-saras-applications'
  }

  const exportQs = new URLSearchParams()

  if (statusParam) exportQs.set('status', statusParam)
  if (q) exportQs.set('q', q)

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex flex-wrap items-start justify-between gap-4'>
        <div>
          <h1 className='text-2xl font-bold tracking-tight text-[#0c2847]'>Jyotisar SARAS Applications</h1>
          <p className='text-sm text-muted-foreground'>
            Applications for Jyotisar SARAS (applicants filled a Google Form outside this portal) — created via the Declare Result
            upload or the Add button below.
          </p>
        </div>

        <Button variant='outline' render={<a href={`/api/admin/jyotisar-saras-applications/export?${exportQs.toString()}`} />}>
          <DownloadIcon className='size-4' />
          Export to CSV
        </Button>
      </div>

      {!category && (
        <Card className='shadow-xs border-red-200'>
          <CardContent className='pt-6 text-sm text-red-700'>
            No category matching &quot;Jyotisar SARAS&quot; with an external-apply form was found — set one up under Settings first.
          </CardContent>
        </Card>
      )}

      <Card className='shadow-xs'>
        <CardContent className='pt-6'>
          {category && (
        <CategoryPaymentDeadlineBar
          categoryId={category.id}
          initialDeadline={category.allotment_payment_deadline_at}
        />
      )}

      <MelaGroundApplicationsFilterBar />
        </CardContent>
      </Card>

      <Card className='shadow-xs'>
        <CardHeader className='border-b bg-muted/40 py-4'>
          <CardTitle className='text-base font-bold text-[#0c2847]'>Applications</CardTitle>
          <CardDescription className='text-xs'>{total} application(s)</CardDescription>
        </CardHeader>
        <MelaGroundApplicationsTableClient rows={rows} categoryId={category?.id ?? null} />
        <TablePagination
          page={page}
          totalPages={totalPages}
          totalItems={total}
          pageSize={pageSize}
          buildUrl={targetPage => buildUrl({ page: targetPage })}
          buildPageSizeUrl={targetSize => buildUrl({ pageSize: targetSize, page: 1 })}
        />
      </Card>
    </div>
  )
}

export default JyotisarSarasApplicationsPage
