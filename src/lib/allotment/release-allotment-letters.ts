import 'server-only'

import { logAudit } from '@/lib/audit/log'
import { query } from '@/lib/db/client'
import { sendNotification } from '@/lib/notifications/service'

export type ReleasableApplicationRow = {
  id: number
  application_number: string
  representative_name: string
  mobile_number: string
  email: string
  stall_number: string
  category_id: number
  category_name: string
}

/**
 * Every application eligible for a FIRST-TIME allotment letter release —
 * has a real allotted stall (draw or direct) and hasn't been released yet.
 * Shared by the admin "Release Allotment Letters" page's preview count and
 * the actual release action, so the two can never show a different set.
 * `categoryId: null` means every category.
 */
export async function listReleasableApplications(categoryId: number | null): Promise<ReleasableApplicationRow[]> {
  const params: Array<number> = []
  const categoryClause = categoryId !== null ? 'AND a.category_id = ?' : ''

  if (categoryId !== null) params.push(categoryId)

  return query<ReleasableApplicationRow[]>(
    `SELECT a.id, a.application_number, a.representative_name, a.mobile_number, a.email,
            COALESCE(su.stall_number, da_su.stall_number) AS stall_number,
            a.category_id, c.name AS category_name
     FROM applications a
     JOIN categories c ON c.id = a.category_id
     LEFT JOIN shop_units su ON su.allotted_to_application_id = a.id
     LEFT JOIN direct_allotments da ON da.application_id = a.id AND da.status = 'active'
     LEFT JOIN shop_units da_su ON da_su.id = da.shop_unit_id
     WHERE a.allotment_letter_released_at IS NULL
       AND COALESCE(su.stall_number, da_su.stall_number) IS NOT NULL
       ${categoryClause}
     ORDER BY a.id ASC`,
    params
  )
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
  const eligible = await listReleasableApplications(categoryId)

  const applications =
    applicationIds === undefined ? eligible : eligible.filter(a => applicationIds.includes(a.id))

  if (applications.length === 0) {
    return { releasedCount: 0 }
  }

  const ids = applications.map(a => a.id)

  await query(`UPDATE applications SET allotment_letter_released_at = NOW() WHERE id IN (${ids.map(() => '?').join(', ')})`, ids)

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

      await sendNotification({
        category: 'allotment_letter_released',
        destination,
        userName: app.representative_name,
        templateParams: [app.representative_name, app.application_number, app.stall_number, letterLink],
        applicationId: app.id,
        email: app.email
      }).catch(() => {
        // Best-effort — a release that already succeeded (status set) must
        // never be reported as failed just because one applicant's
        // notification didn't go out; the admin UI can't usefully retry a
        // per-applicant send failure anyway. Not re-thrown.
      })
    }
  }

  await Promise.all(Array.from({ length: 5 }, worker))

  return { releasedCount: applications.length }
}
