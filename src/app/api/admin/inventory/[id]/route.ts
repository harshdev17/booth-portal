import { NextResponse } from 'next/server'

import { logAudit } from '@/lib/audit/log'
import { resolveAllotmentAmountPaise } from '@/lib/applications/category-amount'
import { query, withTransaction } from '@/lib/db/client'
import { stallSpansOverlap } from '@/lib/inventory/stall-range'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'
import { decodeId } from '@/lib/security/opaque-id'

// 'reserved' (payment-pending) is deliberately excluded — it must only ever
// be set by a real payment flow (direct-allot route, draw-service), never
// picked by hand with no application behind it. See InventoryTable.tsx's
// EDITABLE_EDIT_STATUSES comment for the bug this was fixed alongside.
const EDITABLE_STATUSES = ['available', 'reserved_for_direct_allotment', 'reserved_for_kdb', 'reserved_general', 'cancelled', 'rejected'] as const

type EditableStatus = (typeof EDITABLE_STATUSES)[number]

type UpdateBody = {
  stallNumber?: unknown
  shopType?: unknown
  categoryName?: unknown
  isNewCategory?: unknown
  newCategoryFee?: unknown
  direction?: unknown
  emdAmountPaise?: unknown
  status?: unknown
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 150)
}

/**
 * Edits a booth/stall unit's own fields (stall number, type, category,
 * direction, EMD) and, optionally, its status among the three
 * admin-settable values. Never used to set or clear 'allotted' — that
 * transition belongs to the Allotment module (not built yet), same
 * reasoning as the DELETE handler below. A unit currently 'allotted' can't
 * be edited from here at all, for the same reason it can't be deleted.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requirePermission('inventory:manage')

    const { id } = await params
    const shopUnitId = decodeId(id)

    if (shopUnitId === null) {
      return NextResponse.json({ error: 'Invalid booth/stall unit.' }, { status: 400 })
    }

    let body: UpdateBody

    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'Malformed request.' }, { status: 400 })
    }

    const stallNumber = typeof body.stallNumber === 'string' ? body.stallNumber.trim() : ''
    const shopType = body.shopType === 'single' || body.shopType === 'double' ? body.shopType : null
    const categoryName = typeof body.categoryName === 'string' ? body.categoryName.trim() : ''
    const direction = typeof body.direction === 'string' && body.direction.trim() ? body.direction.trim() : null
    const isNewCategory = Boolean(body.isNewCategory)
    const newCategoryFeePaise = Math.max(0, Math.round(Number(body.newCategoryFee || 0) * 100))
    const emdAmountRaw = body.emdAmountPaise

    const emdAmountPaise =
      emdAmountRaw === null || emdAmountRaw === undefined || emdAmountRaw === '' ? null : Number(emdAmountRaw)

    const status: EditableStatus | null =
      typeof body.status === 'string' && (EDITABLE_STATUSES as readonly string[]).includes(body.status)
        ? (body.status as EditableStatus)
        : null

    if (!stallNumber) {
      return NextResponse.json({ error: 'Booth/Stall number is required.' }, { status: 400 })
    }

    if (!shopType) {
      return NextResponse.json({ error: 'Type must be Single or Double.' }, { status: 400 })
    }

    if (!categoryName) {
      return NextResponse.json({ error: 'Category is required.' }, { status: 400 })
    }

    if (emdAmountPaise !== null && (!Number.isFinite(emdAmountPaise) || emdAmountPaise < 0)) {
      return NextResponse.json({ error: 'EMD amount must be a non-negative number.' }, { status: 400 })
    }

    const rows = await query<
      Array<{
        id: number
        stall_number: string
        shop_type: string
        category_id: number
        direction: string | null
        emd_amount_paise: number | null
        status: string
        allotted_to_application_id: number | null
      }>
    >(
      `SELECT id, stall_number, shop_type, category_id, direction, emd_amount_paise, status, allotted_to_application_id FROM shop_units WHERE id = ? LIMIT 1`,
      [shopUnitId]
    )

    const existingUnit = rows[0]

    if (!existingUnit) {
      return NextResponse.json({ error: 'Booth/Stall unit not found.' }, { status: 404 })
    }

    // A stall already sitting in a non-editable status (e.g. 'reserved' —
    // payment-pending, never hand-picked via this dropdown) still submits
    // its own current status as part of the form; that isn't a request to
    // CHANGE status, so it must not be rejected outright — only a genuine
    // attempt to move to some other unrecognized value should be (confirmed
    // live, 2026-12-14: this 400 was blocking editing the Stall Amount on
    // "Reserved for Payment" stalls, since the whole PATCH failed before the
    // amount update ever ran).
    if (body.status !== undefined && status === null && body.status !== existingUnit.status) {
      return NextResponse.json(
        { error: 'Status must be Available, Reserved for Direct Allotment, Cancelled, or Rejected.' },
        { status: 400 }
      )
    }

    if (existingUnit.status === 'allotted') {
      return NextResponse.json(
        { error: 'This booth/stall is currently allotted and cannot be edited. Cancel the allotment first.' },
        { status: 409 }
      )
    }

    // Do not allow changing payment amount if stall has an active direct allotment
    const activeDa = await query<Array<{ id: number; payment_status: string }>>(
      `SELECT id, payment_status FROM direct_allotments WHERE shop_unit_id = ? AND status = 'active' LIMIT 1`,
      [shopUnitId]
    )

    if (activeDa.length > 0 && emdAmountPaise !== null && emdAmountPaise !== existingUnit.emd_amount_paise) {
      return NextResponse.json(
        { error: 'Payment amount cannot be modified after stall has been allotted/assigned.' },
        { status: 400 }
      )
    }

    const categoryRows = await query<
      Array<{
        id: number
        status: string
        allotment_amount_paise: number | null
        allotment_amount_single_paise: number | null
        allotment_amount_double_paise: number | null
      }>
    >(
      `SELECT id, status, allotment_amount_paise, allotment_amount_single_paise, allotment_amount_double_paise FROM categories
       WHERE status != 'archived' AND (LOWER(TRIM(name)) = LOWER(TRIM(?)) OR LOWER(TRIM(slug)) = LOWER(TRIM(?)))
       LIMIT 1`,
      [categoryName, categoryName]
    )

    let categoryId = categoryRows[0]?.id
    let resolvedEmdAmountPaise = emdAmountPaise

    // A blank/0 Stall Amount means "use the category's configured fee" —
    // the frontend only shows that resolved value when the admin actively
    // changes Category or Type, never when they simply leave Stall Amount
    // untouched/cleared and save, so this was silently storing `null`
    // instead (confirmed live, 2026-12-14: Edit dialog's own helper text
    // promised this but the backend never actually looked the fee up).
    if (!resolvedEmdAmountPaise && categoryRows[0]) {
      resolvedEmdAmountPaise = resolveAllotmentAmountPaise(categoryRows[0], shopType)
    }

    // Same on-the-fly category creation as the Add Stall flow (POST
    // /api/admin/inventory) — an admin re-categorizing an existing Available
    // stall into a brand-new category (not yet in the dropdown) shouldn't
    // need a separate category-management screen that doesn't exist yet
    // (confirmed live, 2026-12-13: "new cat bana ni iske liye").
    if (!categoryId && isNewCategory && categoryName) {
      const eventRows = await query<Array<{ id: number }>>(`SELECT id FROM events WHERE status = 'active' ORDER BY id DESC LIMIT 1`)
      const eventId = eventRows[0]?.id ?? 1
      const baseSlug = slugify(categoryName) || `cat-${Date.now()}`
      const taken = await query<Array<{ slug: string }>>(`SELECT slug FROM categories WHERE slug LIKE ?`, [`${baseSlug}%`])
      const slug = taken.some(row => row.slug === baseSlug) ? `${baseSlug}-${taken.length + 1}` : baseSlug

      const newCatResult = await query<{ insertId: number }>(
        `INSERT INTO categories (
           event_id, slug, name, selection_method, status, fee_paise,
           allotment_amount_paise, allotment_payment_enabled, allotment_payment_deadline_at,
           is_direct_allotment, display_order
         ) VALUES (?, ?, ?, 'manual', 'draft', 0, ?, ?, DATE_ADD(NOW(), INTERVAL 3 DAY), 1, 9999)`,
        [eventId, slug, categoryName, newCategoryFeePaise, newCategoryFeePaise > 0 ? 1 : 0]
      )

      categoryId = newCatResult.insertId
      resolvedEmdAmountPaise = emdAmountPaise ?? newCategoryFeePaise
    }

    if (!categoryId) {
      return NextResponse.json({ error: `Unknown category: "${categoryName}".` }, { status: 400 })
    }

    // This used to block setting 'available' on a non-public (draft)
    // category's stall here, independently of the client's own dropdown.
    // Removed per explicit request (2026-12-03) to match bulk-status/
    // route.ts, which never had this check — the single-stall Edit dialog
    // and the bulk status-change dropdown should behave the same way.

    const duplicateRows = await query<Array<{ id: number }>>(
      `SELECT id FROM shop_units WHERE stall_number = ? AND id != ? LIMIT 1`,
      [stallNumber, shopUnitId]
    )

    if (duplicateRows.length > 0) {
      return NextResponse.json({ error: `Booth/Stall number "${stallNumber}" already exists.` }, { status: 409 })
    }

    // Same numeric-overlap guard as the Add route and the draw-result
    // upload — an exact-match check alone let "529" through even with
    // "528-529" (covering physical booths 528 and 529) already existing.
    const otherStalls = await query<Array<{ stall_number: string; status: string }>>(
      `SELECT stall_number, status FROM shop_units WHERE id != ?`,
      [shopUnitId]
    )

    const overlapping = otherStalls.find(s => stallSpansOverlap(stallNumber, s.stall_number))

    if (overlapping) {
      return NextResponse.json(
        { error: `Booth/Stall "${stallNumber}" overlaps with existing booth/stall "${overlapping.stall_number}" (currently "${overlapping.status}").` },
        { status: 409 }
      )
    }

    const nextStatus = status ?? existingUnit.status

    await query(
      `UPDATE shop_units
       SET stall_number = ?, shop_type = ?, category_id = ?, direction = ?, emd_amount_paise = ?, status = ?
       WHERE id = ?`,
      [stallNumber, shopType, categoryId, direction, resolvedEmdAmountPaise, nextStatus, shopUnitId]
    )

    // A 'reserved' stall's Stall Amount here is the admin's source of truth
    // for what the applicant still owes, but the actual pending pay_now
    // payment row (what Applications/status page/Razorpay actually charges)
    // lives separately and was never kept in sync — changing the amount
    // here silently left the old amount live everywhere else (confirmed
    // live, 2026-12-14). Only touch it while it's still pending/not yet
    // paid — a completed payment's amount is a historical fact, not
    // something this dialog should be able to rewrite.
    if (existingUnit.status === 'reserved' && existingUnit.allotted_to_application_id && resolvedEmdAmountPaise !== null) {
      await query(
        `UPDATE payments
         SET amount_paise = ?
         WHERE application_id = ? AND purpose = 'pay_now' AND status NOT IN ('success', 'paid')`,
        [resolvedEmdAmountPaise, existingUnit.allotted_to_application_id]
      )
    }

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'inventory.updated',
      module: 'inventory',
      entityType: 'shop_unit',
      entityId: String(shopUnitId),
      previousValue: {
        stallNumber: existingUnit.stall_number,
        shopType: existingUnit.shop_type,
        direction: existingUnit.direction,
        emdAmountPaise: existingUnit.emd_amount_paise,
        status: existingUnit.status
      },
      newValue: { stallNumber, shopType, categoryName, direction, emdAmountPaise: resolvedEmdAmountPaise, status: nextStatus }
    })

    return NextResponse.json({ success: true, emdAmountPaise: resolvedEmdAmountPaise })
  } catch (error) {
    logServerError('api.admin.inventory.update', error)

    return NextResponse.json({ error: 'Something went wrong while updating the booth/stall unit.' }, { status: 500 })
  }
}

/**
 * Deletes a single shop unit. A unit currently 'allotted' can never be
 * deleted from here — that would silently sever a real applicant's
 * allotment record with no trace beyond the audit log; cancelling an
 * allotment is a distinct, deliberate workflow (not built yet — see
 * /admin/allotment), not a side effect of an inventory row deletion.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requirePermission('inventory:manage')

    const { id } = await params
    const shopUnitId = decodeId(id)

    if (shopUnitId === null) {
      return NextResponse.json({ error: 'Invalid booth/stall unit.' }, { status: 400 })
    }

    const rows = await query<Array<{ id: number; stall_number: string; status: string; allotted_to_application_id: number | null }>>(
      `SELECT id, stall_number, status, allotted_to_application_id FROM shop_units WHERE id = ? LIMIT 1`,
      [shopUnitId]
    )

    const shopUnit = rows[0]

    if (!shopUnit) {
      return NextResponse.json({ error: 'Booth/Stall unit not found.' }, { status: 404 })
    }

    // 'allotted' alone is NOT the only status a real applicant can be linked
    // to — declareResult()'s admin-controlled Pay Now flow (migration
    // 0053/src/lib/allotment/declare-result.ts:1093) sets the shop_unit to
    // 'reserved' (awaiting payment), not 'allotted', while
    // allotted_to_application_id is already set. This guard previously only
    // checked status === 'allotted' and missed that case entirely — a
    // 'reserved' stall with a live application attached could be deleted
    // with no warning, silently orphaning that applicant's allotment
    // (confirmed live, 2026-11-26: a result-declared Punjab National Bank
    // application's stall was deleted this way and the applicant was left
    // with no stall number at all). Checking allotted_to_application_id
    // directly, regardless of which status string it's paired with, is the
    // actual one-active-allotment-per-shop invariant (CLAUDE.md §13).
    if (shopUnit.allotted_to_application_id !== null) {
      return NextResponse.json(
        { error: 'This booth/stall is currently allotted (or reserved for a specific applicant) and cannot be deleted. Cancel the allotment first.' },
        { status: 409 }
      )
    }

    // direct_allotments.shop_unit_id is ON DELETE RESTRICT, and a shop_unit
    // keeps its direct_allotments row forever even after the allotment is
    // cancelled (cancel-allotment.ts only flips its status to 'cancelled',
    // never deletes it — the unique key on shop_unit_id means at most one
    // such row per stall). Deleting a cancelled-allotment stall therefore
    // always failed with an opaque "Something went wrong" (the real FK
    // violation was only visible in the server log) — confirmed live,
    // 2026-12-04. The active case is already refused above via
    // allotted_to_application_id, so any direct_allotments row still
    // present here is safely historical (cancelled/interchanged).
    await withTransaction(async tx => {
      await tx(`DELETE FROM direct_allotments WHERE shop_unit_id = ? AND status != 'active'`, [shopUnitId])
      await tx(`DELETE FROM shop_units WHERE id = ?`, [shopUnitId])
    })

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'inventory.deleted',
      module: 'inventory',
      entityType: 'shop_unit',
      entityId: String(shopUnitId),
      previousValue: { stallNumber: shopUnit.stall_number, status: shopUnit.status }
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    logServerError('api.admin.inventory.delete', error)

    return NextResponse.json({ error: 'Something went wrong while deleting the booth/stall unit.' }, { status: 500 })
  }
}
