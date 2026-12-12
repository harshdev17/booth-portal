import { NextResponse } from 'next/server'

import { logAudit } from '@/lib/audit/log'
import { withTransaction } from '@/lib/db/client'
import { requirePermission } from '@/lib/rbac/authorize'
import { decodeId } from '@/lib/security/opaque-id'

/** Reverts an offline/cash Auction Participation Fee payment recorded via mark-auction-fee-paid. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission('allotment:perform')
  const { id } = await params
  const applicationId = decodeId(id)

  if (applicationId === null) {
    return NextResponse.json({ error: 'Invalid application ID.' }, { status: 400 })
  }

  try {
    const result = await withTransaction(async tx => {
      const apps = await tx<Array<{ id: number; application_number: string }>>(
        `SELECT id, application_number FROM applications WHERE id = ? FOR UPDATE`,
        [applicationId]
      )
      const app = apps[0]
      if (!app) {
        throw new Error('Application not found.')
      }

      const payments = await tx<Array<{ id: number; razorpay_order_id: string | null; amount_paise: number }>>(
        `SELECT id, razorpay_order_id, amount_paise
         FROM payments
         WHERE application_id = ? AND purpose = 'auction_fee' AND status = 'success' AND razorpay_order_id LIKE 'OFFLINE-%'
         LIMIT 1
         FOR UPDATE`,
        [applicationId]
      )
      const offlinePayment = payments[0]
      if (!offlinePayment) {
        throw new Error('No offline/cash participation fee payment found for this application. Online Razorpay payments cannot be reverted here.')
      }

      await tx(`UPDATE payments SET status = 'failed' WHERE id = ?`, [offlinePayment.id])

      return {
        applicationNumber: app.application_number,
        revertedPaymentRef: offlinePayment.razorpay_order_id,
        amountPaise: offlinePayment.amount_paise
      }
    })

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: null,
      action: 'auction_fee.offline_payment_reverted',
      module: 'allotment',
      entityType: 'application',
      entityId: String(applicationId),
      newValue: {
        applicationNumber: result.applicationNumber,
        revertedPaymentRef: result.revertedPaymentRef,
        amountPaise: result.amountPaise
      }
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to revert participation fee payment.'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
