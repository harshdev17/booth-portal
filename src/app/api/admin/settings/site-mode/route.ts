import { NextResponse } from 'next/server'
import { z } from 'zod'

import { logAudit } from '@/lib/audit/log'
import { requirePermission } from '@/lib/rbac/authorize'
import { setComingSoonEnabled } from '@/lib/settings/site-mode'
import { logServerError } from '@/lib/security/error-log'

const schema = z.object({ comingSoonEnabled: z.boolean() })

export async function PATCH(request: Request) {
  try {
    const session = await requirePermission('config:manage')

    const body = schema.parse(await request.json())

    await setComingSoonEnabled(body.comingSoonEnabled, session.userId)

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'settings.site_mode_updated',
      module: 'settings',
      entityType: 'site_mode_settings',
      entityId: '1',
      newValue: { comingSoonEnabled: body.comingSoonEnabled }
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
