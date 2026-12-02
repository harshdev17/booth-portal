import { NextResponse } from 'next/server'

import {
  buildAuctionResultSheetTemplate,
  buildExternalResultSheetTemplate,
  buildResultSheetTemplate,
  parseResultSheet,
  previewResultSheet,
  stageResultSheet,
  type ResultPurpose
} from '@/lib/allotment/declare-result'
import { getCategoryById } from '@/lib/applications/categories'
import { logAudit } from '@/lib/audit/log'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'
import { getRequestMeta } from '@/lib/security/request-meta'

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024

function resolvePurpose(value: string | null): ResultPurpose {
  if (value === 'auction_result') return 'auction_result'
  if (value === 'external_category_allotment') return 'external_category_allotment'

  return 'draw_allotment'
}

/** Downloads the blank result sheet template — ?purpose=auction_result / external_category_allotment for those variants. */
export async function GET(request: Request) {
  await requirePermission('allotment:perform')

  const url = new URL(request.url)
  const purpose = resolvePurpose(url.searchParams.get('purpose'))
  const categoryName = url.searchParams.get('categoryName')

  const csv =
    purpose === 'auction_result'
      ? buildAuctionResultSheetTemplate()
      : purpose === 'external_category_allotment'
        ? buildExternalResultSheetTemplate(categoryName)
        : buildResultSheetTemplate()

  const filename =
    purpose === 'auction_result'
      ? 'auction-result-sheet-template.csv'
      : purpose === 'external_category_allotment'
        ? 'external-category-result-sheet-template.csv'
        : 'result-sheet-template.csv'

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`
    }
  })
}

/**
 * Uploads a result sheet (booth ↔ application number) — `purpose` form field
 * selects draw/manual ('draw_allotment', the default) or the physical
 * auction's winner sheet ('auction_result', which also carries a Final
 * Auction Amount column).
 * If action === 'preview' or mode === 'validate', returns row-by-row preview with highlighted issues without saving.
 * Otherwise, validates every row against live data and saves it as the pending result.
 */
export async function POST(request: Request) {
  const session = await requirePermission('allotment:perform')
  const { ipAddress } = getRequestMeta(request)

  let formData: FormData
  let file: FormDataEntryValue | null
  let action: string | null
  let purpose: ResultPurpose
  let categoryId: number | undefined

  try {
    formData = await request.formData()
    file = formData.get('file')
    action = (formData.get('action') as string) || (formData.get('mode') as string) || 'stage'
    purpose = resolvePurpose(formData.get('purpose') as string | null)

    const categoryIdRaw = formData.get('categoryId') as string | null

    categoryId = categoryIdRaw ? Number(categoryIdRaw) : undefined
  } catch {
    return NextResponse.json({ error: 'Malformed upload.' }, { status: 400 })
  }

  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Choose a CSV file to upload.' }, { status: 400 })
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return NextResponse.json({ error: 'File too large (maximum 5 MB).' }, { status: 413 })
  }

  const parsed = parseResultSheet(await file.text(), purpose)

  if (parsed.errors.length > 0) {
    return NextResponse.json(
      { error: 'The sheet has formatting errors.', rowErrors: parsed.errors },
      { status: 400 }
    )
  }

  // This tab is locked to one category (Saras Jyotisar, Mela Ground, etc.)
  // — a sheet row naming a different category must be rejected here, not
  // silently accepted, so uploading on the wrong tab can't create an
  // application under the wrong category.
  if (purpose === 'external_category_allotment' && categoryId !== undefined) {
    const category = await getCategoryById(categoryId)
    const expectedName = category?.name.trim().toLowerCase()

    const wrongCategoryRows = parsed.rows
      .filter(r => r.categoryName?.trim().toLowerCase() !== expectedName)
      .map(r => ({ rowNumber: r.rowNumber, message: `Category "${r.categoryName}" does not match this tab's category${category ? ` ("${category.name}")` : ''}.` }))

    if (wrongCategoryRows.length > 0) {
      return NextResponse.json(
        { error: 'Some rows do not match this tab’s category. Upload this sheet on the correct tab.', rowErrors: wrongCategoryRows },
        { status: 400 }
      )
    }
  }

  // Preview / Validate mode: returns row-level preview with detailed issues
  if (action === 'preview' || action === 'validate') {
    try {
      const preview = await previewResultSheet(parsed.rows, purpose)

      return NextResponse.json({
        success: true,
        preview: true,
        filename: file.name,
        ...preview
      })
    } catch (error) {
      logServerError('api.admin.declare_result.preview', error)

      return NextResponse.json({ error: 'Could not generate preview for sheet.' }, { status: 500 })
    }
  }

  try {
    const result = await stageResultSheet(parsed.rows, session.userId, purpose)

    if (!result.ok) {
      return NextResponse.json({ error: 'The sheet has errors. Nothing was saved.', rowErrors: result.errors }, { status: 400 })
    }

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'result.sheet_uploaded',
      module: 'allotment',
      entityType: 'result_batch',
      entityId: result.batchId,
      ipAddress,
      newValue: {
        purpose,
        filename: file.name,
        rowCount: result.rowCount,
        createdStalls: result.createdStalls,
        createdStallNumbers: result.createdStallNumbers,
        stalls: parsed.rows.map(r => ({
          stall: r.stallNumber,
          applicationNumber: r.applicationNumber || undefined,
          applicantName: r.externalApplicant?.representativeName
        }))
      }
    })

    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'ER_NO_SUCH_TABLE') {
      return NextResponse.json({ error: 'Declare Result is not enabled yet (migration 0081 pending).' }, { status: 503 })
    }

    if ((error as { code?: string } | null)?.code === 'ER_DUP_ENTRY') {
      return NextResponse.json(
        { error: 'A booth/stall number in the sheet was just created by someone else. Upload the sheet again.' },
        { status: 409 }
      )
    }

    logServerError('api.admin.declare_result.upload', error)

    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
