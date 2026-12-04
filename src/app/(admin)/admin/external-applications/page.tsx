import type { Metadata } from 'next'

import { DownloadIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import TablePagination from '@/components/shared/TablePagination'
import { query } from '@/lib/db/client'
import { parsePageSize, resolveLimit } from '@/lib/pagination'
import { requirePermission } from '@/lib/rbac/authorize'
import { encodeId } from '@/lib/security/opaque-id'
import ExternalApplicationsFilterBar from '@/views/admin/external-applications/ExternalApplicationsFilterBar'
import ExternalApplicationsTableClient from '@/views/admin/external-applications/ExternalApplicationsTableClient'

const DEFAULT_PAGE_SIZE = 25

export const metadata: Metadata = {
  title: 'External Category Applications — IGM Admin Portal'
}

export type ExternalApplicationRow = {
  id: number
  encoded_id: string
  application_number: string
  representative_name: string
  mobile_number: string
  email: string
  category_id: number
  category_name: string
  stall_number: string | null
  status: string
  payment_status: string | null
  payment_amount_paise: number | null
  created_at: string
}

/**
 * Lists every application created via the "external-apply" categories'
 * Declare Result upload (Saras Jyotisar, Mela Ground, etc. — categories
 * with external_apply_url set, whose applicants fill a Google Form outside
 * this portal). Separate from the main Applications list per explicit
 * request (2026-12-04): a dedicated sidebar page, filterable and
 * exportable on its own, since this data arrives through a different route
 * (a 3-field CSV upload, not the public apply form) and an admin tracking
 * it wants it isolated from the main application pipeline.
 */
const ExternalApplicationsPage = async ({
  searchParams
}: {
  searchParams: Promise<{ category?: string; status?: string; q?: string; page?: string; pageSize?: string }>
}) => {
  await requirePermission('application:view')

  const { category: categoryParam, status: statusParam, q, page: pageParam, pageSize: pageSizeParam } = await searchParams
  const pageSize = parsePageSize(pageSizeParam, DEFAULT_PAGE_SIZE)
  const page = pageSize === 'all' ? 1 : Math.max(1, Number(pageParam) || 1)
  const limit = resolveLimit(pageSize)
  const offset = pageSize === 'all' ? 0 : (page - 1) * pageSize

  const conditions = [`c.external_apply_url IS NOT NULL`]
  const params: unknown[] = []

  if (categoryParam) {
    conditions.push(`a.category_id = ?`)
    params.push(Number(categoryParam))
  }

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

  const [rawRows, countRows, categories] = await Promise.all([
    query<Omit<ExternalApplicationRow, 'encoded_id'>[]>(
      `SELECT a.id, a.application_number, a.representative_name, a.mobile_number, a.email,
              a.category_id, c.name AS category_name,
              COALESCE(su.stall_number, da_su.stall_number) AS stall_number,
              a.status,
              COALESCE(p.status, da.payment_status) AS payment_status,
              COALESCE(p.amount_paise, da.payment_amount_paise) AS payment_amount_paise,
              a.created_at
       FROM applications a
       JOIN categories c ON c.id = a.category_id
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
    query<Array<{ total: number }>>(
      `SELECT COUNT(*) AS total FROM applications a JOIN categories c ON c.id = a.category_id ${whereClause}`,
      params
    ),
    query<Array<{ id: number; name: string }>>(
      `SELECT id, name FROM categories WHERE external_apply_url IS NOT NULL ORDER BY display_order, name`
    )
  ])

  const rows: ExternalApplicationRow[] = rawRows.map(r => ({ ...r, encoded_id: encodeId(r.id) }))

  const total = countRows[0]?.total ?? 0
  const totalPages = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(total / pageSize))

  const buildUrl = (overrides: { page?: number; pageSize?: number | 'all' }) => {
    const sp = new URLSearchParams()
    const merged = { page, pageSize, ...overrides }

    if (categoryParam) sp.set('category', categoryParam)
    if (statusParam) sp.set('status', statusParam)
    if (q) sp.set('q', q)
    if (merged.pageSize !== DEFAULT_PAGE_SIZE) sp.set('pageSize', String(merged.pageSize))
    if (merged.page && merged.page > 1) sp.set('page', String(merged.page))

    const qs = sp.toString()

    return qs ? `/admin/external-applications?${qs}` : '/admin/external-applications'
  }

  const exportQs = new URLSearchParams()

  if (categoryParam) exportQs.set('category', categoryParam)
  if (statusParam) exportQs.set('status', statusParam)
  if (q) exportQs.set('q', q)

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex flex-wrap items-start justify-between gap-4'>
        <div>
          <h1 className='text-2xl font-bold tracking-tight text-[#0c2847]'>External Category Applications</h1>
          <p className='text-sm text-muted-foreground'>
            Applications created from an external-apply category&apos;s Declare Result upload (Saras Jyotisar, Mela Ground, etc.)
            — applicants who filled a Google Form outside this portal.
          </p>
        </div>

        <Button variant='outline' render={<a href={`/api/admin/external-applications/export?${exportQs.toString()}`} />}>
          <DownloadIcon className='size-4' />
          Export to CSV
        </Button>
      </div>

      <Card className='shadow-xs'>
        <CardContent className='pt-6'>
          <ExternalApplicationsFilterBar categories={categories} />
        </CardContent>
      </Card>

      <Card className='shadow-xs'>
        <CardHeader className='border-b bg-muted/40 py-4'>
          <CardTitle className='text-base font-bold text-[#0c2847]'>Applications</CardTitle>
          <CardDescription className='text-xs'>{total} application(s)</CardDescription>
        </CardHeader>
        <ExternalApplicationsTableClient rows={rows} categories={categories} />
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

export default ExternalApplicationsPage
