import { randomUUID } from 'node:crypto'

import { NextResponse } from 'next/server'
import { z } from 'zod'

import { getSession } from '@/lib/auth/session'
import { generateAccessToken, hashAccessToken } from '@/lib/applications/access-token'
import { APPLICATION_NUMBER_LOOKUP_PATTERN } from '@/lib/applications/application-number-pattern'
import { getApplicantFieldQueries, listApplicantFieldQueryTrail } from '@/lib/applications/field-queries'
import { isTransientConnectionError, query } from '@/lib/db/client'
import { requestOtp, verifyOtp } from '@/lib/notifications/otp'
import { getCurrentUserPermissions } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'
import { getRequestMeta } from '@/lib/security/request-meta'
import { isRateLimited, RATE_LIMITS } from '@/lib/security/rate-limit'
import { getNotificationSettings } from '@/lib/settings/notification-settings'

const statusLookupSchema = z.object({
  applicationNumber: z
    .string()
    .trim()
    .min(1)
    .max(32)

    // Accepts both the current "IGM-" prefix and the earlier "KDB-" prefix,
    // so applications created before that naming change remain lookupable —
    // and an admin hand-assigned external-apply number too.
    .regex(APPLICATION_NUMBER_LOOKUP_PATTERN, 'Enter a valid application number'),

  // Present only on the second call, once the applicant has the WhatsApp code.
  otpCode: z
    .string()
    .trim()
    .regex(/^\d{6}$/)
    .optional()
})

type StatusRow = {
  id: number
  status: string
  mobile_number: string
  representative_name: string
  category_name: string
  category_name_hi: string | null
  category_slug: string
  category_external_apply_url: string | null
  fee_paise: number | null
  fee_base_paise: number | null
  gst_percent: number | string | null
  allotment_payment_enabled: number
  allotment_amount_paise: number | null
  allotment_payment_deadline_at: string | Date | null
  submitted_at: string | null
  stall_number: string | null
  allotment_payment_status: string | null
  allotment_payment_amount_paise: number | null
  allotment_razorpay_order_id: string | null
  allotment_paid_at: string | null
  allotment_letter_released_at: string | null
  auction_participation_fee_paise: number | null
  auction_participation_fee_deadline_at: string | Date | null
  auction_final_amount_paise: number | null
  auction_final_payment_deadline_at: string | Date | null
}

function maskMobile(mobile: string): string {
  return `XXXXXX${mobile.slice(-4)}`
}

// Hard ceiling for the whole request. Every dependency already has its own
// timeout, but they add up (DB + WhatsApp + email); this guarantees the
// applicant gets a clear answer instead of a request held open for minutes.
// Work already in flight is not cancelled — it finishes or hits its own
// timeout in the background.
const ROUTE_DEADLINE_MS = 30_000

export async function POST(request: Request) {
  const requestId = randomUUID()
  const startedAt = Date.now()
  let timer: ReturnType<typeof setTimeout> | undefined

  const deadline = new Promise<Response>(resolve => {
    timer = setTimeout(() => {
      logServerError('api.applications.status.deadline', new Error('Route deadline exceeded'), {
        requestId,
        elapsedMs: Date.now() - startedAt
      })
      resolve(
        NextResponse.json(
          { error: 'The server is taking too long to respond. Please try again in a minute.', requestId },
          { status: 503, headers: { 'Retry-After': '30' } }
        )
      )
    }, ROUTE_DEADLINE_MS)
  })

  try {
    return await Promise.race([handleStatusLookup(request, requestId), deadline])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Public status lookup by application number + WhatsApp OTP.
 * When accessed by an authenticated staff/admin session that holds
 * 'application:view', OTP is bypassed so admins can view anyone's status &
 * download allotment letters directly — e.g. on a support call, to see
 * exactly what the applicant themselves sees. Gated by permission (not just
 * "is logged in") per CLAUDE.md §11: a lower-privilege admin role with no
 * application-viewing rights must not get this bypass either, even though
 * they can still authenticate.
 */
async function handleStatusLookup(request: Request, requestId: string): Promise<Response> {
  const { ipAddress } = getRequestMeta(request)
  const rateLimitKey = ipAddress ?? 'unknown'

  const session = await getSession().catch(() => null)
  const permissions = session ? await getCurrentUserPermissions().catch(() => null) : null
  const isAdmin = Boolean(session?.userId) && Boolean(permissions?.has('application:view'))

  // TEMP DIAGNOSTIC (2026-11-24) — tracing why an admin's /status lookup
  // still hit the OTP path. Remove once confirmed.
  console.log('[status-lookup-debug]', {
    hasSession: Boolean(session),
    userId: session?.userId ?? null,
    roleKey: session?.role?.key ?? null,
    hasPermissionsSet: Boolean(permissions),
    permissionCount: permissions?.size ?? null,
    hasApplicationView: permissions?.has('application:view') ?? null,
    isAdmin
  })

  if (!isAdmin && isRateLimited('applications.status', rateLimitKey, RATE_LIMITS.statusLookup)) {
    return NextResponse.json({ error: 'Too many requests. Please try again shortly.' }, { status: 429 })
  }

  let rawBody: unknown

  try {
    rawBody = await request.json()
  } catch {
    return NextResponse.json({ error: 'Malformed request.' }, { status: 400 })
  }

  const parsed = statusLookupSchema.safeParse(rawBody)

  if (!parsed.success) {
    return NextResponse.json({ error: 'Enter a valid application number.' }, { status: 400 })
  }

  try {
    const rows = await query<StatusRow[]>(
      `SELECT a.id, a.status, a.mobile_number, a.representative_name,
              c.name AS category_name, c.name_hi AS category_name_hi, c.slug AS category_slug,
              c.external_apply_url AS category_external_apply_url,
              c.fee_paise, c.fee_base_paise, c.gst_percent,
              c.allotment_payment_enabled, c.allotment_amount_paise, c.allotment_payment_deadline_at,
              c.auction_participation_fee_paise, c.auction_participation_fee_deadline_at, c.auction_final_payment_deadline_at,
              a.submitted_at, a.allotment_letter_released_at,
              COALESCE(su.stall_number, da_su.stall_number) AS stall_number,
              COALESCE(allotment_payment.status, da.payment_status) AS allotment_payment_status,
              COALESCE(allotment_payment.amount_paise, da.payment_amount_paise) AS allotment_payment_amount_paise,
              allotment_payment.razorpay_order_id AS allotment_razorpay_order_id,
              (SELECT pt.created_at FROM payment_transactions pt
                WHERE pt.payment_id = allotment_payment.id AND pt.type IN ('checkout_success', 'webhook_confirmed')
                ORDER BY pt.created_at DESC LIMIT 1) AS allotment_paid_at,
              auction_final_payment.amount_paise AS auction_final_amount_paise
       FROM applications a
       JOIN categories c ON c.id = a.category_id
       LEFT JOIN shop_units su ON su.allotted_to_application_id = a.id
       LEFT JOIN payments allotment_payment
         ON allotment_payment.application_id = a.id AND allotment_payment.purpose = 'pay_now'
       LEFT JOIN payments auction_final_payment
         ON auction_final_payment.application_id = a.id AND auction_final_payment.purpose = 'auction_final'
       LEFT JOIN direct_allotments da ON da.application_id = a.id AND da.status = 'active'
       LEFT JOIN shop_units da_su ON da_su.id = da.shop_unit_id
       WHERE a.application_number = ? AND a.status != 'draft'
       LIMIT 1`,
      [parsed.data.applicationNumber]
    )

    const application = rows[0]

    // Same generic message whether the application doesn't exist or is still
    // a draft (never submitted) — no enumeration oracle either way.
    if (!application) {
      return NextResponse.json({ error: 'Application not found.' }, { status: 404 })
    }

    const mobileWithCountryCode = `+91${application.mobile_number}`

    // Phase 1: If not admin and no OTP code yet — send one and stop. Never reveal status here.
    if (!isAdmin && !parsed.data.otpCode) {
      if (isRateLimited('otp.request.mobile', application.mobile_number, RATE_LIMITS.otpRequest)) {
        return NextResponse.json(
          { error: 'Too many verification codes requested for this application. Please try again later.' },
          { status: 429 }
        )
      }

      const sent = await requestOtp({
        mobileNumber: mobileWithCountryCode,
        purpose: 'status_lookup',
        applicationId: application.id,
        ipAddress
      })

      if (!sent.ok) {
        return NextResponse.json({ error: sent.error }, { status: 502 })
      }

      const { whatsappEnabled } = await getNotificationSettings()

      return NextResponse.json({
        otpRequired: true,
        maskedMobile: maskMobile(application.mobile_number),
        whatsappEnabled
      })
    }

    // Phase 2: verify the code before releasing any status/document data (unless authenticated admin).
    if (!isAdmin) {
      if (!parsed.data.otpCode) {
        return NextResponse.json({ error: 'Verification code is required.' }, { status: 400 })
      }

      if (isRateLimited('otp.verify.mobile', application.mobile_number, RATE_LIMITS.otpVerify)) {
        return NextResponse.json({ error: 'Too many attempts. Please try again later.' }, { status: 429 })
      }

      const verification = await verifyOtp({
        mobileNumber: mobileWithCountryCode,
        purpose: 'status_lookup',
        code: parsed.data.otpCode
      })

      if (!verification.ok) {
        return NextResponse.json({ error: verification.error }, { status: 400 })
      }
    }

    // Issue a fresh access token for authenticated follow-up operations (document re-uploads, fee payments)
    const freshAccessToken = generateAccessToken()

    await query(`UPDATE applications SET access_token_hash = ? WHERE id = ?`, [
      hashAccessToken(freshAccessToken),
      application.id
    ])

    const documents = await query<
      Array<{
        documentId: number | null
        documentKey: string
        label: string
        labelHi: string | null
        isRequired: number
        allowedMimeTypes: string
        maxSizeBytes: number
        verificationStatus: string
        verificationRemarks: string | null
        reuploadNotes: string | null
        reuploadedAt: string | null
        originalFilename: string | null
      }>
    >(
      `SELECT ad.id AS documentId, cdd.document_key AS documentKey, cdd.label, cdd.label_hi AS labelHi,
              cdd.is_required AS isRequired, cdd.allowed_mime_types AS allowedMimeTypes, cdd.max_size_bytes AS maxSizeBytes,
              ad.verification_status AS verificationStatus,
              ad.verification_remarks AS verificationRemarks, ad.reupload_notes AS reuploadNotes,
              ad.reuploaded_at AS reuploadedAt, ad.original_filename AS originalFilename
       FROM category_document_definitions cdd
       LEFT JOIN application_documents ad
         ON ad.document_definition_id = cdd.id AND ad.application_id = ?
       WHERE cdd.category_id = (SELECT category_id FROM applications WHERE id = ?) AND cdd.status = 'active'
       ORDER BY cdd.display_order ASC`,
      [application.id, application.id]
    )

    // Full query history — every time a reviewer raised a query, whether
    // application-level (queryApplicationAction, no document to attach it
    // to) or document-level (decideDocument's 'query' decision) — not just
    // the latest one. Per explicit feedback (2026-11-03): only the single
    // latest application-level remark was ever shown, so a second or third
    // round of back-and-forth silently lost everything before it.
    const queryHistory = await query<
      Array<{
        documentLabel: string | null
        remarks: string
        createdAt: string
      }>
    >(
      `(SELECT NULL AS documentLabel, JSON_UNQUOTE(JSON_EXTRACT(al.new_value, '$.remarks')) AS remarks, al.created_at AS createdAt
        FROM audit_logs al
        WHERE al.entity_type = 'application' AND al.entity_id = ? AND al.action = 'application.query_raised'
          AND JSON_EXTRACT(al.new_value, '$.remarks') IS NOT NULL
          AND JSON_UNQUOTE(JSON_EXTRACT(al.new_value, '$.remarks')) != 'null'
          AND TRIM(JSON_UNQUOTE(JSON_EXTRACT(al.new_value, '$.remarks'))) != '')
       UNION ALL
       (SELECT cdd.label AS documentLabel, JSON_UNQUOTE(JSON_EXTRACT(al.new_value, '$.remarks')) AS remarks, al.created_at AS createdAt
        FROM audit_logs al
        JOIN application_documents ad ON ad.id = al.entity_id
        JOIN category_document_definitions cdd ON cdd.id = ad.document_definition_id
        WHERE al.entity_type = 'application_document' AND al.action = 'document.query' AND ad.application_id = ?
          AND JSON_EXTRACT(al.new_value, '$.remarks') IS NOT NULL
          AND JSON_UNQUOTE(JSON_EXTRACT(al.new_value, '$.remarks')) != 'null'
          AND TRIM(JSON_UNQUOTE(JSON_EXTRACT(al.new_value, '$.remarks'))) != '')
       ORDER BY createdAt DESC`,
      [String(application.id), application.id]
    )

    return NextResponse.json({
      applicationId: application.id,
      accessToken: freshAccessToken,
      status: application.status,
      applicationQueryRemarks: queryHistory.find(q => q.documentLabel === null)?.remarks ?? null,
      queryHistory,

      // A "TBA-..." stall number is an external-apply category's own
      // internal placeholder (booth/stall assigned manually by the team
      // later, see declare-result.ts) — never meant for the applicant to
      // see; shown as not-yet-assigned until the team renames it. For an
      // external-apply category specifically (Mela Ground, Saras Jyotisar),
      // even a real assigned number ("MG-<n>") stays hidden until the
      // allotment fee is actually paid (status flips to 'allotted') — per
      // explicit request, 2026-12-09: unlike a draw category (where seeing
      // the stall before paying is the point — "pay for booth X"), here the
      // booth is pre-assigned by the admin, not drawn, so it's only
      // revealed once the payment confirms it.
      stallNumber:
        application.stall_number &&
        !application.stall_number.startsWith('TBA-') &&
        !(application.category_external_apply_url && application.status !== 'allotted')
          ? application.stall_number
          : null,
      allotmentPaymentEnabled: Boolean(application.allotment_payment_enabled),
      allotmentAmountPaise: application.allotment_payment_amount_paise ?? application.allotment_amount_paise ?? null,
      allotmentPaymentDeadlineAt: application.allotment_payment_deadline_at ?? null,
      allotmentPaymentStatus: application.allotment_payment_status ?? null,
      allotmentPaidAt: application.allotment_paid_at ?? null,
      allotmentLetterReleased: Boolean(application.allotment_letter_released_at),
      auctionParticipationFeePaise: application.auction_participation_fee_paise ?? null,
      auctionParticipationFeeDeadlineAt: application.auction_participation_fee_deadline_at ?? null,
      auctionFinalAmountPaise: application.auction_final_amount_paise ?? null,
      auctionFinalPaymentDeadlineAt: application.auction_final_payment_deadline_at ?? null,
      categoryName: application.category_name,
      categoryNameHi: application.category_name_hi,
      categorySlug: application.category_slug,
      feePaise: application.fee_paise,
      feeBasePaise: application.fee_base_paise,
      gstPercent: application.gst_percent ? Number(application.gst_percent) : null,
      submittedAt: application.submitted_at,
      documents,
      fieldQueries: await getApplicantFieldQueries(application.id),
      fieldQueryTrail: await listApplicantFieldQueryTrail(application.id)
    })
  } catch (error) {
    logServerError('api.applications.status', error, { requestId })

    if (isTransientConnectionError(error)) {
      return NextResponse.json(
        { error: 'The server is busy right now. Please try again in a minute.', requestId },
        { status: 503, headers: { 'Retry-After': '30' } }
      )
    }

    return NextResponse.json({ error: 'Something went wrong. Please try again.', requestId }, { status: 500 })
  }
}
