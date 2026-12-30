/**
 * Shown to every visitor instead of the public site, in two cases: (1)
 * COMING_SOON_MODE is on (src/proxy.ts redirects every non-admin, non-API
 * route here, no exceptions), or (2) Public Site Maintenance Mode is on
 * (src/app/(public)/layout.tsx redirects here, admin/police unaffected —
 * see src/lib/settings/site-mode.ts). A standalone page, not wrapped in
 * PublicHeader/PublicFooter, since their nav links would just bounce back
 * to this same page — lives at src/app/coming-soon (deliberately OUTSIDE
 * the (public) route group, so case 2's redirect can't loop into itself),
 * with its own minimal layout providing just the language + contact-
 * settings context this page actually uses.
 *
 * `message` is the admin-editable `site_mode_settings.maintenance_message`
 * (Settings → Coming Soon Mode). Left blank/null, this renders a
 * deliberately BLANK page — no logo, no text, nothing — per explicit
 * client request (2026-12-30): "blank page hi rahe ... kal ko jo chahiye vo
 * add kar denge" (they'll type their own wording in later via the admin
 * page, no code change needed either way).
 */
const ComingSoonView = ({ message }: { message: string | null }) => {
  if (!message) {
    return <div className='min-h-screen bg-[#fdf8ef]' />
  }

  return (
    <div className='flex min-h-screen flex-col items-center justify-center bg-[#fdf8ef] px-4 py-16 text-center sm:px-6'>
      <p className='max-w-xl text-sm leading-relaxed whitespace-pre-line text-[var(--kdb-text)] sm:text-base'>{message}</p>
    </div>
  )
}

export default ComingSoonView
