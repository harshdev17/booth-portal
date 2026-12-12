import { NextResponse } from 'next/server'

import { logAudit } from '@/lib/audit/log'
import { query } from '@/lib/db/client'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'

/** Admin: toggle whether offline/cash ("Mark as Paid") payments count in the Payments list, dashboard, and reports. */
export async function PATCH(request: Request) {
  try {
    const session = await requirePermission('config:manage')

    const body = (await request.json().catch(() => ({}))) as { countInReports?: unknown }

    if (typeof body.countInReports !== 'boolean') {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
    }

    await query(
      `UPDATE offline_payment_settings SET count_in_reports = ?, updated_by_user_id = ? WHERE id = 1`,
      [body.countInReports ? 1 : 0, session.userId]
    )

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'offline_payment_settings.updated',
      module: 'settings',
      entityType: 'offline_payment_settings',
      entityId: '1',
      newValue: { countInReports: body.countInReports }
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    logServerError('api.admin.settings.offline-payments.patch', error)

    return NextResponse.json({ error: 'Failed to update this setting.' }, { status: 500 })
  }
}
