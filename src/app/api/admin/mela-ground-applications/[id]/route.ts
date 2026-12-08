import { NextResponse } from 'next/server'

import { validateMelaGroundBoothNumberInput } from '@/lib/allotment/mela-ground-booth-numbers'
import { logAudit } from '@/lib/audit/log'
import { query, withTransaction } from '@/lib/db/client'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'
import { decodeId } from '@/lib/security/opaque-id'

const MOBILE_PATTERN = /^[6-9]\d{9}$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Looser than the system's own auto-generated format (exactly 6 digits) —
// the admin assigns this number by hand, and real numbering for this
// includes a category-code segment, e.g. "IGM-2026-MG-0004" (per explicit
// request, 2026-12-04).
const APPLICATION_NUMBER_PATTERN = /^(?:IGM|KDB)-\d{4}-[A-Z0-9-]+$/

function resolveApplicationId(id: string): number | null {
  return decodeId(id) ?? (Number.isInteger(Number(id)) && Number(id) > 0 ? Number(id) : null)
}

/**
 * Edit for a single External Category Application row — per explicit
 * request, 2026-12-04. Only representative_name/mobile_number/email are
 * editable here (the amount, once a payment row exists, is left alone —
 * changing it after the fact would desync the Pay Now link's amount from
 * what's actually charged).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requirePermission('allotment:perform')
    const { id } = await params
    const applicationId = resolveApplicationId(id)

    if (applicationId === null) {
      return NextResponse.json({ error: 'Invalid application ID.' }, { status: 400 })
    }

    const rows = await query<Array<{ id: number; category_id: number }>>(
      `SELECT a.id, a.category_id FROM applications a
       JOIN categories c ON c.id = a.category_id
       WHERE a.id = ? AND c.external_apply_url IS NOT NULL LIMIT 1`,
      [applicationId]
    )

    if (rows.length === 0) {
      return NextResponse.json({ error: 'Not found, or not an external-apply category application.' }, { status: 404 })
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const applicationNumber = typeof body?.applicationNumber === 'string' ? body.applicationNumber.trim().toUpperCase() : ''
    const representativeName = typeof body?.representativeName === 'string' ? body.representativeName.trim() : ''
    const mobileNumber = typeof body?.mobileNumber === 'string' ? body.mobileNumber.replace(/\D/g, '') : ''
    const email = typeof body?.email === 'string' ? body.email.trim() : ''

    // Optional — present only when the admin is also assigning/changing the
    // physical booth number (1-75, "MG-<n>") from the Edit dialog, per
    // explicit request (2026-12-08). Blank/absent leaves the booth number
    // untouched.
    const boothNumberRaw = typeof body?.boothNumber === 'string' ? body.boothNumber.trim() : ''

    if (!APPLICATION_NUMBER_PATTERN.test(applicationNumber)) {
      return NextResponse.json({ error: 'Application Number must look like e.g. IGM-2026-123456 or IGM-2026-MG-0004.' }, { status: 400 })
    }

    if (!representativeName) {
      return NextResponse.json({ error: 'Representative Name is required.' }, { status: 400 })
    }

    if (!MOBILE_PATTERN.test(mobileNumber)) {
      return NextResponse.json({ error: 'Mobile Number must be a valid 10-digit Indian mobile number.' }, { status: 400 })
    }

    if (!EMAIL_PATTERN.test(email)) {
      return NextResponse.json({ error: 'A valid email address is required.' }, { status: 400 })
    }

    const duplicateApplicationNumber = await query<Array<{ id: number }>>(
      `SELECT id FROM applications WHERE application_number = ? AND id != ? LIMIT 1`,
      [applicationNumber, applicationId]
    )

    if (duplicateApplicationNumber.length > 0) {
      return NextResponse.json({ error: `Application Number "${applicationNumber}" is already in use — pick a different number.` }, { status: 409 })
    }

    let boothStallNumber: string | null = null
    let boothShopUnitId: number | null = null

    if (boothNumberRaw) {
      const validated = validateMelaGroundBoothNumberInput(boothNumberRaw)

      if (!validated.ok) {
        return NextResponse.json({ error: validated.error }, { status: 400 })
      }

      const shopUnitRows = await query<Array<{ id: number }>>(
        `SELECT id FROM shop_units WHERE allotted_to_application_id = ? LIMIT 1`,
        [applicationId]
      )

      if (shopUnitRows.length === 0) {
        return NextResponse.json({ error: 'No booth/stall is linked to this application yet.' }, { status: 409 })
      }

      boothShopUnitId = shopUnitRows[0].id
      boothStallNumber = validated.stallNumber

      const duplicateStall = await query<Array<{ id: number }>>(
        `SELECT id FROM shop_units WHERE stall_number = ? AND id != ? LIMIT 1`,
        [boothStallNumber, boothShopUnitId]
      )

      if (duplicateStall.length > 0) {
        return NextResponse.json({ error: `Booth Number "${boothNumberRaw}" is already assigned to another stall.` }, { status: 409 })
      }
    }

    await withTransaction(async tx => {
      await tx(`UPDATE applications SET application_number = ?, representative_name = ?, mobile_number = ?, email = ? WHERE id = ?`, [
        applicationNumber,
        representativeName,
        mobileNumber,
        email,
        applicationId
      ])

      if (boothShopUnitId !== null && boothStallNumber !== null) {
        await tx(`UPDATE shop_units SET stall_number = ? WHERE id = ?`, [boothStallNumber, boothShopUnitId])
      }
    })

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'mela_ground_applications.updated',
      module: 'applications',
      entityType: 'application',
      entityId: String(applicationId),
      newValue: { applicationNumber, representativeName, mobileNumber, email, boothNumber: boothStallNumber }
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    logServerError('api.admin.mela-ground-applications.update', error)

    return NextResponse.json({ error: 'Something went wrong while updating this application.' }, { status: 500 })
  }
}

/**
 * Delete for a single External Category Application row — per explicit
 * request, 2026-12-04. Restricted to applications under an external-apply
 * category (can never be used to delete a real public applicant from
 * elsewhere in the system), and refused once a payment has actually
 * succeeded (use Cancel instead, which keeps the record for audit/refund
 * purposes — Delete is only for a mistaken manual entry with no real money
 * behind it yet).
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requirePermission('allotment:perform')
    const { id } = await params
    const applicationId = resolveApplicationId(id)

    if (applicationId === null) {
      return NextResponse.json({ error: 'Invalid application ID.' }, { status: 400 })
    }

    const rows = await query<Array<{ id: number; application_number: string; stall_unit_id: number | null; stall_number: string | null }>>(
      `SELECT a.id, a.application_number, su.id AS stall_unit_id, su.stall_number
       FROM applications a
       JOIN categories c ON c.id = a.category_id
       LEFT JOIN shop_units su ON su.allotted_to_application_id = a.id
       WHERE a.id = ? AND c.external_apply_url IS NOT NULL LIMIT 1`,
      [applicationId]
    )

    const target = rows[0]

    if (!target) {
      return NextResponse.json({ error: 'Not found, or not an external-apply category application.' }, { status: 404 })
    }

    const successfulPayments = await query<Array<{ id: number }>>(
      `SELECT id FROM payments WHERE application_id = ? AND status = 'success' LIMIT 1`,
      [applicationId]
    )

    if (successfulPayments.length > 0) {
      return NextResponse.json(
        { error: 'This application has a successful payment — use Cancel instead, Delete is only for entries with no real payment yet.' },
        { status: 409 }
      )
    }

    await withTransaction(async tx => {
      await tx(`DELETE FROM payments WHERE application_id = ?`, [applicationId])
      await tx(`DELETE FROM applications WHERE id = ?`, [applicationId])

      // The placeholder stall ("TBA-...") this application was holding —
      // delete it too so it doesn't sit in Inventory forever as an orphan
      // available stall; a real, admin-named stall is never touched.
      if (target.stall_unit_id && target.stall_number?.startsWith('TBA-')) {
        await tx(`DELETE FROM shop_units WHERE id = ?`, [target.stall_unit_id])
      }
    })

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'mela_ground_applications.deleted',
      module: 'applications',
      entityType: 'application',
      entityId: String(applicationId),
      previousValue: { applicationNumber: target.application_number }
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    logServerError('api.admin.mela-ground-applications.delete', error)

    return NextResponse.json({ error: 'Something went wrong while deleting this application.' }, { status: 500 })
  }
}
