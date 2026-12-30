'use client'

import { useState } from 'react'

import { AlertTriangleIcon, CheckCircle2Icon, Loader2Icon, SaveIcon } from 'lucide-react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

/**
 * Admin-controlled public-site maintenance mode (migration 0023 +
 * maintenance_message added in 0107, src/lib/settings/site-mode.ts). Unlike
 * the read-only COMING_SOON_MODE env var shown elsewhere on this same page,
 * this switch takes effect immediately (next request), and never touches
 * /admin or /police — see src/app/(public)/layout.tsx for the enforcement.
 */
export default function SiteModeSettingsClient({
  enabled: initialEnabled,
  message: initialMessage
}: {
  enabled: boolean
  message: string | null
}) {
  const [enabled, setEnabled] = useState(initialEnabled)
  const [togglingEnabled, setTogglingEnabled] = useState(false)
  const [message, setMessage] = useState(initialMessage ?? '')
  const [savingMessage, setSavingMessage] = useState(false)
  const [messageSaved, setMessageSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggle = async (next: boolean) => {
    setError(null)
    setTogglingEnabled(true)
    const previous = enabled

    setEnabled(next)

    try {
      const res = await fetch('/api/admin/settings/site-mode', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ comingSoonEnabled: next })
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))

        setEnabled(previous)
        setError(data.error ?? 'Failed to update setting.')
      }
    } catch {
      setEnabled(previous)
      setError('Network error while updating setting.')
    } finally {
      setTogglingEnabled(false)
    }
  }

  const saveMessage = async () => {
    setError(null)
    setMessageSaved(false)
    setSavingMessage(true)

    try {
      const res = await fetch('/api/admin/settings/site-mode', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maintenanceMessage: message.trim() || null })
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))

        setError(data.error ?? 'Failed to save message.')
      } else {
        setMessageSaved(true)
        setTimeout(() => setMessageSaved(false), 2500)
      }
    } catch {
      setError('Network error while saving message.')
    } finally {
      setSavingMessage(false)
    }
  }

  return (
    <div className='flex flex-col gap-3'>
      <Alert>
        {enabled ? <AlertTriangleIcon className='size-4' /> : <CheckCircle2Icon className='size-4 text-emerald-600' />}
        <AlertDescription>
          {enabled
            ? 'Public Site Maintenance Mode is ON — every public page redirects to /coming-soon. The admin panel (and Police portal) keep working normally.'
            : 'Public Site Maintenance Mode is OFF — the public site is fully live.'}
        </AlertDescription>
      </Alert>

      <Card className='shadow-xs'>
        <CardContent className='p-0'>
          <div className='flex items-center justify-between gap-4 px-4 py-3'>
            <div>
              <p className='text-sm font-semibold text-slate-800'>Public Site Maintenance Mode</p>
              <p className='mt-1 max-w-xl text-xs text-muted-foreground'>
                Hides the public website (homepage, apply forms, status lookup, everything under the public site) behind
                the page below. Admin and Police logins are never affected. Takes effect immediately — no deploy or
                restart needed.
              </p>
            </div>
            <div className='flex shrink-0 items-center gap-2'>
              {togglingEnabled && <Loader2Icon className='size-4 animate-spin text-muted-foreground' />}
              <Switch checked={enabled} onCheckedChange={toggle} disabled={togglingEnabled} />
            </div>
          </div>

          <div className='border-t px-4 py-3'>
            <Label htmlFor='maintenance-message' className='text-sm font-semibold text-slate-800'>
              Message shown on that page
            </Label>
            <p className='mt-1 mb-2 max-w-xl text-xs text-muted-foreground'>
              Left blank, visitors see a completely blank page — nothing shown at all. Type anything here to show that
              text instead.
            </p>
            <Textarea
              id='maintenance-message'
              rows={4}
              value={message}
              onChange={e => setMessage(e.target.value)}
              placeholder='Leave blank for a blank page, or type a message to show visitors...'
              className='max-w-xl'
            />
            <div className='mt-2 flex items-center gap-2'>
              <Button type='button' size='sm' onClick={saveMessage} disabled={savingMessage} className='gap-1.5'>
                {savingMessage ? <Loader2Icon className='size-3.5 animate-spin' /> : <SaveIcon className='size-3.5' />}
                Save Message
              </Button>
              {messageSaved && <span className='text-xs font-semibold text-emerald-700'>Saved!</span>}
            </div>
          </div>
        </CardContent>
      </Card>

      {error && <p className='text-xs font-semibold text-destructive'>{error}</p>}
    </div>
  )
}
