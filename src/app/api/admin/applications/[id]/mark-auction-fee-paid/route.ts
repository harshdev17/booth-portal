import { NextResponse } from 'next/server'

import { logAudit } from '@/lib/audit/log'
import { withTransaction } from '@/lib/db/client'
import { requirePermission } from '@/lib/rbac/authorize'
import { decodeId } from '@/lib/security/opaque-id'

/**
 * Records an offline/cash Auction Participation Fee payment — independent of
 * the Base Bid/allotment payment (purpose 'pay_now'): does NOT touch
 * application status, shop_units, or direct_allotments, since participation
 * fee is collected before/separately from the stall itself being allotted.
 * Needed because a Direct Allotment of an auction-method category (e.g.
 * "Refreshment and Ice Cream Booth/Stall") never seeds an 'auction_fee' row
 * at all — only the normal selected-for-auction flow does — so an admin who
 * collected the participation fee offline before direct-allotting the stall
 * had no way to record it (confirmed live, 2026-12-12).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission('allotment:perform')
  const { id } = await params
  const applicationId = decodeId(id)

  if (applicationId === null) {
    return NextResponse.json({ error: 'Invalid application ID.' }, { status: 400 })
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const paymentMethod = typeof body?.paymentMethod === 'string' && body.paymentMethod.trim() ? body.paymentMethod.trim() : 'Cash'
  const amountRupees = Math.max(0, Math.round(Number(body?.amountRupees ?? 0)))
  const referenceNumber = typeof body?.referenceNumber === 'string' ? body.referenceNumber.trim() : ''
  const remarks = typeof body?.remarks === 'string' ? body.remarks.trim() : ''
  // Per-payment, decided by the admin at the moment of marking THIS payment
  // paid (migration 0104) — never silently defaults to false on a
  // missing/malformed value, only an explicit `false` excludes it.
  const countInReports = body?.countInReports !== false
  const noPaymentRecorded = body?.noPaymentRecorded === true

  if (!noPaymentRecorded && amountRupees <= 0) {
    return NextResponse.json({ error: 'Enter the participation fee amount actually received.' }, { status: 400 })
  }

  const amountPaise = amountRupees * 100
  const methodSlug = paymentMethod.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'CASH'
  const offlinePaymentRef = referenceNumber
    ? `OFFLINE-${methodSlug}-${referenceNumber}`
    : `OFFLINE-${methodSlug}-${Date.now()}`

  const auditNote = [
    `Payment Method: ${paymentMethod}`,
    `Amount: ₹${amountRupees.toLocaleString('en-IN')}`,
    referenceNumber ? `Ref/Receipt: ${referenceNumber}` : null,
    remarks ? `Remarks: ${remarks}` : null
  ]
    .filter(Boolean)
    .join(' | ')

  try {
    const result = await withTransaction(async tx => {
      const apps = await tx<Array<{ id: number; application_number: string; category_id: number; selection_method: string }>>(
        `SELECT a.id, a.application_number, a.category_id, c.selection_method
         FROM applications a
         JOIN categories c ON c.id = a.category_id
         WHERE a.id = ?
         FOR UPDATE`,
        [applicationId]
      )
      const app = apps[0]
      if (!app) {
        throw new Error('Application not found.')
      }
      if (app.selection_method !== 'auction') {
        throw new Error('This application\'s category does not use the Auction Participation Fee.')
      }

      const existing = await tx<Array<{ id: number; status: string }>>(
        `SELECT id, status FROM payments WHERE application_id = ? AND purpose = 'auction_fee' FOR UPDATE`,
        [applicationId]
      )

      if (existing[0] && (existing[0].status === 'success' || existing[0].status === 'paid')) {
        throw new Error('Participation fee is already marked as paid for this application.')
      }

      if (!noPaymentRecorded) {
        await tx(
          `INSERT INTO payments (application_id, purpose, amount_paise, status, razorpay_order_id, count_in_reports)
           VALUES (?, 'auction_fee', ?, 'success', ?, ?)
           ON DUPLICATE KEY UPDATE
             amount_paise = VALUES(amount_paise),
             status = 'success',
             razorpay_order_id = VALUES(razorpay_order_id),
             count_in_reports = VALUES(count_in_reports)`,
          [applicationId, amountPaise, offlinePaymentRef, countInReports ? 1 : 0]
        )
      }

      await tx(`UPDATE applications SET auction_fee_no_payment_recorded = ? WHERE id = ?`, [
        noPaymentRecorded ? 1 : 0,
        applicationId
      ])

      return { applicationNumber: app.application_number }
    })

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: null,
      action: noPaymentRecorded ? 'auction_fee.marked_paid_no_payment_recorded' : 'auction_fee.offline_payment_marked_paid',
      module: 'allotment',
      entityType: 'application',
      entityId: String(applicationId),
      newValue: noPaymentRecorded
        ? { applicationNumber: result.applicationNumber, noPaymentRecorded: true }
        : {
            applicationNumber: result.applicationNumber,
            paymentMethod,
            amountRupees,
            referenceNumber: referenceNumber || null,
            remarks: remarks || null,
            offlinePaymentRef,
            countInReports,
            auditNote
          }
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to mark participation fee as paid.'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
