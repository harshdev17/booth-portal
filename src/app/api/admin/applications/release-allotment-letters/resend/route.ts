import { NextResponse } from 'next/server'
import { z } from 'zod'

import { listReleasedApplications, resendAllotmentLetterNotifications } from '@/lib/allotment/release-allotment-letters'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'

const schema = z.object({
  categoryId: z.number().int().positive().nullable(),

  // Present only for a per-row selection resend — omitted entirely for the
  // "Resend all N" bulk action, same shape as release-allotment-letters's
  // own applicationIds handling.
  applicationIds: z.array(z.number().int().positive()).optional()
})

/**
 * Admin: the "Already Released" tab's own list — every application whose
 * allotment letter has already gone out, per explicit request (2026-12-04):
 * "jinka bheja hai new tab ... resend ka button laga de, same features ke
 * sath". Same category filter / per-row shape as the "Release" tab's GET.
 */
export async function GET(request: Request) {
  try {
    await requirePermission('allotment:perform')

    const categoryIdParam = new URL(request.url).searchParams.get('categoryId')
    const categoryId = categoryIdParam ? Number(categoryIdParam) : null

    if (categoryIdParam && (!Number.isInteger(categoryId) || (categoryId as number) <= 0)) {
      return NextResponse.json({ error: 'Invalid category.' }, { status: 400 })
    }

    const applications = await listReleasedApplications(categoryId)

    return NextResponse.json({
      count: applications.length,
      applications: applications.map(a => ({
        id: a.id,
        applicationNumber: a.application_number,
        representativeName: a.representative_name,
        stallNumber: a.stall_number,
        categoryName: a.category_name,
        paymentAmountPaise: a.payment_amount_paise,
        paymentStatus: a.payment_status,
        releasedAt: a.allotment_letter_released_at
      }))
    })
  } catch (error) {
    logServerError('api.admin.applications.release-allotment-letters.resend.get', error)

    return NextResponse.json({ error: 'Failed to load released applications.' }, { status: 500 })
  }
}

/**
 * Admin: re-sends the allotment letter notification for already-released
 * applications — never re-releases (allotment_letter_released_at and the
 * public token are both left untouched), just resends the same WhatsApp/
 * email with the same download link.
 */
export async function POST(request: Request) {
  try {
    const session = await requirePermission('allotment:perform')

    const rawBody = await request.json().catch(() => null)
    const parsed = schema.safeParse(rawBody)

    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
    }

    const result = await resendAllotmentLetterNotifications(
      parsed.data.categoryId,
      session.userId,
      session.role.key,
      parsed.data.applicationIds
    )

    return NextResponse.json({
      success: true,
      resentCount: result.resentCount,
      message:
        result.resentCount > 0
          ? `Resent ${result.resentCount} allotment letter notification(s).`
          : 'No matching released applications to resend to.'
    })
  } catch (error) {
    logServerError('api.admin.applications.release-allotment-letters.resend.post', error)

    return NextResponse.json({ error: 'Failed to resend allotment letters.' }, { status: 500 })
  }
}
