import type { Metadata } from 'next'

import Link from 'next/link'

import {
  AlertTriangleIcon,
  ClockIcon,
  CreditCardIcon,
  DownloadIcon,
  EyeIcon,
  GavelIcon,
  IndianRupeeIcon,
  SearchIcon,
  XCircleIcon
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import KpiCard from '@/components/shared/KpiCard'
import TablePagination from '@/components/shared/TablePagination'
import { getPaymentStatusConfig } from '@/lib/applications/status-config'
import { query } from '@/lib/db/client'
import { parsePageSize, resolveLimit } from '@/lib/pagination'
import { getCurrentUserPermissions, requirePermission } from '@/lib/rbac/authorize'
import { maskIdentifier } from '@/lib/security/mask'
import { encodeId } from '@/lib/security/opaque-id'
import AutoSubmitSearchInput from '@/components/shared/AutoSubmitSearchInput'
import AutoSubmitSelect from '@/components/shared/AutoSubmitSelect'
import BulkReconcileButton from '@/views/admin/payments/BulkReconcileButton'

export const metadata: Metadata = {
  title: 'Payments — IGM Admin Portal'
}

const PURPOSE_LABELS: Record<string, string> = {
  registration: 'Registration Fee',
  pay_now: 'Allotment Payment',
  auction_fee: 'Auction Participation Fee',
  auction_final: 'Auction Final Payment'
}

const DEFAULT_PAGE_SIZE = 25

const VALID_SORT_FIELDS: Record<string, string> = {
  date: 'p.created_at',
  amount: 'p.amount_paise',
  status: 'p.status',
  updated: 'p.updated_at'
}

type PaymentItem = {
  id: number
  application_id: number
  purpose: string
  amount_paise: number
  status: string
  razorpay_order_id: string | null
  razorpay_attempt_status: string | null
  razorpay_attempt_checked_at: string | null
  created_at: string
  updated_at: string
  application_number: string
  representative_name: string
  category_name: string
  category_slug: string
}

const PaymentsAdminPage = async ({
  searchParams
}: {
  searchParams: Promise<{
    q?: string
    status?: string
    category?: string
    purpose?: string
    method?: 'offline' | 'online'
    sort?: string
    dir?: 'asc' | 'desc'
    page?: string
    pageSize?: string
  }>
}) => {
  await requirePermission('payment:view')

  const permissions = await getCurrentUserPermissions()
  const canReconcile = !!permissions?.has('payment:reconcile')

  // Excludes any payment the admin chose to keep out of reports at the
  // moment they marked it paid (per-payment `count_in_reports`, migration
  // 0104) — unconditional, not gated on a global setting.
  const offlineExclusionSql = 'AND p.count_in_reports = 1'

  const { q, status, category, purpose, method, sort = 'date', dir = 'desc', page: pageParam, pageSize: pageSizeParam } =
    await searchParams

  const pageSize = parsePageSize(pageSizeParam, DEFAULT_PAGE_SIZE)
  const page = pageSize === 'all' ? 1 : Math.max(1, Number(pageParam) || 1)
  const limit = resolveLimit(pageSize)
  const offset = pageSize === 'all' ? 0 : (page - 1) * pageSize

  const conditions: string[] = []
  const params: unknown[] = []

  if (status && status !== 'all') {
    conditions.push('p.status = ?')
    params.push(status)
  }

  if (category && category !== 'all') {
    conditions.push('c.slug = ?')
    params.push(category)
  }

  if (purpose && purpose !== 'all') {
    // A comma-separated value (from the "Auction Fees" KPI card, which
    // covers both auction_fee and auction_final — there's no single
    // `payments.purpose` value for "any auction payment") expands to an IN
    // clause; a normal single value stays an exact match.
    const purposeValues = purpose.split(',').filter(Boolean)

    if (purposeValues.length > 1) {
      conditions.push(`p.purpose IN (${purposeValues.map(() => '?').join(', ')})`)
      params.push(...purposeValues)
    } else {
      conditions.push('p.purpose = ?')
      params.push(purpose)
    }
  }

  if (q && q.trim()) {
    conditions.push(
      `(a.application_number LIKE ? OR a.representative_name LIKE ? OR p.razorpay_order_id LIKE ?)`
    )
    const pattern = `%${q.trim()}%`

    params.push(pattern, pattern, pattern)
  }

  // An explicit method=offline (from clicking a "Payment in Bank" category
  // card) means the admin WANTS to see exactly those excluded rows, so it
  // overrides the default blanket exclusion below rather than fighting it —
  // the two conditions would otherwise cancel any result out entirely.
  if (method === 'offline') {
    conditions.push('p.count_in_reports = 0')
  } else if (method === 'online') {
    conditions.push('p.count_in_reports = 1')
  } else {
    conditions.push('p.count_in_reports = 1')
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const sortCol = VALID_SORT_FIELDS[sort] ?? 'p.created_at'
  const sortDir = dir.toLowerCase() === 'asc' ? 'ASC' : 'DESC'

  const [payments, categories, statsRows, purposeRows, categoryAllotmentRows, offlineCategoryRows, countRows] = await Promise.all([
    query<PaymentItem[]>(
      `SELECT p.id, p.application_id, p.purpose, p.amount_paise, p.status, p.razorpay_order_id,
              p.razorpay_attempt_status, p.razorpay_attempt_checked_at, p.created_at, p.updated_at,
              a.application_number, a.representative_name, c.name AS category_name, c.slug AS category_slug
       FROM payments p
       JOIN applications a ON a.id = p.application_id
       JOIN categories c ON c.id = a.category_id
       ${whereClause}
       ORDER BY ${sortCol} ${sortDir}
       LIMIT ${limit} OFFSET ${offset}`,
      params
    ),
    query<Array<{ id: number; name: string; slug: string }>>(
      `SELECT id, name, slug FROM categories WHERE status != 'archived' ORDER BY display_order ASC`
    ),
    query<Array<{ status: string; count: number; total_amount: number }>>(
      `SELECT status, COUNT(*) AS count, COALESCE(SUM(amount_paise), 0) AS total_amount
       FROM payments p WHERE 1=1 ${offlineExclusionSql} GROUP BY status`
    ),
    query<Array<{ purpose: string; count: number; total_amount: number }>>(
      `SELECT purpose, COUNT(*) AS count, COALESCE(SUM(amount_paise), 0) AS total_amount
       FROM payments p WHERE status = 'success' ${offlineExclusionSql} GROUP BY purpose`
    ),

    // Every category with a configured allotment fee (> 0, via the flat
    // amount or either shop-type override) gets a card, even if nothing has
    // been collected for it yet — not just categories with existing
    // successful 'pay_now' payments. The card shows what's actually been
    // collected so far (0 until the first payment comes in).
    query<Array<{ category_slug: string; category_name: string; total_amount: number; count: number }>>(
      `SELECT c.slug AS category_slug, c.name AS category_name,
              COALESCE(SUM(CASE WHEN p.status = 'success' AND p.count_in_reports = 1 THEN p.amount_paise END), 0) AS total_amount,
              COUNT(CASE WHEN p.status = 'success' AND p.count_in_reports = 1 THEN 1 END) AS count
       FROM categories c
       LEFT JOIN applications a ON a.category_id = c.id
       LEFT JOIN payments p ON p.application_id = a.id AND p.purpose = 'pay_now'
       WHERE c.status != 'archived'
         AND (
           COALESCE(c.allotment_amount_paise, 0) > 0
           OR COALESCE(c.allotment_amount_single_paise, 0) > 0
           OR COALESCE(c.allotment_amount_double_paise, 0) > 0
         )
       GROUP BY c.id, c.slug, c.name
       ORDER BY total_amount DESC, c.name ASC`
    ),

    // Separate "Payment in Bank" breakdown — payments the admin chose to
    // keep out of the main total (per-payment `count_in_reports = 0`,
    // migration 0104) still need to be visible SOMEWHERE on this page, per
    // explicit request (2026-12-13): "payment in bank ka ek section bana do
    // ... jis cat ki offline payments aayi hai, unka naam aa jaaye". Keyed
    // on `count_in_reports`, not the OFFLINE- marker — this section's real
    // meaning is "payments currently excluded from the total", which today
    // only ever happens via the offline Mark-as-Paid flow, but isn't
    // definitionally the same thing.
    query<Array<{ category_slug: string; category_name: string; total_amount: number; count: number }>>(
      `SELECT c.slug AS category_slug, c.name AS category_name,
              COALESCE(SUM(p.amount_paise), 0) AS total_amount,
              COUNT(*) AS count
       FROM payments p
       JOIN applications a ON a.id = p.application_id
       JOIN categories c ON c.id = a.category_id
       WHERE p.purpose = 'pay_now' AND p.status = 'success' AND p.count_in_reports = 0
       GROUP BY c.id, c.slug, c.name
       ORDER BY total_amount DESC, c.name ASC`
    ),
    query<Array<{ total: number }>>(
      `SELECT COUNT(*) AS total FROM payments p JOIN applications a ON a.id = p.application_id JOIN categories c ON c.id = a.category_id ${whereClause}`,
      params
    )
  ])

  const successRow = statsRows.find(r => r.status === 'success')
  const pendingRow = statsRows.find(r => r.status === 'pending')
  const failedRow = statsRows.find(r => r.status === 'failed')
  const totalCollectedPaise = Number(successRow?.total_amount ?? 0)

  const purposeMap = new Map(purposeRows.map(r => [r.purpose, r]))
  const registrationPaise = Number(purposeMap.get('registration')?.total_amount ?? 0)
  const registrationCount = Number(purposeMap.get('registration')?.count ?? 0)
  const allotmentPaise = Number(purposeMap.get('pay_now')?.total_amount ?? 0)
  const allotmentCount = Number(purposeMap.get('pay_now')?.count ?? 0)

  const auctionPaise =
    Number(purposeMap.get('auction_fee')?.total_amount ?? 0) + Number(purposeMap.get('auction_final')?.total_amount ?? 0)

  const auctionCount =
    Number(purposeMap.get('auction_fee')?.count ?? 0) + Number(purposeMap.get('auction_final')?.count ?? 0)

  const totalFiltered = countRows[0]?.total ?? 0
  const totalPages = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(totalFiltered / pageSize))

  const exportQs = new URLSearchParams()

  if (q) exportQs.set('q', q)
  if (status && status !== 'all') exportQs.set('status', status)
  if (category && category !== 'all') exportQs.set('category', category)
  if (purpose && purpose !== 'all') exportQs.set('purpose', purpose)
  if (method) exportQs.set('method', method)

  const buildUrl = (overrides: {
    q?: string
    status?: string
    category?: string
    purpose?: string
    method?: 'offline' | 'online' | ''
    sort?: string
    dir?: string
    page?: number
    pageSize?: number | 'all'
  }) => {
    const sp = new URLSearchParams()
    const merged = { q, status, category, purpose, method, sort, dir, page, pageSize, ...overrides }

    if (merged.q) sp.set('q', merged.q)
    if (merged.status && merged.status !== 'all') sp.set('status', merged.status)
    if (merged.category && merged.category !== 'all') sp.set('category', merged.category)
    if (merged.purpose && merged.purpose !== 'all') sp.set('purpose', merged.purpose)
    if (merged.method) sp.set('method', merged.method)
    if (merged.sort) sp.set('sort', merged.sort)
    if (merged.dir) sp.set('dir', merged.dir)
    if (merged.pageSize !== DEFAULT_PAGE_SIZE) sp.set('pageSize', String(merged.pageSize))
    if (merged.page && merged.page > 1) sp.set('page', String(merged.page))

    const qs = sp.toString()

    return qs ? `/admin/payments?${qs}` : '/admin/payments'
  }

  const getSortUrl = (columnKey: string) => {
    const isCurrent = sort === columnKey
    const nextDir = isCurrent && dir === 'asc' ? 'desc' : 'asc'

    return buildUrl({ sort: columnKey, dir: nextDir, page: 1 })
  }

  const getSortIcon = (columnKey: string) => {
    if (sort !== columnKey) return <span className='ml-1 opacity-30 select-none text-[11px]'>↕</span>

    return dir === 'asc' ? (
      <span className='ml-1 text-[#0c2847] font-bold select-none text-[11px]'>↑</span>
    ) : (
      <span className='ml-1 text-[#0c2847] font-bold select-none text-[11px]'>↓</span>
    )
  }

  const statusTabs = [
    { key: 'all', label: 'All' },
    { key: 'pending', label: 'Pending' },
    { key: 'success', label: 'Success' },
    { key: 'failed', label: 'Failed' },
    { key: 'refunded', label: 'Refunded' }
  ]

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between'>
        <div>
          <h1 className='text-2xl font-bold tracking-tight text-[#0c2847]'>Payments</h1>
          <p className='text-sm text-muted-foreground'>
            Registration fee payments collected via Razorpay. Reconcile status/date/category against Razorpay
            dashboard records.
          </p>
        </div>
        <div className='flex flex-wrap items-start gap-2'>
          <Button variant='outline' render={<a href={`/api/admin/payments/export?${exportQs.toString()}`} />}>
            <DownloadIcon className='size-4' />
            Export to CSV
          </Button>
          {canReconcile && (
            <Button type='button' variant='outline' render={<Link href='/admin/payments/multiple-attempts' />}>
              <AlertTriangleIcon className='size-4 text-amber-600' />
              Multiple Payment Attempts
            </Button>
          )}
          {canReconcile && <BulkReconcileButton />}
        </div>
      </div>

      <div className='grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6'>
        <KpiCard
          label='Total Collected'
          value={`₹${(totalCollectedPaise / 100).toLocaleString('en-IN')}`}
          icon={CreditCardIcon}
          accentColor='text-emerald-700'
          hint={`${successRow?.count ?? 0} successful payment(s)`}
          href={buildUrl({ status: 'success', purpose: 'all', category: 'all', method: '', page: 1 })}
          active={status === 'success' && (!purpose || purpose === 'all') && (!category || category === 'all') && !method}
          compact
        />
        <KpiCard
          label='Registration Fees'
          value={`₹${(registrationPaise / 100).toLocaleString('en-IN')}`}
          icon={IndianRupeeIcon}
          accentColor='text-blue-700'
          hint={`${registrationCount} payment(s)`}
          href={buildUrl({ status: 'success', purpose: 'registration', category: 'all', method: '', page: 1 })}
          active={status === 'success' && purpose === 'registration'}
          compact
        />
        <KpiCard
          label='Allotment Fees'
          value={`₹${(allotmentPaise / 100).toLocaleString('en-IN')}`}
          icon={IndianRupeeIcon}
          accentColor='text-amber-700'
          hint={`${allotmentCount} payment(s)`}
          href={buildUrl({ status: 'success', purpose: 'pay_now', category: 'all', method: '', page: 1 })}
          active={status === 'success' && purpose === 'pay_now'}
          compact
        />
        <KpiCard
          label='Auction Fees'
          value={`₹${(auctionPaise / 100).toLocaleString('en-IN')}`}
          icon={GavelIcon}
          accentColor='text-rose-700'
          hint={`${auctionCount} payment(s)`}
          href={buildUrl({ status: 'success', purpose: 'auction_fee,auction_final', category: 'all', method: '', page: 1 })}
          active={status === 'success' && purpose === 'auction_fee,auction_final'}
          compact
        />
        <KpiCard
          label='Pending'
          value={pendingRow?.count ?? 0}
          icon={ClockIcon}
          accentColor='text-amber-700'
          hint='Order created, awaiting checkout'
          href={buildUrl({ status: 'pending', purpose: 'all', category: 'all', method: '', page: 1 })}
          active={status === 'pending'}
          compact
        />
        <KpiCard
          label='Failed'
          value={failedRow?.count ?? 0}
          icon={XCircleIcon}
          accentColor='text-red-700'
          hint='Signature mismatch or gateway failure'
          href={buildUrl({ status: 'failed', purpose: 'all', category: 'all', method: '', page: 1 })}
          active={status === 'failed'}
          compact
        />
      </div>

      {categoryAllotmentRows.length > 0 && (
        <div>
          <p className='mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground'>
            Allotment Fee Collected by Category
          </p>
          <div className='flex flex-wrap gap-2'>
            {categoryAllotmentRows.map(row => {
              const isActive = category === row.category_slug && !method

              return (
                <Link
                  key={row.category_slug}
                  href={buildUrl({ category: row.category_slug, method: '', page: 1 })}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                    isActive
                      ? 'border-[#0c2847] bg-[#0c2847] text-white'
                      : 'border-border bg-white text-slate-700 hover:border-[#0c2847]/40 hover:bg-muted'
                  }`}
                >
                  <span className='block'>{row.category_name}</span>
                  <span className={`block text-sm font-black ${isActive ? 'text-white' : 'text-emerald-700'}`}>
                    ₹{(row.total_amount / 100).toLocaleString('en-IN')}
                  </span>
                </Link>
              )
            })}
          </div>
        </div>
      )}

      {offlineCategoryRows.length > 0 && (
        <div>
          <p className='mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground'>
            Payment in Bank (Offline/Cash, by Category)
          </p>
          <div className='flex flex-wrap gap-2'>
            {offlineCategoryRows.map(row => {
              const isActive = category === row.category_slug && method === 'offline'

              return (
                <Link
                  key={row.category_slug}
                  href={buildUrl({ category: row.category_slug, method: 'offline', page: 1 })}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                    isActive
                      ? 'border-slate-700 bg-slate-700 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-500 hover:bg-slate-100'
                  }`}
                >
                  <span className='block'>{row.category_name}</span>
                  <span className={`block text-sm font-black ${isActive ? 'text-white' : 'text-slate-800'}`}>
                    ₹{(row.total_amount / 100).toLocaleString('en-IN')}
                  </span>
                </Link>
              )
            })}
          </div>
        </div>
      )}

      <div className='flex flex-wrap gap-2'>
        {statusTabs.map(tab => (
          <Link
            key={tab.key}
            href={buildUrl({ status: tab.key, page: 1 })}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
              (status ?? 'all') === tab.key
                ? 'bg-[#0c2847] text-white'
                : 'border border-border bg-white text-muted-foreground hover:bg-muted'
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      <Card className='shadow-xs'>
        <CardContent className='pt-6'>
          <form method='GET' className='flex flex-col gap-3 sm:flex-row'>
            <input type='hidden' name='sort' value={sort} />
            <input type='hidden' name='dir' value={dir} />

            <div className='relative flex-1'>
              <SearchIcon className='absolute left-3 top-3 size-4 text-muted-foreground' />
              <AutoSubmitSearchInput
                name='q'
                defaultValue={q}
                placeholder='Search by application number, applicant or Razorpay order ID...'
                className='pl-9'
              />
            </div>

            <AutoSubmitSelect
              name='status'
              defaultValue={status ?? 'all'}
              className='h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background sm:w-44'
            >
              {statusTabs.map(tab => (
                <option key={tab.key} value={tab.key}>
                  {tab.key === 'all' ? 'All Statuses' : tab.label}
                </option>
              ))}
            </AutoSubmitSelect>

            <AutoSubmitSelect
              name='category'
              defaultValue={category ?? 'all'}
              className='h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background sm:w-56'
            >
              <option value='all'>All Categories</option>
              {categories.map(c => (
                <option key={c.id} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </AutoSubmitSelect>

            <AutoSubmitSelect
              name='purpose'
              defaultValue={purpose ?? 'all'}
              className='h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background sm:w-52'
            >
              <option value='all'>All Payment Types</option>
              {Object.entries(PURPOSE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </AutoSubmitSelect>

            {(q || (category && category !== 'all') || (purpose && purpose !== 'all') || method) && (
              <Link
                href={buildUrl({ q: '', category: 'all', purpose: 'all', method: '', page: 1 })}
                className='inline-flex items-center justify-center rounded-md border border-input px-3 py-2 text-sm font-medium hover:bg-muted transition'
              >
                Clear
              </Link>
            )}
          </form>
        </CardContent>
      </Card>

      <Card className='shadow-xs'>
        <CardHeader className='border-b bg-muted/40 py-4'>
          <div className='flex items-center justify-between'>
            <div>
              <CardTitle className='text-base font-bold text-[#0c2847]'>Payment Records</CardTitle>
              <CardDescription className='text-xs'>{totalFiltered} record(s)</CardDescription>
            </div>
            <div className='flex gap-3 text-xs font-semibold text-muted-foreground'>
              <Link href={getSortUrl('date')} className='hover:text-[#0c2847] transition'>
                Date {getSortIcon('date')}
              </Link>
              <Link href={getSortUrl('amount')} className='hover:text-[#0c2847] transition'>
                Amount {getSortIcon('amount')}
              </Link>
              <Link href={getSortUrl('status')} className='hover:text-[#0c2847] transition'>
                Status {getSortIcon('status')}
              </Link>
              <Link href={getSortUrl('updated')} className='hover:text-[#0c2847] transition'>
                Last Updated {getSortIcon('updated')}
              </Link>
            </div>
          </div>
        </CardHeader>
        <CardContent className='p-0'>
          {payments.length === 0 ? (
            <div className='py-12 text-center'>
              <CreditCardIcon className='mx-auto size-10 text-muted-foreground/50 mb-2' />
              <p className='text-sm font-semibold text-muted-foreground'>No payment records found.</p>
            </div>
          ) : (
            <div className='divide-y'>
              {payments.map(payment => {
                const cfg = getPaymentStatusConfig(payment.status)

                return (
                  <div key={payment.id} className='flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between'>
                    <div>
                      <div className='flex items-center gap-2'>
                        <Link
                          href={`/admin/applications/${encodeId(payment.application_id)}`}
                          className='font-mono text-sm font-bold text-[#0c2847] hover:underline'
                        >
                          {payment.application_number}
                        </Link>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${cfg.color}`}>
                          {cfg.label}
                        </span>
                        <span className='rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600'>
                          {PURPOSE_LABELS[payment.purpose] ?? payment.purpose.replace(/_/g, ' ')}
                        </span>
                        {canReconcile && payment.status !== 'success' && (
                          <span
                            className='rounded-full px-2 py-0.5 text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200'
                            title={
                              payment.razorpay_attempt_checked_at
                                ? `Checked against Razorpay on ${new Date(payment.razorpay_attempt_checked_at).toLocaleString('en-IN')}`
                                : 'Not yet checked against Razorpay'
                            }
                          >
                            Razorpay: {payment.razorpay_attempt_status ?? 'no attempt'}
                          </span>
                        )}
                      </div>
                      <p className='text-sm text-slate-700'>
                        {payment.representative_name} · {payment.category_name}
                      </p>
                      <p className='font-mono text-xs text-muted-foreground'>
                        Order: {canReconcile ? payment.razorpay_order_id ?? '—' : maskIdentifier(payment.razorpay_order_id)}
                      </p>
                    </div>

                    <div className='flex items-center gap-4'>
                      <div className='text-right'>
                        <p className='text-base font-black text-[#0c2847]'>
                          ₹{(payment.amount_paise / 100).toLocaleString('en-IN')}
                        </p>
                        <p className='text-xs text-muted-foreground'>
                          {new Date(payment.created_at).toLocaleString('en-IN')}
                        </p>
                        {new Date(payment.updated_at).getTime() !== new Date(payment.created_at).getTime() && (
                          <p className='text-[11px] text-muted-foreground'>
                            Updated: {new Date(payment.updated_at).toLocaleString('en-IN')}
                          </p>
                        )}
                      </div>
                      <Link
                        href={`/admin/payments/${encodeId(payment.id)}`}
                        className='inline-flex items-center gap-1.5 rounded-md border border-input px-3 py-1.5 text-xs font-semibold hover:bg-muted transition'
                      >
                        <EyeIcon className='size-3.5' /> View
                      </Link>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
        <TablePagination
          page={page}
          totalPages={totalPages}
          totalItems={totalFiltered}
          pageSize={pageSize}
          buildUrl={targetPage => buildUrl({ page: targetPage })}
          buildPageSizeUrl={targetSize => buildUrl({ pageSize: targetSize, page: 1 })}
        />
      </Card>
    </div>
  )
}

export default PaymentsAdminPage
