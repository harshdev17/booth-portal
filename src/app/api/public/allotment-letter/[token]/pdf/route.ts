import { NextResponse } from 'next/server'

import { findAllotmentLetterRow, renderAllotmentLetterPdfResponse } from '@/lib/allotment/allotment-letter-pdf'
import { logServerError } from '@/lib/security/error-log'
import { getRequestMeta } from '@/lib/security/request-meta'
import { isRateLimited, RATE_LIMITS } from '@/lib/security/rate-limit'

/**
 * Serves an application's Allotment Letter PDF by its own dedicated
 * public-but-unguessable token (migration 0099) — with NO auth header at
 * all, unlike /api/applications/[id]/allotment-letter/pdf (Bearer access
 * token) or the admin route (session permission). This exists solely so
 * AiSensy's WhatsApp Campaign API can fetch the file itself as a document
 * attachment (its `media.url` field has no way to carry a Bearer token or
 * cookie) — per explicit request (2026-11-29): "ye msg mein direct letter
 * hi share kar sakte hain kya?".
 *
 * Safe because the token is 32 bytes of random entropy
 * (generateAllotmentLetterPublicToken(), release-allotment-letters.ts) —
 * practically unguessable — and this route only ever serves the ONE
 * application it belongs to, nothing else. Rate-limited the same as the
 * applicant's own download route to blunt a brute-force token-guessing
 * attempt, even though guessing one is computationally infeasible.
 */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { ipAddress } = getRequestMeta(request)

  if (isRateLimited('public.allotment-letter', ipAddress ?? 'unknown', RATE_LIMITS.statusLookup)) {
    return NextResponse.json({ error: 'Too many requests. Please try again shortly.' }, { status: 429 })
  }

  const { token } = await params

  if (!token || !/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
    return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  }

  try {
    const application = await findAllotmentLetterRow('a.allotment_letter_public_token = ?', token)

    if (!application || !application.stall_number || !application.allotment_letter_released_at) {
      return NextResponse.json({ error: 'Not found.' }, { status: 404 })
    }

    return await renderAllotmentLetterPdfResponse(application, 'en')
  } catch (error) {
    logServerError('api.public.allotment-letter.pdf', error)

    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
