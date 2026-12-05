import { NextResponse } from 'next/server'

import { query } from '@/lib/db/client'
import { getApprovalChecklist } from '@/lib/applications/approval-checklist'
import { logAudit } from '@/lib/audit/log'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'
import { decodeId } from '@/lib/security/opaque-id'

/**
 * Approves an application (under_review -> selected) from the confirmation
 * popup in ApproveApplicationDialog.tsx. Re-checks everything the dialog
 * already showed — never trusts that the client-side gate held: every
 * required document must still be verified, and the application must still
 * be "Under Review". On success, every field in the checklist (not just the
 * ones the admin had individually ticked on the detail page beforehand) is
 * marked as "data verified correct" in application_field_checks — approving
 * IS the confirmation that all of it was reviewed, per the admin's
 * instruction that the dialog stands in for ticking each field by hand.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission('application:approve')

  const { id } = await params
  const applicationId = decodeId(id)

  if (applicationId === null) {
    return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  }

  // Defaults to true (checked) — unchecking the "notify applicant" box in
  // the confirm dialog skips the email/WhatsApp send entirely. Request body
  // is optional (the dialog previously sent none at all), so a missing/
  // malformed body still means "notify" rather than failing the approval.
  let notify = true

  try {
    const body = await request.json()

    if (body && typeof body.notify === 'boolean') notify = body.notify
  } catch {
    // No body sent — keep the default (notify).
  }

  try {
    const checklist = await getApprovalChecklist(applicationId)

    if (!checklist) {
      return NextResponse.json({ error: 'Application not found.' }, { status: 404 })
    }

    // 'rejected' is included so an admin who rejected an application by
    // mistake can still approve it afterward — per explicit request, this
    // is a deliberate "undo a wrong rejection" path, not an open loophole:
    // every other gate below (all documents verified, live permission
    // check) still applies exactly as for a normal under_review approval.
    // 'not_selected' (a draw category's Approved application that wasn't
    // picked) is included the same way, per explicit request (2026-12-05):
    // re-approving one re-admits it into the next draw/Declare Result round.
    // 'cancelled' (allotment cancelled for non-payment or similar) is
    // included the same way, per explicit request (2026-12-05): the stall
    // itself is already fully freed by cancel-allotment.ts before the
    // application reaches this status, so re-approving is safe and re-admits
    // the application into the next draw/Declare Result round exactly like
    // 'not_selected' does.
    if (!['under_review', 'payment_success', 'rejected', 'not_selected', 'cancelled'].includes(checklist.status)) {
      return NextResponse.json(
        { error: `This application is "${checklist.status}" — it cannot be approved from here.` },
        { status: 409 }
      )
    }

    if (!checklist.allDocumentsVerified) {
      return NextResponse.json(
        {
          error: `All required documents must be verified before this application can be approved. Still pending: ${checklist.missingDocumentLabels.join(', ')}.`
        },
        { status: 409 }
      )
    }

    const newlyCheckedKeys = checklist.fields.filter(f => !f.checked).map(f => f.key)

    if (checklist.fields.length > 0) {
      const values = checklist.fields.map(f => [applicationId, f.key, session.userId])

      await query(
        `INSERT INTO application_field_checks (application_id, field_key, checked_by_user_id)
         VALUES ${values.map(() => '(?, ?, ?)').join(', ')}
         ON DUPLICATE KEY UPDATE checked_by_user_id = VALUES(checked_by_user_id)`,
        values.flat()
      )
    }

    await query(
      `UPDATE applications SET status = 'approved' WHERE id = ? AND status IN ('under_review', 'payment_success', 'rejected', 'not_selected', 'cancelled')`,
      [applicationId]
    )

    // Email/WhatsApp notification on approval disabled per explicit request
    // (2026-11-11) — do not re-enable this call without asking first. The
    // "notify applicant" checkbox in ApproveApplicationDialog.tsx still
    // posts `notify`, but it's now a no-op server-side.
    void notify

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'application.approved',
      module: 'applications',
      entityType: 'application',
      entityId: String(applicationId),
      previousValue: { status: checklist.status },
      newValue: { status: 'approved', fieldsMarkedChecked: newlyCheckedKeys, notified: false }
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    logServerError('api.admin.applications.approve', error, { applicationId })

    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
  }
}
