'use client'

import { useRef, useTransition } from 'react'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'

import { Loader2Icon, SearchIcon } from 'lucide-react'

import { Input } from '@/components/ui/input'

const SEARCH_DEBOUNCE_MS = 400

const STATUS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All Statuses' },
  { value: 'approved', label: 'Approved' },
  { value: 'payment_required', label: 'Pending Payment' },
  { value: 'allotted', label: 'Allotted' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'cancelled', label: 'Cancelled' }
]

/**
 * No category select here — this page is fixed to Mela Ground alone (see
 * page.tsx's comment). Same navigate-on-change pattern as the main
 * Applications list's filter bar otherwise.
 */
const MelaGroundApplicationsFilterBar = () => {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const currentQ = searchParams.get('q') ?? ''

  const navigate = (updates: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams.toString())

    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === '') params.delete(key)
      else params.set(key, value)
    }

    params.delete('page')
    startTransition(() => router.push(`${pathname}?${params.toString()}`))
  }

  const onSearchChange = (value: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => navigate({ q: value }), SEARCH_DEBOUNCE_MS)
  }

  const onSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return

    if (debounceRef.current) clearTimeout(debounceRef.current)
    navigate({ q: e.currentTarget.value })
  }

  const hasFilters = !!(searchParams.get('q') || searchParams.get('status'))

  return (
    <div className='flex flex-col gap-3 sm:flex-row'>
      <div className='relative flex-1'>
        <SearchIcon className='absolute left-3 top-3 size-4 text-muted-foreground' />
        <Input
          key={currentQ}
          defaultValue={currentQ}
          onChange={e => onSearchChange(e.target.value)}
          onKeyDown={onSearchKeyDown}
          placeholder='Search by Application Number, Name, Mobile or Email...'
          className='pl-9 pr-9'
        />
        {isPending && <Loader2Icon className='absolute right-3 top-3 size-4 animate-spin text-muted-foreground' />}
      </div>

      <select
        value={searchParams.get('status') ?? ''}
        onChange={e => navigate({ status: e.target.value || null })}
        className='h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background'
      >
        {STATUS_OPTIONS.map(opt => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      {hasFilters && (
        <button
          type='button'
          onClick={() => navigate({ q: null, status: null })}
          className='inline-flex items-center justify-center rounded-md border border-input px-3 py-2 text-sm font-medium hover:bg-muted transition'
        >
          Clear
        </button>
      )}
    </div>
  )
}

export default MelaGroundApplicationsFilterBar
