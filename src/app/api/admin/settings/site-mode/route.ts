import { NextResponse } from 'next/server'
import { z } from 'zod'

import { logAudit } from '@/lib/audit/log'
import { requirePermission } from '@/lib/rbac/authorize'
import { setComingSoonEnabled, setMaintenanceMessage } from '@/lib/settings/site-mode'
import { logServerError } from '@/lib/security/error-log'

// Each field independently optional — the toggle (immediate save, no
// separate button) and the message textarea (its own explicit "Save"
// button on the settings page) can each PATCH without sending the other.
const schema = z
  .object({
    comingSoonEnabled: z.boolean(),
    maintenanceMessage: z.string().trim().max(4000).nullable()
  })
  .partial()

export async function PATCH(request: Request) {
  try {
    const session = await requirePermission('config:manage')

    const body = schema.parse(await request.json())

    if (body.comingSoonEnabled !== undefined) {
      await setComingSoonEnabled(body.comingSoonEnabled, session.userId)
    }

    if (body.maintenanceMessage !== undefined) {
      await setMaintenanceMessage(body.maintenanceMessage, session.userId)
    }

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'settings.site_mode_updated',
      module: 'settings',
      entityType: 'site_mode_settings',
      entityId: '1',
      newValue: body
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
    }

    logServerError('api.admin.settings.site-mode', error)

    return NextResponse.json({ error: 'Failed to update setting.' }, { status: 500 })
  }
}
