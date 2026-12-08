import 'server-only'

/**
 * Mela Ground's own physical booth numbering — per explicit request
 * (2026-12-08): booths are numbered 1 to 75 (Allotted applications first,
 * then Payment Required, continuing the same sequence), assigned both in
 * bulk (assignMelaGroundBoothNumbers) and one row at a time from the
 * Mela Ground Applications table's Edit dialog.
 *
 * Stored as "MG-<n>" rather than the bare number — shop_units.stall_number
 * is UNIQUE across the WHOLE inventory table (migration 0016), not scoped
 * per category, and a bare "1".."75" is near-certain to already be used by
 * some other category's real stall number among the portal's ~770+ units.
 * The "MG-" prefix guarantees no collision and keeps this clearly
 * identifiable as a Mela Ground booth wherever stall_number is shown.
 */
export const MELA_GROUND_BOOTH_PREFIX = 'MG-'
export const MELA_GROUND_BOOTH_MAX = 75

export function formatMelaGroundBoothNumber(n: number): string {
  return `${MELA_GROUND_BOOTH_PREFIX}${n}`
}

/** Returns the plain 1..75 number if `stallNumber` is one of ours, else null. */
export function parseMelaGroundBoothNumber(stallNumber: string | null): number | null {
  if (!stallNumber || !stallNumber.startsWith(MELA_GROUND_BOOTH_PREFIX)) return null

  const n = Number(stallNumber.slice(MELA_GROUND_BOOTH_PREFIX.length))

  return Number.isInteger(n) && n >= 1 && n <= MELA_GROUND_BOOTH_MAX ? n : null
}

/** Validates admin input (a plain "1".."75" string) and returns the formatted stall_number, or an error message. */
export function validateMelaGroundBoothNumberInput(raw: string): { ok: true; stallNumber: string } | { ok: false; error: string } {
  const n = Number(raw.trim())

  if (!Number.isInteger(n) || n < 1 || n > MELA_GROUND_BOOTH_MAX) {
    return { ok: false, error: `Booth Number must be a whole number between 1 and ${MELA_GROUND_BOOTH_MAX}.` }
  }

  return { ok: true, stallNumber: formatMelaGroundBoothNumber(n) }
}
