import type { ReactNode } from 'react'

/**
 * Deliberately OUTSIDE the (public) route group — that group's own
 * layout.tsx redirects here whenever Public Site Maintenance Mode is on
 * (see src/lib/settings/site-mode.ts), and wrapping this page in that same
 * layout would redirect it to itself in an infinite loop. Intentionally
 * bare — ComingSoonView renders either nothing (blank page) or a single
 * plain-text admin message, needing none of the public site's chrome,
 * language switcher, or contact-settings context.
 */
const ComingSoonLayout = ({ children }: { children: ReactNode }) => children

export default ComingSoonLayout
