import { NextResponse } from 'next/server'

import { logAudit } from '@/lib/audit/log'
import { query, withTransaction, type TransactionQuery } from '@/lib/db/client'
import { parseShopUnitsCsv, type CsvRowError, type CsvRowWarning, type ShopUnitStatus } from '@/lib/inventory/shop-units-csv'
import { stallSpansOverlap } from '@/lib/inventory/stall-range'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'
import { aadhaarLast4, encryptAadhaar, hashAadhaar } from '@/lib/applications/aadhaar-crypto'
import { generateAccessToken, hashAccessToken } from '@/lib/applications/access-token'
import { generateApplicationNumber } from '@/lib/applications/application-number'

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024 // 10 MB

type ResolvedRow = {
  rowNumber: number
  stallNumber: string
  shopType: 'single' | 'double'
  categoryId: number
  direction: string | null
  status: ShopUnitStatus
  emdAmountPaise: number | null
  // Direct Allotment fields
  isDirectAllotment: boolean
  allotteeName?: string | null
  contactPerson?: string | null
  fatherName?: string | null
  mobileNumber?: string | null
  aadhaarNumber?: string | null
  address?: string | null
  policeStationName?: string | null
  email?: string | null
  workPurpose?: string | null
  stallAmountRupees?: number
}

function slugifyCategoryName(value: string) {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 150) || `cat-${Date.now()}`
  )
}

/**
 * Two-mode endpoint backing the "Download template → select file → validate
 * → import" wizard. Supports standard shop unit imports as well as direct allotment
 * with candidate particulars and custom/main category status rules.
 */
export async function POST(request: Request) {
  try {
    const session = await requirePermission('inventory:manage')

    const formData = await request.formData()
    const mode = formData.get('mode')
    const file = formData.get('file')

    if (mode !== 'validate' && mode !== 'import') {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
    }

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No file provided.' }, { status: 400 })
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json({ error: 'File is too large (max 10 MB).' }, { status: 400 })
    }

    const text = await file.text()
    const parsed = parseShopUnitsCsv(text)

    if (parsed.errors.length > 0) {
      return NextResponse.json({ errors: parsed.errors, warnings: [], rowCount: 0 }, { status: 200 })
    }

    const warnings: CsvRowWarning[] = parsed.warnings

    // Resolve category names to IDs against live data
    const categories = await query<Array<{ id: number; name: string; slug: string; is_direct_allotment: number }>>(
      `SELECT id, name, slug, is_direct_allotment FROM categories WHERE status != 'archived'`
    )

    const categoryByKey = new Map<string, { id: number; isDirectAllotment: boolean }>()

    const normalizeKey = (s: string) =>
      s
        .toLowerCase()
        .trim()
        .replace(/&/g, 'and')
        .replace(/[^a-z0-9]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()

    for (const cat of categories) {
      const info = { id: cat.id, isDirectAllotment: Boolean(cat.is_direct_allotment) }
      categoryByKey.set(cat.name.trim().toLowerCase(), info)
      categoryByKey.set(cat.slug.trim().toLowerCase(), info)
      categoryByKey.set(normalizeKey(cat.name), info)
      categoryByKey.set(normalizeKey(cat.slug), info)
    }

    const rowErrors: CsvRowError[] = []
    const resolvedRows: ResolvedRow[] = []

    // Names needing a new category, deduped
    const newCategoryNames = new Map<string, string>()

    for (const row of parsed.rows) {
      const key = row.categoryName.trim().toLowerCase()
      const normKey = normalizeKey(row.categoryName)
      const catInfo = categoryByKey.get(key) || categoryByKey.get(normKey)

      if (!catInfo && !newCategoryNames.has(key)) {
        newCategoryNames.set(key, row.categoryName.trim())
      }
    }

    if (mode === 'import' && newCategoryNames.size > 0) {
      const eventRows = await query<Array<{ id: number }>>(
        `SELECT id FROM events WHERE status = 'active' ORDER BY id DESC LIMIT 1`
      )
      const eventId = eventRows[0]?.id ?? 1

      // Must include archived categories too — uq_categories_event_slug is
      // enforced across ALL rows regardless of status, but `categories`
      // above only selected non-archived ones (so a reused slug from an
      // archived category wouldn't be reusable as a real match, yet was
      // still missing from this collision check, causing a live "Duplicate
      // entry" 500 on a real 847-row import when the sheet had a category
      // name slugifying to an archived category's slug).
      const allSlugRows = await query<Array<{ slug: string }>>(`SELECT slug FROM categories`)
      const existingSlugs = new Set(allSlugRows.map(c => c.slug))

      for (const [key, name] of newCategoryNames) {
        let slug = slugifyCategoryName(name)
        let suffix = 2

        while (existingSlugs.has(slug)) {
          slug = `${slugifyCategoryName(name)}-${suffix}`
          suffix++
        }

        existingSlugs.add(slug)

        const created = await query<{ insertId: number }>(
          `INSERT INTO categories (event_id, slug, name, selection_method, status, is_direct_allotment, fee_paise, display_order)
           VALUES (?, ?, ?, 'manual', 'closed', 1, 0, 9999)`,
          [eventId, slug, name]
        )

        const newInfo = { id: created.insertId, isDirectAllotment: true }
        categoryByKey.set(key, newInfo)
        categoryByKey.set(normalizeKey(name), newInfo)

        await logAudit({
          actorUserId: session.userId,
          actorRoleKey: session.role.key,
          action: 'category.created',
          module: 'inventory',
          entityType: 'category',
          entityId: String(created.insertId),
          newValue: { name, slug, status: 'closed', is_direct_allotment: 1, source: 'inventory_import' }
        })
      }
    }

    for (const row of parsed.rows) {
      const key = row.categoryName.trim().toLowerCase()
      const normKey = normalizeKey(row.categoryName)
      const catInfo = categoryByKey.get(key) || categoryByKey.get(normKey)
      const categoryId = catInfo?.id ?? 0
      const isCustomCat = newCategoryNames.has(key) || catInfo?.isDirectAllotment === true

      let status: ShopUnitStatus = 'available'
      let emdAmountPaise: number | null = null

      if (row.isDirectAllotment) {
        if ((row.stallAmountRupees ?? 0) > 0) {
          status = 'reserved' // Reserved for Payment
          emdAmountPaise = row.stallAmountRupees! * 100
        } else {
          status = 'allotted' // Free / Confirmed Allotment
          emdAmountPaise = 0
        }
      } else if (row.explicitStatus === 'reserved_for_kdb') {
        // Explicitly marked for KDB's own internal use in the sheet — never
        // has an allottee, so this check runs before (and skips) the
        // isCustomCat/explicit-reserved logic below entirely.
        status = 'reserved_for_kdb'
      } else if (row.explicitStatus === 'reserved_general') {
        // Same reasoning as reserved_for_kdb above — a plain manual admin
        // hold, never has an allottee.
        status = 'reserved_general'
      } else {
        // Unallotted stall
        if (isCustomCat) {
          // Custom categories are strictly direct allotment and can NEVER be 'available'
          status = 'reserved_for_direct_allotment'
        } else {
          // 11 Main Categories: If explicit status indicates reserved / direct allotment, mark as reserved_for_direct_allotment
          const isExplicitReserved =
            row.explicitStatus === 'reserved_for_direct_allotment' || row.explicitStatus === 'reserved'
          status = isExplicitReserved ? 'reserved_for_direct_allotment' : 'available'
        }
        if ((row.stallAmountRupees ?? 0) > 0) {
          emdAmountPaise = row.stallAmountRupees! * 100
        }
      }

      resolvedRows.push({
        rowNumber: row.rowNumber,
        stallNumber: row.stallNumber,
        shopType: row.shopType,
        categoryId,
        direction: row.direction,
        status,
        emdAmountPaise,
        isDirectAllotment: Boolean(row.isDirectAllotment),
        allotteeName: row.allotteeName,
        contactPerson: row.contactPerson,
        fatherName: row.fatherName,
        mobileNumber: row.mobileNumber,
        aadhaarNumber: row.aadhaarNumber,
        address: row.address,
        policeStationName: row.policeStationName,
        email: row.email,
        workPurpose: row.workPurpose,
        stallAmountRupees: row.stallAmountRupees
      })
    }

    // Numeric-overlap guard — an exact stall_number match alone let "529"
    // import through even with "528-529" (covering physical booths 528 and
    // 529) already in the DB, or two sheet rows "528-529" and "529" import
    // through against each other in the same batch. Reported live,
    // 2026-12-01. Mirrors the same check added to the Add/Edit stall routes
    // and the draw-result upload (declare-result.ts, 2026-11-30).
    const allExistingStalls = await query<Array<{ stall_number: string; status: string }>>(`SELECT stall_number, status FROM shop_units`)
    const existingStallSet = new Set(allExistingStalls.map(s => s.stall_number.toLowerCase()))

    resolvedRows.forEach((row, index) => {
      const rowNumber = row.rowNumber
      const isExactExistingMatch = existingStallSet.has(row.stallNumber.toLowerCase())

      if (isExactExistingMatch) return // handled as an update, not a new overlap

      const overlappingExisting = allExistingStalls.find(s => stallSpansOverlap(row.stallNumber, s.stall_number))

      if (overlappingExisting) {
        rowErrors.push({
          rowNumber,
          message: `Booth/Stall "${row.stallNumber}" overlaps with existing booth/stall "${overlappingExisting.stall_number}" (currently "${overlappingExisting.status}").`
        })

        return
      }

      const overlappingInSheet = resolvedRows.find(
        (other, otherIndex) => otherIndex !== index && stallSpansOverlap(row.stallNumber, other.stallNumber)
      )

      if (overlappingInSheet) {
        rowErrors.push({
          rowNumber,
          message: `Booth/Stall "${row.stallNumber}" overlaps with another row in this sheet ("${overlappingInSheet.stallNumber}").`
        })
      }
    })

    if (rowErrors.length > 0) {
      return NextResponse.json({ errors: rowErrors, warnings: [], rowCount: 0 }, { status: 200 })
    }

    const directAllottedCount = resolvedRows.filter(r => r.isDirectAllotment && r.status === 'allotted').length
    const reservedPaymentCount = resolvedRows.filter(r => r.isDirectAllotment && r.status === 'reserved').length
    const availableCount = resolvedRows.filter(r => !r.isDirectAllotment && r.status === 'available').length
    const reservedDirectCount = resolvedRows.filter(r => !r.isDirectAllotment && r.status === 'reserved_for_direct_allotment').length
    const reservedKdbCount = resolvedRows.filter(r => r.status === 'reserved_for_kdb').length
    const reservedGeneralCount = resolvedRows.filter(r => r.status === 'reserved_general').length

    if (mode === 'validate') {
      const categoryNameByRow = new Map(parsed.rows.map(pr => [pr.rowNumber, pr.categoryName]))

      return NextResponse.json({
        errors: [],
        warnings,
        rowCount: resolvedRows.length,
        newCategoryCount: newCategoryNames.size,
        directAllottedCount,
        reservedPaymentCount,
        availableCount,
        reservedDirectCount,
        reservedKdbCount,
        reservedGeneralCount,
        previewRows: resolvedRows.slice(0, 100).map(r => ({
          rowNumber: r.rowNumber,
          stallNumber: r.stallNumber,
          shopType: r.shopType,
          direction: r.direction,
          categoryName: categoryNameByRow.get(r.rowNumber) || '—',
          status: r.status,
          stallAmountRupees: r.stallAmountRupees,
          allotteeName: r.allotteeName,
          isDirectAllotment: r.isDirectAllotment
        }))
      })
    }

    // mode === 'import'
    const stallNumbers = resolvedRows.map(r => r.stallNumber)

    const existingRows =
      stallNumbers.length > 0
        ? await query<
            Array<{
              id: number
              stall_number: string
              status: string
              allotted_to_application_id: number | null
              category_id: number
              shop_type: string
              direction: string | null
              emd_amount_paise: number | null
            }>
          >(
            `SELECT id, stall_number, status, allotted_to_application_id, category_id, shop_type, direction, emd_amount_paise
             FROM shop_units WHERE stall_number IN (${stallNumbers.map(() => '?').join(', ')})`,
            stallNumbers
          )
        : []

    const existingByStallNumber = new Map(existingRows.map(r => [r.stall_number, r]))

    let insertedCount = 0
    let updatedCount = 0
    let skippedAllottedCount = 0

    // Per-stall audit entries, written after the transaction commits — the
    // "bulk" summary entry logged below records counts and stall numbers,
    // but gives no way to trace a SPECIFIC stall's own create/update history
    // (confirmed live, 2026-12-03: investigating why stalls 134-148 ended up
    // in the wrong category required reconstructing it from raw row ids,
    // since no individual audit_logs row existed for them). Every stall
    // touched by an import now gets its own entityType: 'shop_unit' row too,
    // same shape as the single Add/Edit routes produce, so its own History
    // panel — and any future investigation — sees this import same as any
    // other change.
    const stallAuditEntries: Array<{
      action: 'inventory.created' | 'inventory.updated'
      shopUnitId: number
      stallNumber: string
      previousValue: Record<string, unknown> | null
      newValue: Record<string, unknown>
    }> = []

    await withTransaction(async (txQuery: TransactionQuery) => {
      for (const row of resolvedRows) {
        const existing = existingByStallNumber.get(row.stallNumber)
        let shopUnitId: number

        if (!existing) {
          // Insert new shop_unit
          const insertRes = await txQuery<{ insertId: number }>(
            `INSERT INTO shop_units (category_id, stall_number, shop_type, direction, emd_amount_paise, status)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [row.categoryId, row.stallNumber, row.shopType, row.direction, row.emdAmountPaise, row.status]
          )
          shopUnitId = insertRes.insertId
          insertedCount++
          stallAuditEntries.push({
            action: 'inventory.created',
            shopUnitId,
            stallNumber: row.stallNumber,
            previousValue: null,
            newValue: {
              stallNumber: row.stallNumber,
              shopType: row.shopType,
              categoryId: row.categoryId,
              direction: row.direction,
              emdAmountPaise: row.emdAmountPaise,
              status: row.status,
              source: 'bulk_import'
            }
          })
        } else if (existing.status === 'allotted' && !row.isDirectAllotment) {
          // This stall is already allotted to a real (often already-paid)
          // applicant, and this row carries no direct-allotment candidate
          // data of its own (just a plain status/category row) — almost
          // certainly a stale sheet re-uploading an old snapshot from before
          // this stall was allotted. Blindly overwriting status here would
          // silently knock an allotted+paid stall back to a "reserved"-style
          // status with no audit trail pointing at why (confirmed live,
          // 2026-12-01: stalls 108/109, already paid and 'allotted', were
          // reset to 'reserved_for_direct_allotment' by exactly this path).
          // Skip the shop_units row entirely — category/type/direction edits
          // for an allotted stall belong in the dedicated Edit flow, which
          // explicitly guards this (see EDITABLE_STATUSES in [id]/route.ts).
          shopUnitId = existing.id
          skippedAllottedCount++
          continue
        } else {
          shopUnitId = existing.id
          await txQuery(
            `UPDATE shop_units SET category_id = ?, shop_type = ?, direction = ?, emd_amount_paise = ?, status = ?, updated_at = NOW()
             WHERE id = ?`,
            [row.categoryId, row.shopType, row.direction, row.emdAmountPaise, row.status, shopUnitId]
          )
          updatedCount++
          stallAuditEntries.push({
            action: 'inventory.updated',
            shopUnitId,
            stallNumber: row.stallNumber,
            previousValue: {
              stallNumber: existing.stall_number,
              shopType: existing.shop_type,
              categoryId: existing.category_id,
              direction: existing.direction,
              emdAmountPaise: existing.emd_amount_paise,
              status: existing.status
            },
            newValue: {
              stallNumber: row.stallNumber,
              shopType: row.shopType,
              categoryId: row.categoryId,
              direction: row.direction,
              emdAmountPaise: row.emdAmountPaise,
              status: row.status,
              source: 'bulk_import'
            }
          })
        }

        if (row.isDirectAllotment) {
          // Check if active direct_allotment exists for this shop_unit
          const activeDirects = await txQuery<Array<{ id: number; application_id: number | null }>>(
            `SELECT id, application_id FROM direct_allotments WHERE shop_unit_id = ? AND status = 'active' LIMIT 1`,
            [shopUnitId]
          )

          const allotteeName = row.allotteeName!
          const contactPerson = row.contactPerson || allotteeName
          const fatherName = row.fatherName || '—'
          const mobileNumber = row.mobileNumber || '7404302678'
          const email = row.email || 'harshgarg1009@gmail.com'
          const address = row.address || 'Kurukshetra'
          const policeStationName = row.policeStationName || 'City Police Station'
          const workPurpose = row.workPurpose || 'Commercial Stall'
          const rawAadhaar = row.aadhaarNumber || '123456789012'
          const cleanAadhaar = rawAadhaar.length === 12 ? rawAadhaar : `00000000${rawAadhaar}`.slice(-12)
          const isPaymentRequired = (row.stallAmountRupees ?? 0) > 0
          const appStatus = isPaymentRequired ? 'payment_required' : 'allotted'
          const directPaymentStatus = isPaymentRequired ? 'pending' : 'not_required'
          const paymentAmountPaise = isPaymentRequired ? row.stallAmountRupees! * 100 : 0

          if (activeDirects.length > 0) {
            // Update existing direct_allotment record
            const directId = activeDirects[0].id
            const appId = activeDirects[0].application_id

            await txQuery(
              `UPDATE direct_allotments SET
                 category_id = ?, allottee_name = ?, contact_person = ?, father_name = ?,
                 aadhaar_number = ?, address = ?, mobile_number = ?, email = ?,
                 work_purpose = ?, payment_amount_paise = ?, payment_status = ?
               WHERE id = ?`,
              [
                row.categoryId, allotteeName, contactPerson, fatherName,
                cleanAadhaar, address, mobileNumber, email,
                workPurpose, paymentAmountPaise, directPaymentStatus,
                directId
              ]
            )

            if (appId) {
              await txQuery(
                `UPDATE applications SET
                   category_id = ?, organisation_name = ?, representative_name = ?, father_name = ?,
                   police_station_name = ?, address = ?, mobile_number = ?, email = ?,
                   work_purpose = ?, status = ?
                 WHERE id = ?`,
                [
                  row.categoryId, allotteeName, contactPerson, fatherName,
                  policeStationName, address, mobileNumber, email,
                  workPurpose, appStatus,
                  appId
                ]
              )
            }
          } else {
            // Create brand new application & direct_allotment
            const aadhaarCiphertext = encryptAadhaar(cleanAadhaar)
            const last4 = aadhaarLast4(cleanAadhaar)
            const aadhaarHash = hashAadhaar(cleanAadhaar)
            const rawAccessToken = generateAccessToken()
            const accessTokenHash = hashAccessToken(rawAccessToken)

            let applicationNumber = ''
            let appInsertResult: { insertId: number } | null = null

            for (let attempt = 0; attempt < 5; attempt++) {
              try {
                applicationNumber = generateApplicationNumber(new Date().getFullYear())
                appInsertResult = await txQuery<{ insertId: number }>(
                  `INSERT INTO applications (
                     application_number, category_id,
                     email, organisation_name, representative_name, father_name,
                     police_station_name, police_station_address,
                     aadhaar_ciphertext, aadhaar_last4, aadhaar_hash,
                     address, state, district, pin_code, mobile_number,
                     work_purpose, achievement_experience,
                     status, access_token_hash, declaration_accepted_at, submitted_at
                   ) VALUES (
                     ?, ?,
                     ?, ?, ?, ?,
                     ?, NULL,
                     ?, ?, ?,
                     ?, 'Haryana', 'Kurukshetra', '136118', ?,
                     ?, NULL,
                     ?, ?, NOW(), NOW()
                   )`,
                  [
                    applicationNumber, row.categoryId,
                    email, allotteeName, contactPerson, fatherName,
                    policeStationName,
                    aadhaarCiphertext, last4, aadhaarHash,
                    address, mobileNumber,
                    workPurpose,
                    appStatus, accessTokenHash
                  ]
                )
                break
              } catch (e: any) {
                if (attempt === 4 || !e?.message?.includes('Duplicate')) throw e
              }
            }

            if (appInsertResult) {
              const newAppId = appInsertResult.insertId

              // Deactivate any previous active direct allotments for this stall
              await txQuery(
                `UPDATE direct_allotments SET status = 'cancelled', notes = 'Superseded by new bulk CSV direct allotment'
                 WHERE shop_unit_id = ? AND status = 'active'`,
                [shopUnitId]
              )

              await txQuery(
                `INSERT INTO direct_allotments (
                   category_id, shop_unit_id, allottee_name, contact_person,
                   father_name, aadhaar_number, address, mobile_number, email, work_purpose,
                   payment_amount_paise, payment_status, application_id, application_number,
                   notes, status, allotted_by_user_id
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
                [
                  row.categoryId, shopUnitId, allotteeName, contactPerson,
                  fatherName, cleanAadhaar, address, mobileNumber, email, workPurpose,
                  paymentAmountPaise, directPaymentStatus, newAppId, applicationNumber,
                  'Bulk CSV Direct Allotment', session.userId
                ]
              )

              await txQuery(
                `UPDATE shop_units SET allotted_to_application_id = ?, status = ? WHERE id = ?`,
                [newAppId, row.status, shopUnitId]
              )
            }
          }
        }
      }
    })

    // One audit row per stall, in addition to the "bulk" summary below — see
    // the comment on stallAuditEntries above for why. Sequential, not
    // Promise.all, to keep audit_logs.id roughly in upload order like every
    // other write path in this codebase.
    for (const entry of stallAuditEntries) {
      await logAudit({
        actorUserId: session.userId,
        actorRoleKey: session.role.key,
        action: entry.action,
        module: 'inventory',
        entityType: 'shop_unit',
        entityId: String(entry.shopUnitId),
        previousValue: entry.previousValue,
        newValue: entry.newValue
      })
    }

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'inventory.imported',
      module: 'inventory',
      entityType: 'shop_unit',
      entityId: 'bulk',
      newValue: {
        inserted: insertedCount,
        updated: updatedCount,
        directAllotted: directAllottedCount,
        reservedForPayment: reservedPaymentCount,
        availableCount,
        reservedForDirect: reservedDirectCount,
        totalRows: resolvedRows.length,
        skippedAllotted: skippedAllottedCount,
        stallNumbers: resolvedRows.map(r => r.stallNumber)
      }
    })

    return NextResponse.json({
      errors: [],
      warnings,
      rowCount: resolvedRows.length,
      inserted: insertedCount,
      updated: updatedCount,
      directAllotted: directAllottedCount,
      reservedForPayment: reservedPaymentCount,
      availableCount,
      reservedDirectCount,
      skippedAllotted: skippedAllottedCount
    })
  } catch (error) {
    logServerError('api.admin.inventory.import', error)

    return NextResponse.json({ error: 'Something went wrong while processing the file.' }, { status: 500 })
  }
}
