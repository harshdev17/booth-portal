'use client'

import { useState } from 'react'
import { CalendarIcon, CheckIcon, Loader2Icon, XIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export default function CategoryPaymentDeadlineBar({
  categoryId,
  initialDeadline
}: {
  categoryId: number
  initialDeadline: string | null
}) {
  const toInputVal = (val: string | null) => {
    if (!val) return ''
    const d = new Date(val)
    if (Number.isNaN(d.getTime())) return String(val).slice(0, 16).replace(' ', 'T')
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
  }

  const [deadline, setDeadline] = useState(() => toInputVal(initialDeadline))
  const [saving, setSaving] = useState(false)
  const [savedMsg, setSavedMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const saveDeadline = async (nextVal: string | null) => {
    setSaving(true)
    setSavedMsg(null)
    setError(null)
    try {
      const res = await fetch(`/api/admin/categories/${categoryId}/payment-deadline`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deadlineAt: nextVal })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error ?? 'Failed to update deadline.')
        return
      }
      if (nextVal === null) setDeadline('')
      setSavedMsg(nextVal ? 'Payment deadline saved!' : 'Payment deadline cleared.')
      setTimeout(() => setSavedMsg(null), 3000)
    } catch {
      setError('Failed to communicate with server.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className='mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3'>
      <div className='flex items-center gap-2 text-sm'>
        <CalendarIcon className='size-4 text-[#0c2847]' />
        <span className='font-semibold text-[#0c2847]'>Fee Payment Last Date:</span>
        <span className='text-xs text-muted-foreground'>
          {deadline ? 'Payments close after this date/time' : 'No deadline set (payments open)'}
        </span>
      </div>

      <div className='flex flex-wrap items-center gap-2'>
        <Input
          type='datetime-local'
          value={deadline}
          onChange={e => setDeadline(e.target.value)}
          className='h-9 w-56 text-xs'
        />
        <Button
          type='button'
          size='sm'
          disabled={saving}
          onClick={() => saveDeadline(deadline || null)}
          className='h-9 bg-[#0c2847] text-white hover:bg-[#0c2847]/90'
        >
          {saving ? <Loader2Icon className='mr-1.5 size-3.5 animate-spin' /> : <CheckIcon className='mr-1.5 size-3.5' />}
          Save
        </Button>
        {deadline && (
          <Button
            type='button'
            size='sm'
            variant='outline'
            disabled={saving}
            onClick={() => saveDeadline(null)}
            className='h-9 text-xs'
          >
            <XIcon className='mr-1 size-3.5' /> Clear
          </Button>
        )}
        {savedMsg && <span className='text-xs font-semibold text-emerald-700'>{savedMsg}</span>}
        {error && <span className='text-xs font-semibold text-destructive'>{error}</span>}
      </div>
    </div>
  )
}
