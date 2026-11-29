import 'server-only'

import { decryptAadhaar } from '@/lib/applications/aadhaar-crypto'
import { query } from '@/lib/db/client'
import { renderAllotmentLetterPdf } from '@/lib/pdf/react-templates'

export type AllotmentLetterRow = {
  id: number
  application_number: string
  access_token_hash: string
  organisation_name: string
  representative_name: string
  father_name: string
  mobile_number: string
  alternate_mobile: string | null
  email: string
  address: string
  aadhaar_last4: string
  aadhaar_ciphertext: Buffer
  work_purpose: string
  submitted_at: string | null
  status: string
  category_id: number
  category_name: string
  category_name_hi: string | null
  category_slug: string
  stall_number: string | null
  stall_direction: string | null
  allotment_amount_paise: number | null
  allotment_payment_status: string | null
  allotment_paid_at: string | null
  allotment_payment_id: string | null
  allotment_letter_released_at: string | null
  allotment_letter_public_token: string | null
}

/**
 * The real "describe your work/product" answer lives in a category-specific
 * custom field (application_field_values), not the generic
 * applications.work_purpose column — confirmed live, 2026-11-29:
 * work_purpose is empty for the overwhelming majority of applications in
 * every category (a handful of single-digit exceptions out of hundreds/
 * thousands per category), while the real description sits under each
 * category's own field_key (e.g. "artisan_work_description" for Artisan
 * Card Holders, "product_description" for SARAS/Wooden Craft). Unlike the
 * organisation-name field (which IS reliably synced to
 * applications.organisation_name, confirmed by comparing both for several
 * real allotted applications), there is no equivalent synced column for
 * this one, so it must be looked up directly.
 */
const CATEGORY_WORK_FIELD_KEYS: Record<string, string> = {
  'ngos-social-organizations': 'proposed_stall_activities',
  'sweets-special-items': 'products_description',
  'self-help-groups': 'product_description',
  'artisan-card-holders': 'artisan_work_description',
  'national-awardees': 'work_description',
  'wooden-craft-carpets': 'product_description',
  'govt-departments': 'service_requirement',
  'brand-promotions': 'product_service_category'
}

/**
 * Looks up this application's category-specific work/description field
 * value (see CATEGORY_WORK_FIELD_KEYS above). Returns null for a category
 * with no mapped field key (e.g. refreshment-stalls, which collects no such
 * description at all) or when nothing was ever saved for it — the caller
 * falls back to applications.work_purpose in that case.
 */
async function getCategoryWorkDescription(applicationId: number, categoryId: number, categorySlug: string): Promise<string | null> {
  const fieldKey = CATEGORY_WORK_FIELD_KEYS[categorySlug]

  if (!fieldKey) return null

  const rows = await query<Array<{ value: string }>>(
    `SELECT afv.value
     FROM application_field_values afv
     JOIN category_field_definitions cfd ON cfd.id = afv.field_definition_id
     WHERE afv.application_id = ? AND cfd.category_id = ? AND cfd.field_key = ?
     LIMIT 1`,
    [applicationId, categoryId, fieldKey]
  )

  return rows[0]?.value || null
}

/**
 * Single source of truth for the allotment letter's data, shared by both the
 * admin PDF route and the applicant-facing one, so the two can never drift
 * into showing different fields/content for the same stall.
 * `where` must be a fixed, caller-controlled fragment (never user input).
 */
export async function findAllotmentLetterRow(
  where: 'a.id = ?' | 'a.application_number = ?' | 'a.allotment_letter_public_token = ?',
  value: number | string
) {
  const rows = await query<AllotmentLetterRow[]>(
    `SELECT a.id, a.application_number, a.access_token_hash, a.organisation_name, a.representative_name, a.father_name,
            a.mobile_number, a.alternate_mobile, a.email, a.address, a.aadhaar_last4, a.aadhaar_ciphertext, a.work_purpose,
            a.submitted_at, a.status, a.allotment_letter_released_at, a.allotment_letter_public_token,
            c.id AS category_id, c.name AS category_name, c.name_hi AS category_name_hi, c.slug AS category_slug,
            COALESCE(su.stall_number, da_su.stall_number) AS stall_number,
            COALESCE(su.direction, da_su.direction) AS stall_direction,
            COALESCE(p.amount_paise, da.payment_amount_paise) AS allotment_amount_paise,
            COALESCE(p.status, da.payment_status) AS allotment_payment_status,
            (SELECT pt.created_at FROM payment_transactions pt
              WHERE pt.payment_id = p.id AND pt.type IN ('checkout_success', 'webhook_confirmed')
              ORDER BY pt.created_at DESC LIMIT 1) AS allotment_paid_at,
            (SELECT pt.razorpay_payment_id FROM payment_transactions pt
              WHERE pt.payment_id = p.id AND pt.type IN ('checkout_success', 'webhook_confirmed')
                AND pt.razorpay_payment_id IS NOT NULL
              ORDER BY pt.created_at DESC LIMIT 1) AS allotment_payment_id
     FROM applications a
     JOIN categories c ON c.id = a.category_id
     LEFT JOIN shop_units su ON su.allotted_to_application_id = a.id
     LEFT JOIN payments p ON p.application_id = a.id AND p.purpose = 'pay_now'
     LEFT JOIN direct_allotments da ON da.application_id = a.id AND da.status = 'active'
     LEFT JOIN shop_units da_su ON da_su.id = da.shop_unit_id
     WHERE ${where}
     LIMIT 1`,
    [value]
  )

  return rows[0] ?? null
}

// `lang` param kept for call-site compatibility, but every official PDF is
// English-only now (@react-pdf/renderer cannot shape Devanagari correctly —
// see react-templates.tsx) — matching the already-English-by-default
// convention these PDFs settled on.
export async function renderAllotmentLetterPdfResponse(row: AllotmentLetterRow, _lang: 'en' | 'hi'): Promise<Response> {
  // Full Aadhaar (not the masked last-4) shown here per explicit confirmation
  // (2026-11-28) — this PDF is only ever reached by the applicant's own
  // access token or an admin with the application's own permission, same
  // authenticated-context precedent as the admin detail page / Print
  // Application PDF (see decryptAadhaar's own doc comment).
  const categoryWorkDescription = await getCategoryWorkDescription(row.id, row.category_id, row.category_slug)

  const buffer = await renderAllotmentLetterPdf({
    applicationNumber: row.application_number,
    organisationName: row.organisation_name,
    representativeName: row.representative_name,
    fatherName: row.father_name,
    categoryName: row.category_name,
    categorySlug: row.category_slug,
    workPurpose: categoryWorkDescription || row.work_purpose,
    stallNumber: row.stall_number as string,
    stallDirection: row.stall_direction,
    mobileNumber: row.mobile_number,
    alternateMobile: row.alternate_mobile,
    email: row.email,
    address: row.address,
    aadhaarNumber: decryptAadhaar(row.aadhaar_ciphertext)
  })

  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="allotment-order-${row.application_number}.pdf"`,
      'Cache-Control': 'private, no-store'
    }
  })
}
