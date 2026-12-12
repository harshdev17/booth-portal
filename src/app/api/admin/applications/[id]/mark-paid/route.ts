import { NextResponse } from 'next/server'

import { logAudit } from '@/lib/audit/log'
import { withTransaction } from '@/lib/db/client'
import { notifyAllotmentPaymentSuccess } from '@/lib/notifications/payment-success'
import { requirePermission } from '@/lib/rbac/authorize'
import { decodeId } from '@/lib/security/opaque-id'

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
  const rawPaymentDate = typeof body?.paymentDate === 'string' ? body.paymentDate.trim() : ''
  const paidAtValue = /^\d{4}-\d{2}-\d{2}$/.test(rawPaymentDate) ? `${rawPaymentDate} 12:00:00` : null
  // Per-payment, decided by the admin at the moment of marking THIS payment
  // paid (migration 0104) — never silently defaults to false on a
  // missing/malformed value, only an explicit `false` excludes it.
  const countInReports = body?.countInReports !== false
  // Distinct, additive toggle (migration 0105): when true, NO `payments` row
  // is inserted at all and no notification is sent — the admin is only
  // confirming "no payment was collected, mark it allotted", shown in
  // listings as "Payment in Bank" ("no payment recoded for this", 2026-12-12).
  const noPaymentRecorded = body?.noPaymentRecorded === true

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
      const apps = await tx<Array<{ id: number; application_number: string; status: string }>>(
        `SELECT id, application_number, status FROM applications WHERE id = ? FOR UPDATE`,
        [applicationId]
      )
      const app = apps[0]
      if (!app) {
        throw new Error('Application not found.')
      }
      // 'allotted' is accepted too (not just 'payment_required') so an
      // already-allotted application (e.g. allotted free/₹0, or allotted via
      // some other route with no real payment row) can still have an
      // offline/cash payment recorded against it retroactively — per
      // explicit request (2026-12-13): "allotted ko bhi kar sakte hai". Its
      // status/stall/direct_allotment/draw_allocation are already correct in
      // that case, so those updates below only run for the
      // 'payment_required' -> 'allotted' transition, not here.
      const wasAlreadyAllotted = app.status === 'allotted'

      if (app.status !== 'payment_required' && !wasAlreadyAllotted) {
        throw new Error(`Application is currently "${app.status}" — only applications awaiting payment (or already allotted) can be marked as paid.`)
      }

      if (!noPaymentRecorded) {
        await tx(
          `INSERT INTO payments (application_id, purpose, amount_paise, status, razorpay_order_id, count_in_reports)
           VALUES (?, 'pay_now', ?, 'success', ?, ?)
           ON DUPLICATE KEY UPDATE
             amount_paise = VALUES(amount_paise),
             status = 'success',
             razorpay_order_id = VALUES(razorpay_order_id),
             count_in_reports = VALUES(count_in_reports)`,
          [applicationId, amountPaise, offlinePaymentRef, countInReports ? 1 : 0]
        )
      }

      await tx(`UPDATE applications SET allotted_no_payment_recorded = ? WHERE id = ?`, [noPaymentRecorded ? 1 : 0, applicationId])

      if (!wasAlreadyAllotted) {
        await tx(`UPDATE applications SET status = 'allotted' WHERE id = ? AND status = 'payment_required'`, [applicationId])
        await tx(`UPDATE shop_units SET status = 'allotted' WHERE allotted_to_application_id = ?`, [applicationId])
        if (noPaymentRecorded) {
          await tx(
            `UPDATE direct_allotments
             SET payment_status = 'not_required', payment_amount_paise = 0
             WHERE application_id = ?`,
            [applicationId]
          )
        } else {
          await tx(
            `UPDATE direct_allotments
             SET payment_status = 'paid',
                 notes = CASE WHEN notes IS NULL OR notes = '' THEN ? ELSE CONCAT(notes, '\n', ?) END
             WHERE application_id = ?`,
            [auditNote, auditNote, applicationId]
          )
        }
        await tx(
          `UPDATE draw_allocations SET status = 'confirmed' WHERE application_id = ? AND allocation_type = 'allotted'`,
          [applicationId]
        )
      } else if (noPaymentRecorded) {
        // Retroactively recording "no payment" against an application that's
        // already allotted (e.g. its direct_allotments row still carries a
        // stale 'paid'/amount from before) — clear it the same way.
        await tx(
          `UPDATE direct_allotments
           SET payment_status = 'not_required', payment_amount_paise = 0
           WHERE application_id = ?`,
          [applicationId]
        )
      }

      return { applicationNumber: app.application_number, wasAlreadyAllotted }
    })

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: null,
      action: noPaymentRecorded ? 'allotment.marked_paid_no_payment_recorded' : 'allotment.offline_payment_marked_paid',
      module: 'allotment',
      entityType: 'application',
      entityId: String(applicationId),
      newValue: noPaymentRecorded
        ? {
            applicationNumber: result.applicationNumber,
            noPaymentRecorded: true,
            recordedAgainstAlreadyAllotted: result.wasAlreadyAllotted
          }
        : {
            applicationNumber: result.applicationNumber,
            paymentMethod,
            amountRupees,
            referenceNumber: referenceNumber || null,
            remarks: remarks || null,
            offlinePaymentRef,
            countInReports,
            recordedAgainstAlreadyAllotted: result.wasAlreadyAllotted
          }
    })

    if (!result.wasAlreadyAllotted && !noPaymentRecorded) {
      await notifyAllotmentPaymentSuccess(applicationId, amountPaise)
    }

    return NextResponse.json({ success: true, status: 'allotted' })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to mark payment as paid.'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
