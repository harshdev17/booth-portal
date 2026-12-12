import { NextResponse } from 'next/server'

import { decryptAadhaar } from '@/lib/applications/aadhaar-crypto'
import { logAudit } from '@/lib/audit/log'
import { withTransaction } from '@/lib/db/client'
import { sendNotification } from '@/lib/notifications/service'
import { requirePermission } from '@/lib/rbac/authorize'
import { decodeId } from '@/lib/security/opaque-id'

/**
 * Allots a stall directly to an ALREADY-EXISTING application (one that went
 * through the normal apply flow and is sitting 'approved'), instead of the
 * original /api/admin/direct-allotments route's "always create a brand-new
 * allottee from scratch" behaviour — per explicit request (2026-12-05).
 * Reuses the application's own stored detail (name, father's name, Aadhaar,
 * address, mobile, email, work purpose) rather than asking the admin to
 * retype it, and moves applications.status directly from 'approved' to
 * 'allotted'/'payment_required' exactly like a normal Declare Result
 * allotment would, without requiring a draw/Declare Result batch for a
 * single admin-decided booth.
 *
 * The stall's category and the application's own category are allowed to
 * differ (confirmed live, 2026-12-05: a "Brand Promotion 1" stall needed to
 * go to an applicant whose own application was in the separate "Brand
 * Promotion" category — a purely administrative stall-only category with no
 * applications of its own) — when they differ, the application's own
 * `category_id` is updated to the stall's category as PART of this same
 * allotment, exactly like `interchangeStalls()` already does for an
 * interchange (the category travels with the applicant to wherever they
 * end up). The frontend confirms this category change with the admin before
 * calling this route, per explicit request, so the switch is never a silent
 * side effect.
 */
export async function POST(request: Request) {
  const session = await requirePermission('allotment:perform')
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null

  const rawApplicationId = typeof body?.applicationId === 'string' ? body.applicationId : null
  const applicationId = rawApplicationId ? decodeId(rawApplicationId) : null
  const rawShopUnitId = body?.shopUnitId
  const numericShopUnitId = Number(rawShopUnitId)
  const shopUnitId =
    Number.isInteger(numericShopUnitId) && numericShopUnitId > 0
      ? numericShopUnitId
      : typeof rawShopUnitId === 'string'
        ? (decodeId(rawShopUnitId) ?? 0)
        : 0
  const paymentAmountRupees = Math.max(0, Math.round(Number(body?.paymentAmountRupees || 0)))
  const notes = typeof body?.notes === 'string' ? body.notes.trim() || null : null
  const sendNotificationToggle = body?.sendNotification !== false
  const confirmCategoryChange = body?.confirmCategoryChange === true

  if (applicationId === null) {
    return NextResponse.json({ error: 'Please select an application.' }, { status: 400 })
  }
  if (!Number.isInteger(shopUnitId) || shopUnitId <= 0) {
    return NextResponse.json({ error: 'Please select an available booth/stall.' }, { status: 400 })
  }

  const requestedPaymentAmountPaise = paymentAmountRupees * 100

  try {
    const allotted = await withTransaction(async tx => {
      const apps = await tx<
        Array<{
          id: number
          application_number: string
          category_id: number
          status: string
          organisation_name: string | null
          representative_name: string
          father_name: string
          aadhaar_ciphertext: Buffer
          address: string
          mobile_number: string
          email: string | null
          work_purpose: string
        }>
      >(
        `SELECT id, application_number, category_id, status, organisation_name, representative_name, father_name,
                aadhaar_ciphertext, address, mobile_number, email, work_purpose
         FROM applications WHERE id = ? FOR UPDATE`,
        [applicationId]
      )
      const app = apps[0]

      if (!app) throw new Error('Application not found.')
      if (app.status !== 'approved' && app.status !== 'auction_fee_paid') {
        throw new Error(`This application is "${app.status}" — only an Approved or Auction Fee Paid application can be allotted a stall here.`)
      }

      const units = await tx<
        Array<{
          id: number
          stall_number: string
          category_id: number
          emd_amount_paise: number | null
          allotment_amount_paise: number | null
        }>
      >(
        `SELECT su.id, su.stall_number, su.category_id, su.emd_amount_paise, c.allotment_amount_paise
         FROM shop_units su
         JOIN categories c ON c.id = su.category_id
         WHERE su.id = ? AND su.status IN ('available', 'reserved_for_direct_allotment') FOR UPDATE`,
        [shopUnitId]
      )
      const unit = units[0]

      if (!unit) throw new Error('This stall is no longer available.')

      // Falls back to the stall's/category's own configured fee whenever the
      // admin's request sends ₹0 — guards against the Stall Amount field
      // being left/typed at 0 by mistake for a category that actually has a
      // real fee (confirmed live twice: stall 143/137 within this flow's
      // earlier sessions, and stall 390/IGM-2026-797026 on 2026-12-12 — this
      // fallback had already been written here but was never actually wired
      // into the INSERT/UPDATE statements below, which used the raw
      // un-fallback-ed request amount instead; that dead-code bug is what
      // this comment block replaces).
      const paymentAmountPaise =
        requestedPaymentAmountPaise > 0
          ? requestedPaymentAmountPaise
          : unit.emd_amount_paise && unit.emd_amount_paise > 0
            ? unit.emd_amount_paise
            : unit.allotment_amount_paise && unit.allotment_amount_paise > 0
              ? unit.allotment_amount_paise
              : 0
      const isPaymentRequired = paymentAmountPaise > 0
      const appStatus = isPaymentRequired ? 'payment_required' : 'allotted'
      const shopStatus = isPaymentRequired ? 'reserved' : 'allotted'
      const directPaymentStatus = isPaymentRequired ? 'pending' : 'not_required'

      const categoryChanging = unit.category_id !== app.category_id

      // The admin confirms this category switch in a popup before this route
      // is ever called (per explicit request, 2026-12-05) — confirmCategoryChange
      // must be sent back exactly when it's actually needed, so a stale/
      // replayed request without it can never silently move an application's
      // category.
      if (categoryChanging && !confirmCategoryChange) {
        throw new Error('This stall belongs to a different category than the application — confirmation required.')
      }

      const aadhaarNumber = decryptAadhaar(app.aadhaar_ciphertext)
      const allotteeName = app.organisation_name || app.representative_name

      await tx(
        `UPDATE direct_allotments SET status = 'cancelled', notes = 'Superseded by new direct allotment'
         WHERE shop_unit_id = ? AND status = 'active'`,
        [shopUnitId]
      )

      const directResult = await tx<{ insertId: number }>(
        `INSERT INTO direct_allotments (
           category_id, shop_unit_id, allottee_name, contact_person,
           father_name, aadhaar_number, address, mobile_number, email, work_purpose,
           payment_amount_paise, payment_status, application_id, application_number,
           notes, status, allotted_by_user_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
        [
          unit.category_id,
          shopUnitId,
          allotteeName,
          app.representative_name,
          app.father_name,
          aadhaarNumber,
          app.address,
          app.mobile_number,
          app.email,
          app.work_purpose,
          paymentAmountPaise,
          directPaymentStatus,
          app.id,
          app.application_number,
          notes,
          session.userId
        ]
      )

      await tx(`UPDATE shop_units SET status = ?, allotted_to_application_id = ? WHERE id = ?`, [
        shopStatus,
        app.id,
        shopUnitId
      ])

      // The applicant's category travels with them to wherever they end up —
      // same rule interchangeStalls() already applies for an interchange.
      await tx(`UPDATE applications SET status = ?, category_id = ? WHERE id = ?`, [appStatus, unit.category_id, app.id])

      if (isPaymentRequired) {
        await tx(
          `INSERT INTO payments (application_id, purpose, amount_paise, status)
           VALUES (?, 'pay_now', ?, 'not_initiated')
           ON DUPLICATE KEY UPDATE amount_paise = ?, status = IF(status = 'success', 'success', 'not_initiated')`,
          [app.id, paymentAmountPaise, paymentAmountPaise]
        )
      }

      return {
        id: directResult.insertId,
        stallNumber: unit.stall_number,
        applicationId: app.id,
        applicationNumber: app.application_number,
        representativeName: app.representative_name,
        mobileNumber: app.mobile_number,
        email: app.email,
        isPaymentRequired,
        paymentAmountRupees: Math.round(paymentAmountPaise / 100),
        categoryChanging,
        previousCategoryId: app.category_id,
        newCategoryId: unit.category_id
      }
    })

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'direct_allotment.created',
      module: 'allotment',
      entityType: 'direct_allotment',
      entityId: String(allotted.id),
      newValue: {
        shopUnitId,
        stallNumber: allotted.stallNumber,
        applicationNumber: allotted.applicationNumber,
        linkedExistingApplication: true,
        paymentAmountRupees: allotted.paymentAmountRupees,
        sendNotification: sendNotificationToggle,
        ...(allotted.categoryChanging
          ? { previousCategoryId: allotted.previousCategoryId, newCategoryId: allotted.newCategoryId }
          : {})
      }
    })

    // Same 'application' + id scoping as every other status-changing action
    // on this application, so this shows up in its own Audit Trail the
    // normal way.
    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'direct_allotment.created',
      module: 'allotment',
      entityType: 'application',
      entityId: String(allotted.applicationId),
      previousValue: { status: 'approved', ...(allotted.categoryChanging ? { categoryId: allotted.previousCategoryId } : {}) },
      newValue: {
        status: allotted.isPaymentRequired ? 'payment_required' : 'allotted',
        stallNumber: allotted.stallNumber,
        ...(allotted.categoryChanging ? { categoryId: allotted.newCategoryId } : {})
      }
    })

    if (sendNotificationToggle) {
      const destination = allotted.mobileNumber.startsWith('+') ? allotted.mobileNumber : `+91${allotted.mobileNumber}`
      const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '')
      const payLink = baseUrl ? `${baseUrl}/status?appNo=${encodeURIComponent(allotted.applicationNumber)}` : ''
      const letterLink = baseUrl ? `${baseUrl}/allotment-letter?appNo=${encodeURIComponent(allotted.applicationNumber)}` : ''

      if (allotted.isPaymentRequired) {
        sendNotification({
          category: 'direct_allotment_payment',
          destination,
          userName: allotted.representativeName,
          templateParams: [allotted.representativeName, allotted.applicationNumber, payLink],
          applicationId: allotted.applicationId,
          email: allotted.email
        }).catch(err => {
          console.error('[direct-allotments/link-existing] Payment notification send failure:', err)
        })
      } else {
        sendNotification({
          category: 'direct_allotment_confirmed',
          destination,
          userName: allotted.representativeName,
          templateParams: [allotted.representativeName, allotted.applicationNumber, letterLink],
          applicationId: allotted.applicationId,
          email: allotted.email
        }).catch(err => {
          console.error('[direct-allotments/link-existing] Allotment status notification failure:', err)
        })
      }
    }

    return NextResponse.json(allotted, { status: 201 })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to allot the stall.' }, { status: 409 })
  }
}
