import 'server-only'

import { decryptAadhaar } from '@/lib/applications/aadhaar-crypto'
import { query } from '@/lib/db/client'
import { renderAllotmentLetterPdf } from '@/lib/pdf/react-templates'
import { readStoredFile } from '@/lib/uploads/storage'

// Every variant this document_key has been seen as across different
// categories' own category_document_definitions rows (confirmed live,
// 2026-11-28) — categories were set up independently over time with
// slightly different keys/labels for the same underlying concept
// ("a photo of the applicant's work/product"), never standardized.
const WORK_IMAGE_DOCUMENT_KEYS = ['product_photos', 'work_product_photos', 'product_work_photos']

export type AllotmentLetterRow = {
  id: number
  application_number: string
  access_token_hash: string
  organisation_name: string
  representative_name: string
  father_name: string
  mobile_number: string
  email: string
  address: string
  aadhaar_last4: string
  aadhaar_ciphertext: Buffer
  work_purpose: string
  submitted_at: string | null
  status: string
  category_name: string
  category_name_hi: string | null
  stall_number: string | null
  stall_direction: string | null
  allotment_amount_paise: number | null
  allotment_payment_status: string | null
  allotment_paid_at: string | null
  allotment_payment_id: string | null
  allotment_letter_released_at: string | null
}

/**
 * Single source of truth for the allotment letter's data, shared by both the
 * admin PDF route and the applicant-facing one, so the two can never drift
 * into showing different fields/content for the same stall.
 * `where` must be a fixed, caller-controlled fragment (never user input).
 */
export async function findAllotmentLetterRow(where: 'a.id = ?' | 'a.application_number = ?', value: number | string) {
  const rows = await query<AllotmentLetterRow[]>(
    `SELECT a.id, a.application_number, a.access_token_hash, a.organisation_name, a.representative_name, a.father_name,
            a.mobile_number, a.email, a.address, a.aadhaar_last4, a.aadhaar_ciphertext, a.work_purpose,
            a.submitted_at, a.status, a.allotment_letter_released_at,
            c.name AS category_name, c.name_hi AS category_name_hi,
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

/**
 * The applicant's uploaded "work/product photo" (see WORK_IMAGE_DOCUMENT_KEYS
 * above), as a data: URI ready for @react-pdf/renderer's <Image>, shown large
 * on the allotment letter per explicit request (2026-11-28). Only an actual
 * image upload can be embedded this way — @react-pdf/renderer's <Image> can't
 * render a PDF, and some applicants uploaded this document as a PDF instead
 * of a photo, so that case is silently skipped (no image shown) rather than
 * erroring the whole letter.
 */
async function getWorkImageDataUri(applicationId: number): Promise<string | null> {
  const rows = await query<Array<{ storage_path: string; mime_type: string }>>(
    `SELECT ad.storage_path, ad.mime_type
     FROM application_documents ad
     JOIN category_document_definitions cdd ON cdd.id = ad.document_definition_id
     WHERE ad.application_id = ? AND cdd.document_key IN (${WORK_IMAGE_DOCUMENT_KEYS.map(() => '?').join(', ')})
     ORDER BY ad.created_at DESC
     LIMIT 1`,
    [applicationId, ...WORK_IMAGE_DOCUMENT_KEYS]
  )

  const document = rows[0]

  if (!document || !document.mime_type.startsWith('image/')) return null

  const buffer = await readStoredFile(document.storage_path)

  return `data:${document.mime_type};base64,${buffer.toString('base64')}`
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
  const workImageDataUri = await getWorkImageDataUri(row.id)

  const buffer = await renderAllotmentLetterPdf({
    applicationNumber: row.application_number,
    organisationName: row.organisation_name,
    representativeName: row.representative_name,
    fatherName: row.father_name,
    categoryName: row.category_name,
    workPurpose: row.work_purpose,
    stallNumber: row.stall_number as string,
    stallDirection: row.stall_direction,
    mobileNumber: row.mobile_number,
    email: row.email,
    address: row.address,
    aadhaarNumber: decryptAadhaar(row.aadhaar_ciphertext),
    allotmentAmountPaise: row.allotment_amount_paise,
    allotmentPaidAt: row.allotment_paid_at,
    allotmentPaymentId: row.allotment_payment_id,
    workImageDataUri
  })

  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="allotment-order-${row.application_number}.pdf"`,
      'Cache-Control': 'private, no-store'
    }
  })
}
