'use client'

import { useEffect, useState } from 'react'

import { AlertCircleIcon, CheckCircle2Icon, Loader2Icon, SendIcon } from 'lucide-react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

const ALL = '__all__'

type ReleasableApplication = {
  id: number
  applicationNumber: string
  representativeName: string
  stallNumber: string
  categoryName: string
  paymentAmountPaise: number | null
  paymentStatus: string | null
}

type ReleasedApplication = ReleasableApplication & { releasedAt: string }

// Every application on this page is already 'allotted' (see
// listReleasableApplications), so payment here only ever reads as actually
// paid or never required — never pending/failed, which would have kept the
// stall at 'reserved' and out of this list entirely.
function formatPayment(app: ReleasableApplication): string {
  if (!app.paymentAmountPaise) return 'Not Required'

  const rupees = (app.paymentAmountPaise / 100).toLocaleString('en-IN')

  return `₹${rupees} Paid`
}

const ReleaseAllotmentLettersClient = ({ categories }: { categories: Array<{ id: number; name: string }> }) => {
  const [activeTab, setActiveTab] = useState<'release' | 'released'>('release')
  const [categoryId, setCategoryId] = useState(ALL)

  const [applications, setApplications] = useState<ReleasableApplication[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [isLoading, setIsLoading] = useState(true)
  const [pendingAction, setPendingAction] = useState<{ ids?: number[]; label: string } | null>(null)
  const [isReleasing, setIsReleasing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  const [releasedApplications, setReleasedApplications] = useState<ReleasedApplication[]>([])
  const [releasedSelectedIds, setReleasedSelectedIds] = useState<Set<number>>(new Set())
  const [isReleasedLoading, setIsReleasedLoading] = useState(true)
  const [pendingResend, setPendingResend] = useState<{ ids?: number[]; label: string } | null>(null)
  const [isResending, setIsResending] = useState(false)
  const [resendError, setResendError] = useState<string | null>(null)
  const [resendSuccessMessage, setResendSuccessMessage] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const loadApplications = async () => {
      setIsLoading(true)
      setError(null)

      const qs = categoryId !== ALL ? `?categoryId=${encodeURIComponent(categoryId)}` : ''

      try {
        const response = await fetch(`/api/admin/applications/release-allotment-letters${qs}`)
        const data = await response.json()

        if (cancelled) return

        if (Array.isArray(data.applications)) {
          setApplications(data.applications)
          setSelectedIds(new Set())
        } else {
          setError(data.error ?? 'Failed to load applications.')
        }
      } catch {
        if (!cancelled) setError('Could not reach the server.')
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    loadApplications()

    return () => {
      cancelled = true
    }
  }, [categoryId])

  useEffect(() => {
    let cancelled = false

    const loadReleased = async () => {
      setIsReleasedLoading(true)
      setResendError(null)

      const qs = categoryId !== ALL ? `?categoryId=${encodeURIComponent(categoryId)}` : ''

      try {
        const response = await fetch(`/api/admin/applications/release-allotment-letters/resend${qs}`)
        const data = await response.json()

        if (cancelled) return

        if (Array.isArray(data.applications)) {
          setReleasedApplications(data.applications)
          setReleasedSelectedIds(new Set())
        } else {
          setResendError(data.error ?? 'Failed to load released applications.')
        }
      } catch {
        if (!cancelled) setResendError('Could not reach the server.')
      } finally {
        if (!cancelled) setIsReleasedLoading(false)
      }
    }

    loadReleased()

    return () => {
      cancelled = true
    }
  }, [categoryId])

  const selectedCategoryName = categoryId === ALL ? 'All Categories' : (categories.find(c => String(c.id) === categoryId)?.name ?? '')

  const toggleOne = (id: number, checked: boolean) => {
    setSelectedIds(prev => {
      const next = new Set(prev)

      if (checked) next.add(id)
      else next.delete(id)

      return next
    })
  }

  const toggleAll = (checked: boolean) => {
    setSelectedIds(checked ? new Set(applications.map(a => a.id)) : new Set())
  }

  const toggleOneReleased = (id: number, checked: boolean) => {
    setReleasedSelectedIds(prev => {
      const next = new Set(prev)

      if (checked) next.add(id)
      else next.delete(id)

      return next
    })
  }

  const toggleAllReleased = (checked: boolean) => {
    setReleasedSelectedIds(checked ? new Set(releasedApplications.map(a => a.id)) : new Set())
  }

  const runRelease = async (ids: number[] | undefined) => {
    setIsReleasing(true)
    setError(null)
    setSuccessMessage(null)

    try {
      const response = await fetch('/api/admin/applications/release-allotment-letters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          categoryId: categoryId === ALL ? null : Number(categoryId),
          ...(ids ? { applicationIds: ids } : {})
        })
      })

      const data = await response.json()

      if (!response.ok) {
        setError(data.error ?? 'Failed to release allotment letters.')

        return
      }

      setSuccessMessage(data.message)

      const releasedIds = ids ?? applications.map(a => a.id)

      setApplications(prev => prev.filter(a => !releasedIds.includes(a.id)))
      setSelectedIds(new Set())
      setPendingAction(null)
    } catch {
      setError('Could not reach the server. Please try again.')
    } finally {
      setIsReleasing(false)
    }
  }

  const runResend = async (ids: number[] | undefined) => {
    setIsResending(true)
    setResendError(null)
    setResendSuccessMessage(null)

    try {
      const response = await fetch('/api/admin/applications/release-allotment-letters/resend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          categoryId: categoryId === ALL ? null : Number(categoryId),
          ...(ids ? { applicationIds: ids } : {})
        })
      })

      const data = await response.json()

      if (!response.ok) {
        setResendError(data.error ?? 'Failed to resend allotment letters.')

        return
      }

      setResendSuccessMessage(data.message)
      setReleasedSelectedIds(new Set())
      setPendingResend(null)
    } catch {
      setResendError('Could not reach the server. Please try again.')
    } finally {
      setIsResending(false)
    }
  }

  const selectedCount = selectedIds.size
  const releasedSelectedCount = releasedSelectedIds.size

  return (
    <div className='flex flex-col gap-6'>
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

      <Tabs value={activeTab} onValueChange={value => setActiveTab(value as 'release' | 'released')}>
        <TabsList>
          <TabsTrigger value='release'>Release</TabsTrigger>
          <TabsTrigger value='released'>Already Released</TabsTrigger>
        </TabsList>

        <TabsContent value='release' className='flex flex-col gap-6'>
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
                Choose a category, or leave it on &ldquo;All Categories&rdquo; — then release every application listed
                below, or select just the ones you want.
              </CardDescription>
            </CardHeader>
            <CardContent className='flex flex-col gap-4'>
              <div className='flex flex-wrap items-center gap-2'>
                <Button
                  type='button'
                  disabled={isLoading || isReleasing || applications.length === 0}
                  onClick={() =>
                    setPendingAction({
                      ids: undefined,
                      label: `all ${applications.length} application${applications.length === 1 ? '' : 's'}`
                    })
                  }
                >
                  <SendIcon className='size-4' />
                  Release All ({applications.length})
                </Button>
                <Button
                  type='button'
                  variant='outline'
                  disabled={isLoading || isReleasing || selectedCount === 0}
                  onClick={() =>
                    setPendingAction({
                      ids: Array.from(selectedIds),
                      label: `${selectedCount} selected application${selectedCount === 1 ? '' : 's'}`
                    })
                  }
                >
                  <SendIcon className='size-4' />
                  Release Selected ({selectedCount})
                </Button>
              </div>

              {isLoading ? (
                <p className='flex items-center gap-2 text-sm text-muted-foreground'>
                  <Loader2Icon className='size-4 animate-spin' /> Loading applications…
                </p>
              ) : applications.length === 0 ? (
                <p className='rounded-lg border border-border/60 bg-muted/30 p-4 text-sm text-muted-foreground'>
                  No applications are waiting on their allotment letter in <span className='font-semibold'>{selectedCategoryName}</span>.
                </p>
              ) : (
                <div className='overflow-x-auto rounded-lg border'>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableCell className='w-10'>
                          <Checkbox
                            checked={selectedCount > 0 && selectedCount === applications.length}
                            onCheckedChange={checked => toggleAll(Boolean(checked))}
                          />
                        </TableCell>
                        <TableHead>Application No.</TableHead>
                        <TableHead>Applicant</TableHead>
                        <TableHead>Stall</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead>Payment</TableHead>
                        <TableHead className='text-right'>Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {applications.map(app => (
                        <TableRow key={app.id}>
                          <TableCell>
                            <Checkbox
                              checked={selectedIds.has(app.id)}
                              onCheckedChange={checked => toggleOne(app.id, Boolean(checked))}
                            />
                          </TableCell>
                          <TableCell className='font-mono text-xs font-semibold'>{app.applicationNumber}</TableCell>
                          <TableCell>{app.representativeName}</TableCell>
                          <TableCell className='font-mono'>{app.stallNumber}</TableCell>
                          <TableCell className='text-sm text-muted-foreground'>{app.categoryName}</TableCell>
                          <TableCell className='text-sm'>{formatPayment(app)}</TableCell>
                          <TableCell className='text-right'>
                            <Button
                              type='button'
                              size='sm'
                              variant='outline'
                              disabled={isReleasing}
                              onClick={() => setPendingAction({ ids: [app.id], label: `${app.applicationNumber}` })}
                            >
                              Release
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value='released' className='flex flex-col gap-6'>
          {resendSuccessMessage && (
            <Alert className='border-green-200 bg-green-50 text-green-800'>
              <CheckCircle2Icon className='size-4' />
              <AlertDescription>{resendSuccessMessage}</AlertDescription>
            </Alert>
          )}

          {resendError && (
            <Alert variant='destructive'>
              <AlertCircleIcon className='size-4' />
              <AlertDescription>{resendError}</AlertDescription>
            </Alert>
          )}

          <Card>
            <CardHeader>
              <CardTitle className='text-base'>Already Released</CardTitle>
              <CardDescription>
                Applications whose allotment letter has already gone out — resend the same WhatsApp/email
                notification (same download link) without releasing again.
              </CardDescription>
            </CardHeader>
            <CardContent className='flex flex-col gap-4'>
              <div className='flex flex-wrap items-center gap-2'>
                <Button
                  type='button'
                  disabled={isReleasedLoading || isResending || releasedApplications.length === 0}
                  onClick={() =>
                    setPendingResend({
                      ids: undefined,
                      label: `all ${releasedApplications.length} application${releasedApplications.length === 1 ? '' : 's'}`
                    })
                  }
                >
                  <SendIcon className='size-4' />
                  Resend All ({releasedApplications.length})
                </Button>
                <Button
                  type='button'
                  variant='outline'
                  disabled={isReleasedLoading || isResending || releasedSelectedCount === 0}
                  onClick={() =>
                    setPendingResend({
                      ids: Array.from(releasedSelectedIds),
                      label: `${releasedSelectedCount} selected application${releasedSelectedCount === 1 ? '' : 's'}`
                    })
                  }
                >
                  <SendIcon className='size-4' />
                  Resend Selected ({releasedSelectedCount})
                </Button>
              </div>

              {isReleasedLoading ? (
                <p className='flex items-center gap-2 text-sm text-muted-foreground'>
                  <Loader2Icon className='size-4 animate-spin' /> Loading applications…
                </p>
              ) : releasedApplications.length === 0 ? (
                <p className='rounded-lg border border-border/60 bg-muted/30 p-4 text-sm text-muted-foreground'>
                  No allotment letters have been released yet in <span className='font-semibold'>{selectedCategoryName}</span>.
                </p>
              ) : (
                <div className='overflow-x-auto rounded-lg border'>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableCell className='w-10'>
                          <Checkbox
                            checked={releasedSelectedCount > 0 && releasedSelectedCount === releasedApplications.length}
                            onCheckedChange={checked => toggleAllReleased(Boolean(checked))}
                          />
                        </TableCell>
                        <TableHead>Application No.</TableHead>
                        <TableHead>Applicant</TableHead>
                        <TableHead>Stall</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead>Payment</TableHead>
                        <TableHead>Released At</TableHead>
                        <TableHead className='text-right'>Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {releasedApplications.map(app => (
                        <TableRow key={app.id}>
                          <TableCell>
                            <Checkbox
                              checked={releasedSelectedIds.has(app.id)}
                              onCheckedChange={checked => toggleOneReleased(app.id, Boolean(checked))}
                            />
                          </TableCell>
                          <TableCell className='font-mono text-xs font-semibold'>{app.applicationNumber}</TableCell>
                          <TableCell>{app.representativeName}</TableCell>
                          <TableCell className='font-mono'>{app.stallNumber}</TableCell>
                          <TableCell className='text-sm text-muted-foreground'>{app.categoryName}</TableCell>
                          <TableCell className='text-sm'>{formatPayment(app)}</TableCell>
                          <TableCell className='text-xs text-muted-foreground'>
                            {new Date(app.releasedAt).toLocaleString('en-IN')}
                          </TableCell>
                          <TableCell className='text-right'>
                            <Button
                              type='button'
                              size='sm'
                              variant='outline'
                              disabled={isResending}
                              onClick={() => setPendingResend({ ids: [app.id], label: `${app.applicationNumber}` })}
                            >
                              Resend
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={pendingAction !== null} onOpenChange={open => !isReleasing && !open && setPendingAction(null)}>
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>Release Allotment Letter{pendingAction?.ids?.length === 1 ? '' : 's'}</DialogTitle>
            <DialogDescription>
              This will release the allotment letter for <strong>{pendingAction?.label}</strong> and send each
              applicant a WhatsApp/email notification with their download link. This cannot be undone for those
              applications.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type='button' variant='outline' onClick={() => setPendingAction(null)} disabled={isReleasing}>
              Cancel
            </Button>
            <Button type='button' onClick={() => runRelease(pendingAction?.ids)} disabled={isReleasing}>
              {isReleasing && <Loader2Icon className='size-4 animate-spin' />}
              Confirm Release
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pendingResend !== null} onOpenChange={open => !isResending && !open && setPendingResend(null)}>
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>Resend Allotment Letter{pendingResend?.ids?.length === 1 ? '' : 's'}</DialogTitle>
            <DialogDescription>
              This will resend the same WhatsApp/email notification (same download link) to{' '}
              <strong>{pendingResend?.label}</strong>. The allotment letter is not released again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type='button' variant='outline' onClick={() => setPendingResend(null)} disabled={isResending}>
              Cancel
            </Button>
            <Button type='button' onClick={() => runResend(pendingResend?.ids)} disabled={isResending}>
              {isResending && <Loader2Icon className='size-4 animate-spin' />}
              Confirm Resend
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default ReleaseAllotmentLettersClient
