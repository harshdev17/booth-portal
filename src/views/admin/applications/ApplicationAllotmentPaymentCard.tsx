'use client'

import { useState } from 'react'

import {
  BanIcon,
  BellRingIcon,
  CheckIcon,
  CopyIcon,
  CreditCardIcon,
  ExternalLinkIcon,
  Loader2Icon,
  PrinterIcon,
  RefreshCwIcon,
  StoreIcon
} from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

type Props = {
  applicationId: string
  applicationNumber: string
  stallNumber: string | null
  status: string
  paymentAmountPaise: number | null
  paymentStatus: string | null
  allotmentPaidAt: string | null
  canManage: boolean
}

export default function ApplicationAllotmentPaymentCard({
  applicationId,
  applicationNumber,
  stallNumber,
  status,
  paymentAmountPaise,
  paymentStatus,
  allotmentPaidAt,
  canManage
}: Props) {
  const [copied, setCopied] = useState(false)
  const [regenerating, setRegenerating] = useState(false)
  const [sendingReminder, setSendingReminder] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [markPaidOpen, setMarkPaidOpen] = useState(false)
  const [markingPaid, setMarkingPaid] = useState(false)
  const [revertingPaid, setRevertingPaid] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState('Cash')
  const [paidAmountRupees, setPaidAmountRupees] = useState(
    paymentAmountPaise ? String(Math.round(paymentAmountPaise / 100)) : '0'
  )
  const [referenceNumber, setReferenceNumber] = useState('')
  const [paymentRemarks, setPaymentRemarks] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleMarkAsPaid = async () => {
    setError(null)
    setMessage(null)
    setMarkingPaid(true)

    try {
      const res = await fetch(`/api/admin/applications/${applicationId}/mark-paid`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentMethod,
          amountRupees: Number(paidAmountRupees || 0),
          referenceNumber: referenceNumber.trim(),
          remarks: paymentRemarks.trim()
        })
      })

      const data = await res.json()
      if (!res.ok) {
        setError(data.error ?? 'Failed to mark payment as paid.')
        return
      }

      setMarkPaidOpen(false)
      setMessage('Payment marked as Paid! Stall has been allotted. Refreshing...')
      setTimeout(() => window.location.reload(), 1200)
    } catch {
      setError('Failed to communicate with server.')
    } finally {
      setMarkingPaid(false)
    }
  }

  const handleRevertOfflinePayment = async () => {
    const confirmed = window.confirm(
      `Are you sure you want to revert the offline/cash payment for ${applicationNumber}?\n\nThis will move the application back to "Payment Required" and reserve the stall until payment is received.`
    )
    if (!confirmed) return

    setError(null)
    setMessage(null)
    setRevertingPaid(true)

    try {
      const res = await fetch(`/api/admin/applications/${applicationId}/revert-offline-payment`, {
        method: 'POST'
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error ?? 'Failed to revert offline payment.')
        return
      }

      setMessage('Offline payment reverted! Application is back to Payment Required. Refreshing...')
      setTimeout(() => window.location.reload(), 1200)
    } catch {
      setError('Failed to communicate with server.')
    } finally {
      setRevertingPaid(false)
    }
  }

  const cancelAllotment = async () => {
    const confirmed = window.confirm(
      `Are you sure you want to cancel the allotment for this application (Stall: ${stallNumber || '—'})?\n\nThe stall will be released immediately and become available for re-allocation.`
    )
    if (!confirmed) return

    setError(null)
    setMessage(null)
    setCancelling(true)

    try {
      const res = await fetch(`/api/admin/applications/${applicationId}/cancel-allotment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Admin cancelled from application detail' })
      })

      const data = await res.json()
      if (!res.ok) {
        setError(data.error ?? 'Failed to cancel allotment.')
        return
      }

      setMessage('Allotment cancelled successfully! Refreshing page...')
      setTimeout(() => window.location.reload(), 1200)
    } catch {
      setError('Failed to communicate with server.')
    } finally {
      setCancelling(false)
    }
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const paymentUrl = `${origin}/status?appNo=${encodeURIComponent(applicationNumber)}`

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(paymentUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      setError('Could not copy to clipboard.')
    }
  }

  const printLetter = async () => {
    setError(null)
    setPrinting(true)
    try {
      const response = await fetch(`/api/admin/applications/${applicationId}/allotment-letter/pdf?format=html`)
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        setError(body.error ?? 'Could not load allotment letter for printing.')
        return
      }

      const html = await response.text()
      const frame = document.createElement('iframe')
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
      frame.srcdoc = html
      frame.onload = () => {
        frame.contentWindow?.focus()
        frame.contentWindow?.print()
        setTimeout(() => frame.remove(), 60_000)
      }
      document.body.appendChild(frame)
    } catch {
      setError('Unable to contact server for printing.')
    } finally {
      setPrinting(false)
    }
  }

  const regenerateLink = async () => {
    setError(null)
    setMessage(null)
    setRegenerating(true)
    try {
      const res = await fetch(`/api/admin/applications/${applicationId}/regenerate-payment-link`, {
        method: 'POST'
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error ?? 'Failed to regenerate payment order.')
        return
      }
      setMessage(data.message ?? 'New Razorpay payment order generated successfully.')
    } catch {
      setError('Network error while regenerating payment link.')
    } finally {
      setRegenerating(false)
    }
  }

  const sendReminder = async () => {
    setError(null)
    setMessage(null)
    setSendingReminder(true)
    try {
      const res = await fetch(`/api/admin/applications/${applicationId}/send-payment-reminder`, {
        method: 'POST'
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error ?? 'Failed to send reminder.')
        return
      }
      setMessage(data.message ?? 'Payment reminder sent successfully via WhatsApp and Email.')
    } catch {
      setError('Network error while sending reminder.')
    } finally {
      setSendingReminder(false)
    }
  }

  const hasAllotment = Boolean(stallNumber) || status === 'allotted'
  const isPaid = paymentStatus === 'success' || paymentStatus === 'paid'
  const isFree = paymentAmountPaise === 0 || paymentStatus === 'exempt'
  const amountRupees = paymentAmountPaise ? (paymentAmountPaise / 100).toLocaleString('en-IN') : '0'

  return (
    <Card className='border-amber-200/80 bg-amber-50/20 shadow-xs'>
      <CardHeader className='pb-3'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <div className='flex items-center gap-2'>
            <StoreIcon className='size-5 text-[#8c5711]' />
            <CardTitle className='text-base font-bold text-[#0c2847]'>
              Allotment &amp; Payment Controls
            </CardTitle>
          </div>
          <div className='flex items-center gap-1.5'>
            {stallNumber && (
              <Badge className='border-blue-300 bg-blue-100 font-mono text-blue-900'>
                Booth/Stall: {stallNumber}
              </Badge>
            )}
            {isPaid ? (
              <Badge className='border-emerald-300 bg-emerald-100 text-emerald-900'>
                Fee Paid (₹{amountRupees})
              </Badge>
            ) : isFree ? (
              <Badge className='border-blue-300 bg-blue-100 text-blue-900'>
                Free / Exempt Allotment
              </Badge>
            ) : (
              <Badge className='border-amber-300 bg-amber-100 text-amber-900'>
                Payment Required (₹{amountRupees})
              </Badge>
            )}
          </div>
        </div>
        <CardDescription>
          Manage official allotment letter printing, copy applicant unique payment link, regenerate orders, and trigger WhatsApp/Email reminders.
        </CardDescription>
      </CardHeader>

      <CardContent className='space-y-4 pt-1'>
        {/* Allotment Letter Action */}
        {hasAllotment && (
          <div className='flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-white p-3'>
            <div>
              <p className='text-sm font-semibold text-slate-900'>Official Allotment Letter</p>
              <p className='text-xs text-muted-foreground'>
                Download or print the official allotment order with letterhead, ref number, and authority seal.
              </p>
            </div>
            <div className='flex items-center gap-2'>
              <Button
                type='button'
                variant='outline'
                size='sm'
                disabled={printing}
                onClick={printLetter}
                className='font-semibold text-[#0c2847]'
              >
                {printing ? <Loader2Icon className='animate-spin' /> : <PrinterIcon className='size-4' />}
                Print Allotment Letter
              </Button>
            </div>
          </div>
        )}

        {/* Unique Payment Link & Actions */}
        <div className='rounded-md border border-amber-200/60 bg-white p-3 space-y-3'>
          <div>
            <label className='text-xs font-bold text-slate-800 flex items-center gap-1.5'>
              <CreditCardIcon className='size-3.5 text-[#8c5711]' />
              Applicant Unique Payment &amp; Status Link
            </label>
            <p className='text-[11px] text-muted-foreground'>
              Direct link for this applicant to view status, make online Razorpay payment, and download allotment letter.
            </p>
          </div>

          <div className='flex items-center gap-2'>
            <Input
              readOnly
              value={paymentUrl}
              className='h-9 font-mono text-xs bg-slate-50 select-all'
            />
            <Button
              type='button'
              size='sm'
              variant='outline'
              onClick={copyLink}
              className='shrink-0 gap-1.5'
            >
              {copied ? <CheckIcon className='size-3.5 text-emerald-600' /> : <CopyIcon className='size-3.5' />}
              {copied ? 'Copied' : 'Copy Link'}
            </Button>
          </div>

          {canManage && (
            <div className='flex flex-wrap items-center gap-2 pt-1 border-t'>
              {!isPaid && !isFree && (
                <>
                  <Button
                    type='button'
                    size='sm'
                    variant='default'
                    onClick={() => setMarkPaidOpen(true)}
                    className='text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white'
                  >
                    <CheckIcon className='size-3.5' />
                    Mark as Paid (Cash / Offline)
                  </Button>
                  <Button
                    type='button'
                    size='sm'
                    variant='outline'
                    disabled={regenerating}
                    onClick={regenerateLink}
                    className='text-xs gap-1.5'
                  >
                    {regenerating ? <Loader2Icon className='animate-spin size-3.5' /> : <RefreshCwIcon className='size-3.5' />}
                    Regenerate Payment Order
                  </Button>
                </>
              )}

              {/* Re-enabled 2026-11-04 — corrected Hindi-format templates for
                  both registration-fee (pay_now_activation /
                  gita_mahotsav_draw_payment) and allotment payment
                  (direct_allotment_payment / gita_mahotsav_direct_allotment_pay_iavxd)
                  reminders were approved in AiSensy under the same campaign
                  names already configured in .env.local (confirmed directly
                  by the user), so send-payment-reminder/route.ts needed no
                  changes. Was hidden 2026-10-28 for wrong wording; see git
                  history for that note. */}
              {(
                <Button
                  type='button'
                  size='sm'
                  variant='outline'
                  disabled={sendingReminder}
                  onClick={sendReminder}
                  className='text-xs gap-1.5 border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                >
                  {sendingReminder ? <Loader2Icon className='animate-spin size-3.5' /> : <BellRingIcon className='size-3.5' />}
                  Send WhatsApp &amp; Email Reminder
                </Button>
              )}

              {isPaid && !isFree && (
                <Button
                  type='button'
                  size='sm'
                  variant='outline'
                  disabled={revertingPaid}
                  onClick={handleRevertOfflinePayment}
                  className='text-xs gap-1.5 border-amber-300 text-amber-800 hover:bg-amber-50'
                >
                  {revertingPaid ? <Loader2Icon className='animate-spin size-3.5' /> : <RefreshCwIcon className='size-3.5' />}
                  Revert Offline Payment
                </Button>
              )}

              {hasAllotment && (
                <Button
                  type='button'
                  size='sm'
                  variant='outline'
                  disabled={cancelling}
                  onClick={cancelAllotment}
                  className='text-xs gap-1.5 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700'
                >
                  {cancelling ? <Loader2Icon className='animate-spin size-3.5' /> : <BanIcon className='size-3.5' />}
                  Cancel Allotment
                </Button>
              )}
            </div>
          )}
        </div>

        {error && <p className='text-xs font-semibold text-destructive'>{error}</p>}
        {message && <p className='text-xs font-semibold text-emerald-700'>{message}</p>}
      </CardContent>

      <Dialog open={markPaidOpen} onOpenChange={setMarkPaidOpen}>
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>Mark Allotment Payment as Paid</DialogTitle>
            <DialogDescription>
              Confirm offline/cash payment received for application <strong>{applicationNumber}</strong>
              {stallNumber ? ` (Stall: ${stallNumber})` : ''}. Confirming will immediately allot the stall.
            </DialogDescription>
          </DialogHeader>

          <div className='space-y-4 py-2'>
            <div className='grid gap-1.5'>
              <Label htmlFor='offline-payment-method'>Payment Method</Label>
              <select
                id='offline-payment-method'
                value={paymentMethod}
                onChange={e => setPaymentMethod(e.target.value)}
                className='h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background'
              >
                <option value='Cash'>Cash</option>
                <option value='NEFT / RTGS'>NEFT / RTGS</option>
                <option value='UPI / Offline'>UPI / Offline</option>
                <option value='DD / Cheque'>DD / Cheque</option>
              </select>
            </div>

            <div className='grid gap-1.5'>
              <Label htmlFor='offline-amount'>Amount Received (₹)</Label>
              <Input
                id='offline-amount'
                type='number'
                min='0'
                value={paidAmountRupees}
                onChange={e => setPaidAmountRupees(e.target.value)}
              />
            </div>

            <div className='grid gap-1.5'>
              <Label htmlFor='offline-ref'>Reference / Receipt No. (optional)</Label>
              <Input
                id='offline-ref'
                value={referenceNumber}
                onChange={e => setReferenceNumber(e.target.value)}
                placeholder='e.g. Receipt #1042 / Cash Voucher / UTR'
              />
            </div>

            <div className='grid gap-1.5'>
              <Label htmlFor='offline-remarks'>Remarks (optional)</Label>
              <Textarea
                id='offline-remarks'
                rows={2}
                value={paymentRemarks}
                onChange={e => setPaymentRemarks(e.target.value)}
                placeholder='e.g. Received cash at counter'
              />
            </div>
          </div>

          <DialogFooter>
            <Button type='button' variant='outline' onClick={() => setMarkPaidOpen(false)} disabled={markingPaid}>
              Cancel
            </Button>
            <Button
              type='button'
              onClick={handleMarkAsPaid}
              disabled={markingPaid}
              className='bg-emerald-600 hover:bg-emerald-700 text-white'
            >
              {markingPaid && <Loader2Icon className='mr-2 size-4 animate-spin' />}
              Confirm &amp; Mark as Paid
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
