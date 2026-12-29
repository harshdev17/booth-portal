'use client'

import { useState } from 'react'

import { AlertTriangleIcon, CheckCircle2Icon, Loader2Icon } from 'lucide-react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Card, CardContent } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'

/**
 * Admin-controlled public-site maintenance mode (migration 0023,
 * src/lib/settings/site-mode.ts). Unlike the read-only COMING_SOON_MODE env
 * var shown elsewhere on this same page, this switch takes effect
 * immediately (next request), and never touches /admin or /police — see
 * src/app/(public)/layout.tsx for the enforcement.
 */
export default function SiteModeSettingsClient({ enabled: initialEnabled }: { enabled: boolean }) {
  const [enabled, setEnabled] = useState(initialEnabled)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggle = async (next: boolean) => {
    setError(null)
    setSaving(true)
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
      setSaving(false)
    }
  }

  return (
    <div className='flex flex-col gap-3'>
      <Alert>
        {enabled ? <AlertTriangleIcon className='size-4' /> : <CheckCircle2Icon className='size-4 text-emerald-600' />}
        <AlertDescription>
          {enabled
            ? 'Public Site Maintenance Mode is ON — every public page redirects to "Coming Soon". The admin panel (and Police portal) keep working normally.'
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
                a &quot;Coming Soon&quot; message. Admin and Police logins are never affected. Takes effect immediately —
                no deploy or restart needed.
              </p>
            </div>
            <div className='flex shrink-0 items-center gap-2'>
              {saving && <Loader2Icon className='size-4 animate-spin text-muted-foreground' />}
              <Switch checked={enabled} onCheckedChange={toggle} disabled={saving} />
            </div>
          </div>
        </CardContent>
      </Card>

      {error && <p className='text-xs font-semibold text-destructive'>{error}</p>}
    </div>
  )
}
