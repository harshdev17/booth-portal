import 'server-only'

import { query } from '@/lib/db/client'
import { logServerError } from '@/lib/security/error-log'

export type SiteModeSettings = {
  comingSoonEnabled: boolean
  maintenanceMessage: string | null
  updatedAt: string | null
}

const DEFAULT_SETTINGS: SiteModeSettings = { comingSoonEnabled: false, maintenanceMessage: null, updatedAt: null }

type Row = { coming_soon_enabled: number; maintenance_message: string | null; updated_at: string }

/**
 * Admin-toggleable "public site maintenance mode" (table `site_mode_settings`,
 * migration 0023 — created for an earlier version of this feature, then left
 * unused when that version was reverted back to the COMING_SOON_MODE env var;
 * reused here rather than adding a new table). Unlike COMING_SOON_MODE (see
 * src/proxy.ts), this one is deliberately scoped to ONLY the public
 * (public)/ route group — /admin and /police keep working normally,
 * per explicit request (2026-12-29): "frontend site jo hai vo hide karke
 * ... only admin chalta rahe ga". Enforced in src/app/(public)/layout.tsx
 * via a redirect() to /coming-soon, not in proxy.ts, specifically so it
 * never needs a DB call from the Edge-incompatible middleware runtime.
 * Fails closed to OFF on any DB error — a settings-read failure must never
 * accidentally take the whole public site down.
 */
export async function getSiteModeSettings(): Promise<SiteModeSettings> {
  try {
    const rows = await query<Row[]>(
      `SELECT coming_soon_enabled, maintenance_message, updated_at FROM site_mode_settings WHERE id = 1 LIMIT 1`
    )

    const row = rows[0]

    if (!row) return DEFAULT_SETTINGS

    return {
      comingSoonEnabled: Boolean(row.coming_soon_enabled),
      maintenanceMessage: row.maintenance_message,
      updatedAt: row.updated_at
    }
  } catch (error) {
    logServerError('settings.site-mode', error)

    return DEFAULT_SETTINGS
  }
}

export async function setComingSoonEnabled(enabled: boolean, updatedByUserId: number): Promise<void> {
  await query(
    `UPDATE site_mode_settings SET coming_soon_enabled = ?, updated_by_user_id = ? WHERE id = 1`,
    [enabled ? 1 : 0, updatedByUserId]
  )
}

export async function setMaintenanceMessage(message: string | null, updatedByUserId: number): Promise<void> {
  await query(
    `UPDATE site_mode_settings SET maintenance_message = ?, updated_by_user_id = ? WHERE id = 1`,
    [message && message.trim() ? message.trim() : null, updatedByUserId]
  )
}
