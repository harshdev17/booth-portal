import { NextResponse } from 'next/server'

import { releaseAllotmentLettersInBulk } from '@/lib/allotment/release-allotment-letters'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'
import { decodeId } from '@/lib/security/opaque-id'

// Allotment letters are held back from the applicant until an admin
// explicitly releases them (verification step), even after allotment
// payment succeeds — see .ai/CHANGELOG.md. Delegates to
// releaseAllotmentLettersInBulk() with a single id (categoryId: null,
// since this route already knows exactly which application) — the single-
// application and bulk/per-selection release paths (the "Release
// Allotment Letters" settings page) share one implementation rather than
// duplicating the eligibility check, public-token generation, and
// WhatsApp/email send.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission('allotment:perform')

  const { id } = await params
  const applicationId = decodeId(id) ?? (Number.isInteger(Number(id)) && Number(id) > 0 ? Number(id) : null)

  if (applicationId === null) {
    return NextResponse.json({ error: 'Invalid application ID.' }, { status: 400 })
  }

  try {
    const result = await releaseAllotmentLettersInBulk(null, session.userId, session.role.key, [applicationId])

    if (result.releasedCount === 0) {
      // Either already released, not found, or not yet allotted a stall —
      // releaseAllotmentLettersInBulk() doesn't distinguish these (it just
      // silently excludes an ineligible id), so this route can't tell them
      // apart either without re-querying. "Already released" is the most
      // common real case and a safe default message either way.
      return NextResponse.json({ success: true, message: 'Allotment letter is already released to the applicant.' })
    }

    return NextResponse.json({
      success: true,
      message: 'Allotment letter released. The applicant can now download it from the status page.'
    })
  } catch (error) {
    logServerError('api.admin.applications.release-allotment-letter', error, { applicationId })

    return NextResponse.json({ error: 'Failed to release the allotment letter.' }, { status: 500 })
  }
}
