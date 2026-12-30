-- Admin-editable message shown on the /coming-soon page (reached either via
-- Public Site Maintenance Mode or the separate COMING_SOON_MODE env-var
-- lockdown). NULL/blank renders a truly blank page — per explicit client
-- request, 2026-12-30: "blank page hi rahe ... kal ko jo chahiye vo add kar
-- denge" (blank for now, they'll add real wording themselves later via the
-- admin settings page, no code change needed).
ALTER TABLE site_mode_settings
  ADD COLUMN maintenance_message TEXT NULL AFTER coming_soon_enabled;
