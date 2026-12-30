import type { Metadata } from 'next'

import { getSiteModeSettings } from '@/lib/settings/site-mode'
import ComingSoonView from '@/views/public/coming-soon'

export const metadata: Metadata = {
  title: 'International Geeta Jayanti Mahotsav 2027'
}

// Forced dynamic — see src/app/(public)/allotment-letter/page.tsx for why a
// per-request CSP nonce is incompatible with a statically cached/prerendered
// page (it gets stuck on load with every inline script silently blocked).
export const dynamic = 'force-dynamic'

const ComingSoonPage = async () => {
  const siteMode = await getSiteModeSettings()

  return <ComingSoonView message={siteMode.maintenanceMessage} />
}

export default ComingSoonPage
