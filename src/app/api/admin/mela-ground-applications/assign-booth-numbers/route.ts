import { NextResponse } from 'next/server'

import { logAudit } from '@/lib/audit/log'
import {
  formatMelaGroundBoothNumber,
  MELA_GROUND_BOOTH_MAX,
  parseMelaGroundBoothNumber
} from '@/lib/allotment/mela-ground-booth-numbers'
import { query, withTransaction } from '@/lib/db/client'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'

type Row = {
  application_id: number
  status: string
  created_at: string
  shop_unit_id: number
  stall_number: string
}

/**
 * Bulk-assigns Mela Ground's physical booth numbers (1-75, "MG-<n>") to
 * every currently Allotted/Payment Required application that doesn't have
 * one yet — per explicit request (2026-12-08): Allotted applications get
 * numbered first (in submission order), then Payment Required ones
 * continue the same sequence. Safe to run more than once: an application
 * that already has an "MG-<n>" number (not the "TBA-..." placeholder) is
 * left untouched and its number is reserved, never reassigned or
 * duplicated — only still-placeholder rows are newly numbered, from
 * whatever 1-75 slots aren't already taken.
 */
export async function POST() {
  try {
    const session = await requirePermission('allotment:perform')

    const categoryRows = await query<Array<{ id: number }>>(
      `SELECT id FROM categories WHERE external_apply_url IS NOT NULL AND name LIKE '%Mela Ground%' LIMIT 1`
    )

    const category = categoryRows[0]

    if (!category) {
      return NextResponse.json({ error: 'No category matching "Mela Ground" was found.' }, { status: 404 })
    }

    // Allotted first, then Payment Required — within each, earliest-submitted first.
    const rows = await query<Row[]>(
      `SELECT a.id AS application_id, a.status, a.created_at, su.id AS shop_unit_id, su.stall_number
       FROM applications a
       JOIN shop_units su ON su.allotted_to_application_id = a.id
       WHERE a.category_id = ? AND a.status IN ('allotted', 'payment_required')
       ORDER BY (a.status = 'allotted') DESC, a.created_at ASC`,
      [category.id]
    )

    // Every "MG-<n>" number already in use ANYWHERE in inventory, not just
    // among the applications fetched above — a cancelled application's
    // shop_unit keeps its "MG-<n>" stall_number (cancelling only clears
    // allotted_to_application_id and resets status, see
    // cancel-allotment.ts), so its number must still count as taken, or a
    // later run here would try to hand it to a different application and
    // fail the whole batch against shop_units' own UNIQUE(stall_number).
    const usedNumberRows = await query<Array<{ stall_number: string }>>(`SELECT stall_number FROM shop_units WHERE stall_number LIKE 'MG-%'`)

    const usedNumbers = new Set<number>()

    for (const row of usedNumberRows) {
      const n = parseMelaGroundBoothNumber(row.stall_number)

      if (n !== null) usedNumbers.add(n)
    }

    const availableNumbers: number[] = []

    for (let n = 1; n <= MELA_GROUND_BOOTH_MAX; n++) {
      if (!usedNumbers.has(n)) availableNumbers.push(n)
    }

    const unassignedRows = rows.filter(row => parseMelaGroundBoothNumber(row.stall_number) === null)
    const toAssign = unassignedRows.slice(0, availableNumbers.length)
    const skipped = unassignedRows.length - toAssign.length

    if (toAssign.length === 0) {
      return NextResponse.json({
        success: true,
        assignedCount: 0,
        skippedCount: skipped,
        message:
          skipped > 0
            ? `No booth numbers left to assign — all ${MELA_GROUND_BOOTH_MAX} are taken. ${skipped} application(s) still need one.`
            : 'Every eligible application already has a booth number.'
      })
    }

    const assignments = toAssign.map((row, index) => ({
      shopUnitId: row.shop_unit_id,
      applicationId: row.application_id,
      stallNumber: formatMelaGroundBoothNumber(availableNumbers[index])
    }))

    await withTransaction(async tx => {
      for (const assignment of assignments) {
         
        await tx(`UPDATE shop_units SET stall_number = ? WHERE id = ?`, [assignment.stallNumber, assignment.shopUnitId])
      }
    })

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'mela_ground_applications.booth_numbers_assigned',
      module: 'inventory',
      entityType: 'application',
      entityId: 'bulk',
      newValue: { assignments }
    })

    return NextResponse.json({
      success: true,
      assignedCount: assignments.length,
      skippedCount: skipped,
      message:
        skipped > 0
          ? `Assigned ${assignments.length} booth number(s). ${skipped} application(s) could not be assigned — all ${MELA_GROUND_BOOTH_MAX} numbers are now taken.`
          : `Assigned ${assignments.length} booth number(s).`
    })
  } catch (error) {
    logServerError('api.admin.mela-ground-applications.assign-booth-numbers', error)

    return NextResponse.json({ error: 'Something went wrong while assigning booth numbers.' }, { status: 500 })
  }
}
