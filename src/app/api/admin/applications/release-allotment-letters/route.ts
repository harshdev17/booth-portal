import { NextResponse } from 'next/server'
import { z } from 'zod'

import { listReleasableApplications, releaseAllotmentLettersInBulk } from '@/lib/allotment/release-allotment-letters'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'

const schema = z.object({
  categoryId: z.number().int().positive().nullable(),

  // Present only for a per-row selection release — omitted entirely for
  // the "Release all N" bulk action, which re-derives its own full
  // eligible set server-side instead of trusting a client-sent id list for
  // that path.
  applicationIds: z.array(z.number().int().positive()).optional()
})

/**
 * Admin: the actual list of releasable applications (not just a count) —
 * for the "Release Allotment Letters" settings page's table + per-row
 * checkboxes, per explicit request (2026-11-29): "applications bhi show
 * kar de, kisi ek ko bhi akele release kar pau". Same eligibility query the
 * POST action itself uses, so this list is always exactly what pressing
 * "Release all" would act on.
 */
export async function GET(request: Request) {
  try {
    await requirePermission('allotment:perform')

    const categoryIdParam = new URL(request.url).searchParams.get('categoryId')
    const categoryId = categoryIdParam ? Number(categoryIdParam) : null

    if (categoryIdParam && (!Number.isInteger(categoryId) || (categoryId as number) <= 0)) {
      return NextResponse.json({ error: 'Invalid category.' }, { status: 400 })
    }

    const applications = await listReleasableApplications(categoryId)

    return NextResponse.json({
      count: applications.length,
      applications: applications.map(a => ({
        id: a.id,
        applicationNumber: a.application_number,
        representativeName: a.representative_name,
        stallNumber: a.stall_number,
        categoryName: a.category_name,
        paymentAmountPaise: a.payment_amount_paise,
        paymentStatus: a.payment_status
      }))
    })
  } catch (error) {
    logServerError('api.admin.applications.release-allotment-letters.get', error)

    return NextResponse.json({ error: 'Failed to count releasable applications.' }, { status: 500 })
  }
}

/**
 * Admin: releases every eligible (allotted, not yet released) application's
 * allotment letter — optionally scoped to one category, otherwise every
 * category — and sends each applicant the allotment_letter_released
 * WhatsApp/email notification. Global action per explicit request
 * (2026-11-29): a per-application "Release" button already existed
 * (/api/admin/applications/[id]/release-allotment-letter); this is the
 * same action run in bulk, from a dedicated settings page.
 */
export async function POST(request: Request) {
  try {
    const session = await requirePermission('allotment:perform')

    const rawBody = await request.json().catch(() => null)
    const parsed = schema.safeParse(rawBody)

    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
    }

    const result = await releaseAllotmentLettersInBulk(
      parsed.data.categoryId,
      session.userId,
      session.role.key,
      parsed.data.applicationIds
    )

    return NextResponse.json({
      success: true,
      releasedCount: result.releasedCount,
      message:
        result.releasedCount > 0
          ? `Released ${result.releasedCount} allotment letter(s) and notified the applicants.`
          : 'No eligible applications to release — every allotted application already has its letter released.'
    })
  } catch (error) {
    logServerError('api.admin.applications.release-allotment-letters.post', error)

    return NextResponse.json({ error: 'Failed to release allotment letters.' }, { status: 500 })
  }
}
