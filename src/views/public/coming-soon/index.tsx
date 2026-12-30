/**
 * Shown to every visitor instead of the public site, in two cases: (1)
 * COMING_SOON_MODE is on (src/proxy.ts redirects every non-admin, non-API
 * route here, no exceptions), or (2) Public Site Maintenance Mode is on
 * (src/app/(public)/layout.tsx redirects here, admin/police unaffected —
 * see src/lib/settings/site-mode.ts). Lives at src/app/coming-soon
 * (deliberately OUTSIDE the (public) route group, so case 2's redirect
 * can't loop into itself).
 *
 * Deliberately blank — nothing rendered at all — per explicit client
 * request (2026-12-30): "blank page hi rahe ... kal ko jo chahiye vo add
 * kar denge" (blank for now; whatever text/design is wanted later gets
 * added here directly as a plain code change, no DB/migration involved).
 */
const ComingSoonView = () => <div className='min-h-screen bg-[#fdf8ef]' />

export default ComingSoonView
