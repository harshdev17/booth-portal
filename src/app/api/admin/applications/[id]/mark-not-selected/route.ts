import { NextResponse } from 'next/server'

import { query } from '@/lib/db/client'
import { logAudit } from '@/lib/audit/log'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'
import { decodeId } from '@/lib/security/opaque-id'

/**
 * Marks an Approved (for Draw) application as Not Selected — the other
 * direction of the 'not_selected' <-> 'approved' undo pair the Approve route
 * already allows (see its own comment), for an admin correcting a draw
 * category application that was marked Approved but should not have been
 * carried into the next round. Gated by the same permission as Reject —
 * conceptually the same kind of negative decision, no new permission key
 * added (per .ai/RBAC.md: reuse before inventing).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission('application:reject')

  const { id } = await params
  const applicationId = decodeId(id)

  if (applicationId === null) {
    return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  }

  try {
    const rows = await query<Array<{ status: string }>>('SELECT status FROM applications WHERE id = ?', [applicationId])
    const current = rows[0]

    if (!current) {
      return NextResponse.json({ error: 'Application not found.' }, { status: 404 })
    }

    if (current.status !== 'approved') {
      return NextResponse.json(
        { error: `This application is "${current.status}" — only an Approved application can be marked Not Selected.` },
        { status: 409 }
      )
    }

    await query(`UPDATE applications SET status = 'not_selected' WHERE id = ? AND status = 'approved'`, [applicationId])

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'application.marked_not_selected',
      module: 'applications',
      entityType: 'application',
      entityId: String(applicationId),
      previousValue: { status: 'approved' },
      newValue: { status: 'not_selected' }
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    logServerError('api.admin.applications.mark-not-selected', error, { applicationId })

    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
