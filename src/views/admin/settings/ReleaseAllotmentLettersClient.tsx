'use client'

import { useEffect, useState } from 'react'

import { AlertCircleIcon, CheckCircle2Icon, Loader2Icon, SendIcon } from 'lucide-react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const ALL = '__all__'

const ReleaseAllotmentLettersClient = ({ categories }: { categories: Array<{ id: number; name: string }> }) => {
  const [categoryId, setCategoryId] = useState(ALL)
  const [count, setCount] = useState<number | null>(null)
  const [isCounting, setIsCounting] = useState(true)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [isReleasing, setIsReleasing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const loadCount = async () => {
      setIsCounting(true)
      setError(null)

      const qs = categoryId !== ALL ? `?categoryId=${encodeURIComponent(categoryId)}` : ''

      try {
        const response = await fetch(`/api/admin/applications/release-allotment-letters${qs}`)
        const data = await response.json()

        if (cancelled) return

        if (typeof data.count === 'number') setCount(data.count)
        else setError(data.error ?? 'Failed to load the count.')
      } catch {
        if (!cancelled) setError('Could not reach the server.')
      } finally {
        if (!cancelled) setIsCounting(false)
      }
    }

    loadCount()

    return () => {
      cancelled = true
    }
  }, [categoryId])

  const selectedCategoryName = categoryId === ALL ? 'All Categories' : (categories.find(c => String(c.id) === categoryId)?.name ?? '')

  const handleRelease = async () => {
    setIsReleasing(true)
    setError(null)
    setSuccessMessage(null)

    try {
      const response = await fetch('/api/admin/applications/release-allotment-letters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categoryId: categoryId === ALL ? null : Number(categoryId) })
      })

      const data = await response.json()

      if (!response.ok) {
        setError(data.error ?? 'Failed to release allotment letters.')

        return
      }

      setSuccessMessage(data.message)
      setCount(0)
      setConfirmOpen(false)
    } catch {
      setError('Could not reach the server. Please try again.')
    } finally {
      setIsReleasing(false)
    }
  }

  return (
    <div className='flex flex-col gap-6'>
      {successMessage && (
        <Alert className='border-green-200 bg-green-50 text-green-800'>
          <CheckCircle2Icon className='size-4' />
          <AlertDescription>{successMessage}</AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert variant='destructive'>
          <AlertCircleIcon className='size-4' />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className='text-base'>Release</CardTitle>
          <CardDescription>
            Choose a category, or leave it on &ldquo;All Categories&rdquo; to release every eligible application at
            once.
          </CardDescription>
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          <div className='flex flex-col gap-1.5'>
            <label className='text-xs font-semibold text-slate-700'>Category</label>
            <Select value={categoryId} onValueChange={value => setCategoryId(value ?? ALL)}>
              <SelectTrigger className='w-full sm:w-80'>
                <SelectValue>{selectedCategoryName}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All Categories</SelectItem>
                {categories.map(cat => (
                  <SelectItem key={cat.id} value={String(cat.id)}>
                    {cat.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className='rounded-lg border border-border/60 bg-muted/30 p-4'>
            {isCounting ? (
              <p className='flex items-center gap-2 text-sm text-muted-foreground'>
                <Loader2Icon className='size-4 animate-spin' /> Counting eligible applications…
              </p>
            ) : (
              <p className='text-sm text-slate-700'>
                <span className='text-lg font-bold text-[#0c2847]'>{count ?? 0}</span>{' '}
                {count === 1 ? 'application is' : 'applications are'} allotted but don&apos;t have their letter
                released yet, for <span className='font-semibold'>{selectedCategoryName}</span>.
              </p>
            )}
          </div>

          <Button
            type='button'
            className='w-fit'
            disabled={isCounting || isReleasing || !count}
            onClick={() => setConfirmOpen(true)}
          >
            <SendIcon className='size-4' />
            Release {count ?? 0} Allotment Letter{count === 1 ? '' : 's'}
          </Button>
        </CardContent>
      </Card>

      <Dialog open={confirmOpen} onOpenChange={open => !isReleasing && setConfirmOpen(open)}>
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>Release Allotment Letters</DialogTitle>
            <DialogDescription>
              This will release the allotment letter for <strong>{count}</strong>{' '}
              {count === 1 ? 'application' : 'applications'} in <strong>{selectedCategoryName}</strong> and send each
              applicant a WhatsApp/email notification with their download link. This cannot be undone for those
              applications.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type='button' variant='outline' onClick={() => setConfirmOpen(false)} disabled={isReleasing}>
              Cancel
            </Button>
            <Button type='button' onClick={handleRelease} disabled={isReleasing}>
              {isReleasing && <Loader2Icon className='size-4 animate-spin' />}
              Confirm Release
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default ReleaseAllotmentLettersClient
