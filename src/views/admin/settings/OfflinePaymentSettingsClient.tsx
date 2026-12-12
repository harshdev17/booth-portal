'use client'

import { useState } from 'react'

import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'

import { Card, CardContent } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'

const OfflinePaymentSettingsClient = ({ countInReports: initialCountInReports }: { countInReports: boolean }) => {
  const [countInReports, setCountInReports] = useState(initialCountInReports)
  const [saving, setSaving] = useState(false)

  const handleToggle = async (checked: boolean) => {
    setSaving(true)

    try {
      const response = await fetch('/api/admin/settings/offline-payments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ countInReports: checked })
      })

      const body = await response.json().catch(() => ({}))

      if (!response.ok) {
        toast.error(body.error ?? 'Could not update this setting.')

        return
      }

      setCountInReports(checked)
      toast.success('Setting updated.')
    } catch {
      toast.error('Could not reach the server. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className='shadow-xs'>
      <CardContent className='p-0'>
        <div className='flex items-start justify-between gap-4 px-4 py-3'>
          <div>
            <p className='text-sm font-semibold text-slate-800'>Count Offline/Cash Payments in Reports</p>
            <p className='mt-1 max-w-xl text-xs text-muted-foreground'>
              When OFF, offline/cash payments recorded via &quot;Mark as Paid&quot; do not appear in the Payments
              list, dashboard revenue totals, or any report/export — only a note is visible on the application&apos;s
              own detail page to admins. When ON, they are treated as fully recorded payments everywhere, same as an
              online Razorpay payment.
            </p>
          </div>
          <div className='flex shrink-0 items-center gap-2'>
            {saving && <Loader2Icon className='size-4 animate-spin text-muted-foreground' />}
            <Switch checked={countInReports} onCheckedChange={handleToggle} disabled={saving} />
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export default OfflinePaymentSettingsClient
