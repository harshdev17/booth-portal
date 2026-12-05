import { NextResponse } from 'next/server'

import { logAudit } from '@/lib/audit/log'
import { withTransaction } from '@/lib/db/client'
import { requirePermission } from '@/lib/rbac/authorize'
import { decodeId } from '@/lib/security/opaque-id'

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission('allotment:perform')
  const { id } = await params
  const applicationId = decodeId(id)

  if (applicationId === null) {
    return NextResponse.json({ error: 'Invalid application ID.' }, { status: 400 })
  }

  try {
    const result = await withTransaction(async tx => {
      const apps = await tx<Array<{ id: number; application_number: string; status: string }>>(
        `SELECT id, application_number, status FROM applications WHERE id = ? FOR UPDATE`,
        [applicationId]
      )
      const app = apps[0]
      if (!app) {
        throw new Error('Application not found.')
      }
      if (app.status !== 'allotted') {
        throw new Error(`Application is currently "${app.status}" — only allotted applications can be reverted.`)
      }

      const payments = await tx<Array<{ id: number; razorpay_payment_id: string | null; amount_paise: number }>>(
        `SELECT id, razorpay_payment_id, amount_paise
         FROM payments
         WHERE application_id = ? AND purpose = 'pay_now' AND status = 'captured' AND razorpay_payment_id LIKE 'OFFLINE-%'
         LIMIT 1
         FOR UPDATE`,
        [applicationId]
      )
      const offlinePayment = payments[0]
      if (!offlinePayment) {
        throw new Error('No offline/cash payment found for this application. Online Razorpay payments cannot be reverted here.')
      }

      await tx(`UPDATE payments SET status = 'failed', paid_at = NULL WHERE id = ?`, [offlinePayment.id])
      await tx(`UPDATE applications SET status = 'payment_required' WHERE id = ? AND status = 'allotted'`, [applicationId])
      await tx(`UPDATE shop_units SET status = 'reserved' WHERE allotted_to_application_id = ?`, [applicationId])
      await tx(`UPDATE direct_allotments SET payment_status = 'pending' WHERE application_id = ?`, [applicationId])

      return {
        applicationNumber: app.application_number,
        revertedPaymentRef: offlinePayment.razorpay_payment_id,
        amountPaise: offlinePayment.amount_paise
      }
    })

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: null,
      action: 'allotment.offline_payment_reverted',
      module: 'allotment',
      entityType: 'application',
      entityId: String(applicationId),
      newValue: {
        applicationNumber: result.applicationNumber,
        revertedPaymentRef: result.revertedPaymentRef,
        amountPaise: result.amountPaise
      }
    })

    return NextResponse.json({ success: true, status: 'payment_required' })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to revert offline payment.'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
