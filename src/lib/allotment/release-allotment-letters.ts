import 'server-only'

import { randomBytes } from 'node:crypto'

import { logAudit } from '@/lib/audit/log'
import { query } from '@/lib/db/client'
import { sendNotification } from '@/lib/notifications/service'
import { logServerError } from '@/lib/security/error-log'

/**
 * 32 bytes of entropy, base64url-encoded — same construction as
 * generateAccessToken() (lib/applications/access-token.ts), but stored in
 * plaintext (not hashed): this token must appear directly in a URL for a
 * third party (AiSensy) to fetch with no auth header at all, so there is
 * nothing to verify against a hash — the token itself IS the bearer
 * credential, same principle as any long randomly-generated share link.
 * Set once per application and never rotated (confirmed with the admin:
 * "hamesha valid rahe", not expiring).
 */
function generateAllotmentLetterPublicToken(): string {
  return randomBytes(32).toString('base64url')
}

export type ReleasableApplicationRow = {
  id: number
  application_number: string
  representative_name: string
  mobile_number: string
  email: string
  stall_number: string
  category_id: number
  category_name: string
  payment_amount_paise: number | null
  payment_status: string | null
}

export type ReleasedApplicationRow = ReleasableApplicationRow & {
  allotment_letter_released_at: string
  allotment_letter_public_token: string | null
}

/**
 * Every application eligible for a FIRST-TIME allotment letter release —
 * has a real allotted stall (draw or direct) and hasn't been released yet.
 * Shared by the admin "Release Allotment Letters" page's preview count and
 * the actual release action, so the two can never show a different set.
 * `categoryId: null` means every category. `onlyIds`, when given, narrows
 * the query to just those application ids (still re-checking every other
 * eligibility condition) — used by releaseAllotmentLettersInBulk() for a
 * per-selection/single-application release, so that path never has to
 * fetch every eligible application portal-wide just to filter down to one.
 */
export async function listReleasableApplications(
  categoryId: number | null,
  onlyIds?: number[]
): Promise<ReleasableApplicationRow[]> {
  const params: Array<number> = []
  const categoryClause = categoryId !== null ? 'AND a.category_id = ?' : ''

  if (categoryId !== null) params.push(categoryId)

  const idsClause = onlyIds && onlyIds.length > 0 ? `AND a.id IN (${onlyIds.map(() => '?').join(', ')})` : ''

  if (onlyIds && onlyIds.length > 0) params.push(...onlyIds)

  return query<ReleasableApplicationRow[]>(
    `SELECT a.id, a.application_number, a.representative_name, a.mobile_number, a.email,
            COALESCE(su.stall_number, da_su.stall_number) AS stall_number,
            a.category_id, c.name AS category_name,
            COALESCE(p.amount_paise, da.payment_amount_paise) AS payment_amount_paise,
            COALESCE(p.status, da.payment_status) AS payment_status
     FROM applications a
     JOIN categories c ON c.id = a.category_id
     LEFT JOIN shop_units su ON su.allotted_to_application_id = a.id
     LEFT JOIN direct_allotments da ON da.application_id = a.id AND da.status = 'active'
     LEFT JOIN shop_units da_su ON da_su.id = da.shop_unit_id
     LEFT JOIN (
       SELECT p1.application_id, p1.status, p1.amount_paise
       FROM payments p1
       JOIN (
         SELECT application_id, MAX(id) AS max_id
         FROM payments
         WHERE purpose IN ('pay_now', 'auction_final')
         GROUP BY application_id
       ) p_max ON p_max.max_id = p1.id
     ) p ON p.application_id = a.id
     WHERE a.allotment_letter_released_at IS NULL
       AND COALESCE(su.stall_number, da_su.stall_number) IS NOT NULL
       -- A "TBA-..." stall number is an external-apply category's (Mela
       -- Ground, Saras Jyotisar) own internal placeholder — the real booth
       -- is assigned manually by the team afterward, via Inventory's Edit
       -- dialog, which renames it away from "TBA-...". Never releasable
       -- until that rename happens, so the applicant is never sent a
       -- letter/WhatsApp message naming a placeholder as their booth
       -- (per explicit request, 2026-12-04 — paying the fee must not by
       -- itself make a Mela Ground applicant's booth number go out).
       AND COALESCE(su.stall_number, da_su.stall_number) NOT LIKE 'TBA-%'
       -- A stall's own status, not just having a stall_number, says whether
       -- its allotment payment actually went through: 'reserved' means
       -- payment is still pending (see api/admin/inventory/route.ts and
       -- lib/allotment/declare-result.ts — both set 'reserved' instead of
       -- 'allotted' whenever isPaymentRequired), it only flips to 'allotted'
       -- once that payment succeeds (or was never required). Without this,
       -- a payment-pending applicant was being offered their allotment
       -- letter as "releasable" too (reported live, 2026-11-30).
       AND COALESCE(su.status, da_su.status) = 'allotted'
       ${categoryClause}
       ${idsClause}
     ORDER BY a.id ASC`,
    params
  )
}

/**
 * Every application whose allotment letter has ALREADY been released —
 * the "Already Released" tab on the Release Allotment Letters page, per
 * explicit request (2026-12-04): "jinka bheja hai new tab ... resend ka
 * button laga de, same features ke sath". Same category/selection shape as
 * listReleasableApplications so the UI can reuse the same table/filter
 * pattern for both tabs.
 */
export async function listReleasedApplications(categoryId: number | null, onlyIds?: number[]): Promise<ReleasedApplicationRow[]> {
  const params: Array<number> = []
  const categoryClause = categoryId !== null ? 'AND a.category_id = ?' : ''

  if (categoryId !== null) params.push(categoryId)

  const idsClause = onlyIds && onlyIds.length > 0 ? `AND a.id IN (${onlyIds.map(() => '?').join(', ')})` : ''

  if (onlyIds && onlyIds.length > 0) params.push(...onlyIds)

  return query<ReleasedApplicationRow[]>(
    `SELECT a.id, a.application_number, a.representative_name, a.mobile_number, a.email,
            COALESCE(su.stall_number, da_su.stall_number) AS stall_number,
            a.category_id, c.name AS category_name,
            COALESCE(p.amount_paise, da.payment_amount_paise) AS payment_amount_paise,
            COALESCE(p.status, da.payment_status) AS payment_status,
            a.allotment_letter_released_at, a.allotment_letter_public_token
     FROM applications a
     JOIN categories c ON c.id = a.category_id
     LEFT JOIN shop_units su ON su.allotted_to_application_id = a.id
     LEFT JOIN direct_allotments da ON da.application_id = a.id AND da.status = 'active'
     LEFT JOIN shop_units da_su ON da_su.id = da.shop_unit_id
     LEFT JOIN (
       SELECT p1.application_id, p1.status, p1.amount_paise
       FROM payments p1
       JOIN (
         SELECT application_id, MAX(id) AS max_id
         FROM payments
         WHERE purpose IN ('pay_now', 'auction_final')
         GROUP BY application_id
       ) p_max ON p_max.max_id = p1.id
     ) p ON p.application_id = a.id
     WHERE a.allotment_letter_released_at IS NOT NULL
       ${categoryClause}
       ${idsClause}
     ORDER BY a.allotment_letter_released_at DESC`,
    params
  )
}

/**
 * Re-sends the allotment letter notification (WhatsApp/email, same
 * category/template as the original release) for applications that were
 * already released — never touches allotment_letter_released_at or
 * generates a new public token, so the existing download link in the
 * applicant's earlier message keeps working exactly as it did before.
 * Audit-logged as its own action, distinct from the original release.
 */
export async function resendAllotmentLetterNotifications(
  categoryId: number | null,
  actorUserId: number,
  actorRoleKey: string,
  applicationIds?: number[]
): Promise<{ resentCount: number }> {
  const applications = await listReleasedApplications(categoryId, applicationIds)

  if (applications.length === 0) {
    return { resentCount: 0 }
  }

  await logAudit({
    actorUserId,
    actorRoleKey,
    action: 'application.allotment_letter_resent',
    module: 'applications',
    entityType: 'application',
    entityId: 'bulk',
    newValue: {
      categoryId,
      resentCount: applications.length,
      applicationNumbers: applications.map(a => a.application_number)
    }
  })

  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '')
  const queue = [...applications]

  const worker = async () => {
    for (let app = queue.shift(); app; app = queue.shift()) {
      const destination = app.mobile_number.startsWith('+') ? app.mobile_number : `+91${app.mobile_number}`
      const letterLink = baseUrl ? `${baseUrl}/allotment-letter?appNo=${encodeURIComponent(app.application_number)}` : ''

      const publicPdfUrl =
        baseUrl && app.allotment_letter_public_token
          ? `${baseUrl}/api/public/allotment-letter/${app.allotment_letter_public_token}/pdf`
          : null

      await sendNotification({
        category: 'allotment_letter_released',
        destination,
        userName: app.representative_name,
        templateParams: [app.representative_name, app.application_number, app.stall_number, letterLink],
        applicationId: app.id,
        email: app.email,
        ...(publicPdfUrl
          ? { media: { url: publicPdfUrl, filename: `Allotment-${app.application_number}.pdf` } }
          : {})
      }).catch(error => {
        logServerError('allotment.resend-allotment-letters.notify', error, { applicationId: app.id })
      })
    }
  }

  await Promise.all(Array.from({ length: 5 }, worker))

  return { resentCount: applications.length }
}

/**
 * Releases a set of eligible applications' allotment letters and notifies
 * each applicant via WhatsApp/email — the global "Release Allotment
 * Letters" admin action (/admin/settings/allotment-letters), per explicit
 * request (2026-11-29): "cat wise bhi ho sakta hai ya sabke saath bhi ...
 * jo msgs add hue hain vo bhi update ho jaaye isi button se", later
 * extended to "kisi ek ko bhi akele release kar pau" — individual
 * selection from the same list.
 *
 * `applicationIds: undefined` releases every eligible application in
 * `categoryId` (or every category, if that's also null) — the "Release N"
 * bulk button. `applicationIds: [...]` releases exactly those ids instead
 * (still filtered through listReleasableApplications, so an id that's
 * already released, has no stall, or doesn't match the category filter is
 * silently excluded rather than erroring) — the per-row checkbox selection.
 * Already-released applications are never re-released or re-notified.
 */
export async function releaseAllotmentLettersInBulk(
  categoryId: number | null,
  actorUserId: number,
  actorRoleKey: string,
  applicationIds?: number[]
): Promise<{ releasedCount: number }> {
  const applications = await listReleasableApplications(categoryId, applicationIds)

  if (applications.length === 0) {
    return { releasedCount: 0 }
  }

  const ids = applications.map(a => a.id)

  await query(`UPDATE applications SET allotment_letter_released_at = NOW() WHERE id IN (${ids.map(() => '?').join(', ')})`, ids)

  // One public token per application, generated fresh here — never reused
  // across a re-release, since an already-released application is excluded
  // from `applications` above and so never reaches this point twice.
  //
  // A single CASE-based UPDATE, not one query per application run in
  // parallel (as this previously did via Promise.all) — that fired one
  // simultaneous connection request per application, which exhausted the
  // pool's queueLimit (50, see lib/db/client.ts) on a release batch large
  // enough to overlap with the rest of the site's normal traffic,
  // confirmed live, 2026-11-29: "Queue limit reached" thrown before
  // sendNotification() was ever reached, silently swallowed by this
  // function's own best-effort .catch() further down — the release itself
  // (allotment_letter_released_at) had already committed by that point, so
  // it looked like a successful release that simply never notified anyone.
  const tokensById = new Map(ids.map(id => [id, generateAllotmentLetterPublicToken()]))

  const caseClause = ids.map(() => 'WHEN ? THEN ?').join(' ')
  const caseParams = ids.flatMap(id => [id, tokensById.get(id)])

  await query(
    `UPDATE applications SET allotment_letter_public_token = CASE id ${caseClause} END WHERE id IN (${ids.map(() => '?').join(', ')})`,
    [...caseParams, ...ids]
  )

  await logAudit({
    actorUserId,
    actorRoleKey,
    action: 'application.allotment_letter_released',
    module: 'applications',
    entityType: 'application',
    entityId: 'bulk',
    newValue: {
      categoryId,
      releasedCount: applications.length,
      applicationNumbers: applications.map(a => a.application_number)
    }
  })

  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '')

  // Bounded concurrency (5 workers), same pattern as
  // declareResult()'s notifyDeclaredApplicants — sequential Promise.all over
  // every applicant would open hundreds of simultaneous outbound requests
  // to AiSensy/SMTP for a large release batch.
  const queue = [...applications]

  const worker = async () => {
    for (let app = queue.shift(); app; app = queue.shift()) {
      const destination = app.mobile_number.startsWith('+') ? app.mobile_number : `+91${app.mobile_number}`
      const letterLink = baseUrl ? `${baseUrl}/allotment-letter?appNo=${encodeURIComponent(app.application_number)}` : ''
      const publicToken = tokensById.get(app.id)
      const publicPdfUrl = baseUrl && publicToken ? `${baseUrl}/api/public/allotment-letter/${publicToken}/pdf` : null

      await sendNotification({
        category: 'allotment_letter_released',
        destination,
        userName: app.representative_name,
        templateParams: [app.representative_name, app.application_number, app.stall_number, letterLink],
        applicationId: app.id,
        email: app.email,
        ...(publicPdfUrl
          ? { media: { url: publicPdfUrl, filename: `Allotment-${app.application_number}.pdf` } }
          : {})
      }).catch(error => {
        // Best-effort — a release that already succeeded (status set) must
        // never be reported as failed just because one applicant's
        // notification didn't go out; the admin UI can't usefully retry a
        // per-applicant send failure anyway. Not re-thrown, but logged —
        // this used to be silently swallowed entirely, which hid the real
        // "Queue limit reached" bug above (confirmed live, 2026-11-29).
        logServerError('allotment.release-allotment-letters.notify', error, { applicationId: app.id })
      })
    }
  }

  await Promise.all(Array.from({ length: 5 }, worker))

  return { releasedCount: applications.length }
}
