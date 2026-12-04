import { NextResponse } from 'next/server'

import { createExternalApplicationManually } from '@/lib/allotment/declare-result'
import { logAudit } from '@/lib/audit/log'
import { query } from '@/lib/db/client'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'
import { getRequestMeta } from '@/lib/security/request-meta'

/**
 * Manual single-entry "Add" for the Mela Ground Applications page —
 * per explicit request, 2026-12-04 ("manual, add... options ye sab"). Runs
 * through the exact same stage+declare pipeline as a 1-row CSV upload (see
 * createExternalApplicationManually), so the result (and notification) is
 * identical to uploading a sheet with just this one row.
 */
export async function POST(request: Request) {
  try {
    const session = await requirePermission('allotment:perform')
    const { ipAddress } = getRequestMeta(request)

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null

    const categoryId = Number(body?.categoryId)
    const applicationNumber = typeof body?.applicationNumber === 'string' ? body.applicationNumber : ''
    const representativeName = typeof body?.representativeName === 'string' ? body.representativeName : ''
    const mobileNumber = typeof body?.mobileNumber === 'string' ? body.mobileNumber : ''
    const email = typeof body?.email === 'string' ? body.email : ''
    const amountRaw = body?.paymentAmountRupees

    const amountRupees =
      amountRaw === null || amountRaw === undefined || amountRaw === ''
        ? null
        : Number(amountRaw)

    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      return NextResponse.json({ error: 'Please select a valid category.' }, { status: 400 })
    }

    const categoryRows = await query<Array<{ id: number }>>(
      `SELECT id FROM categories WHERE id = ? AND external_apply_url IS NOT NULL LIMIT 1`,
      [categoryId]
    )

    if (categoryRows.length === 0) {
      return NextResponse.json({ error: 'Not an external-apply category.' }, { status: 400 })
    }

    const result = await createExternalApplicationManually(
      categoryId,
      { applicationNumber, representativeName, mobileNumber, email, amountRupees },
      session.userId,
      ipAddress
    )

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'mela_ground_applications.created_manually',
      module: 'applications',
      entityType: 'application',
      entityId: result.applicationNumber,
      newValue: { categoryId, applicationNumber, representativeName, mobileNumber, email }
    })

    return NextResponse.json({ success: true, applicationNumber: result.applicationNumber })
  } catch (error) {
    logServerError('api.admin.mela-ground-applications.create', error)

    return NextResponse.json({ error: 'Something went wrong while creating this application.' }, { status: 500 })
  }
}
