import 'server-only'

import { query } from '@/lib/db/client'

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
 *
 * Single source of truth, shared by the allotment letter (one row at a
 * time) and the Inventory export (every allotted row at once, batched) —
 * see getCategoryWorkDescription / getCategoryWorkDescriptionsBatch below.
 */
export const CATEGORY_WORK_FIELD_KEYS: Record<string, string> = {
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
 * Looks up ONE application's category-specific work/description field value
 * (see CATEGORY_WORK_FIELD_KEYS above). Returns null for a category with no
 * mapped field key (e.g. refreshment-stalls, which collects no such
 * description at all) or when nothing was ever saved for it — the caller
 * falls back to applications.work_purpose in that case.
 */
export async function getCategoryWorkDescription(applicationId: number, categoryId: number, categorySlug: string): Promise<string | null> {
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
 * Batched version of getCategoryWorkDescription, for a page that lists many
 * allotted applications at once (the Inventory export's "Work Category"
 * column) — one query for the whole set instead of one per row. The
 * `cfd.field_key = CASE c.slug ... END` clause is generated from the same
 * CATEGORY_WORK_FIELD_KEYS map above, so the two functions can never drift
 * out of sync with each other.
 */
export async function getCategoryWorkDescriptionsBatch(applicationIds: number[]): Promise<Map<number, string>> {
  const result = new Map<number, string>()

  if (applicationIds.length === 0) return result

  const slugs = Object.keys(CATEGORY_WORK_FIELD_KEYS)
  const caseClause = slugs.map(() => 'WHEN ? THEN ?').join(' ')
  const caseParams = slugs.flatMap(slug => [slug, CATEGORY_WORK_FIELD_KEYS[slug]])

  const rows = await query<Array<{ application_id: number; value: string }>>(
    `SELECT afv.application_id, afv.value
     FROM application_field_values afv
     JOIN category_field_definitions cfd ON cfd.id = afv.field_definition_id
     JOIN applications a ON a.id = afv.application_id AND a.category_id = cfd.category_id
     JOIN categories c ON c.id = a.category_id
     WHERE afv.application_id IN (${applicationIds.map(() => '?').join(', ')})
       AND cfd.field_key = (CASE c.slug ${caseClause} ELSE NULL END)`,
    [...applicationIds, ...caseParams]
  )

  for (const row of rows) {
    if (row.value) result.set(row.application_id, row.value)
  }

  return result
}
