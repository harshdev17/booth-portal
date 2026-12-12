import type { Metadata } from 'next'

import { requirePermission } from '@/lib/rbac/authorize'
import { getOfflinePaymentSettings } from '@/lib/settings/offline-payment'
import OfflinePaymentSettingsClient from '@/views/admin/settings/OfflinePaymentSettingsClient'

export const metadata: Metadata = {
  title: 'Offline Payments — IGM Admin Portal'
}

const OfflinePaymentSettingsPage = async () => {
  await requirePermission('config:manage')

  const settings = await getOfflinePaymentSettings()

  return (
    <div className='flex flex-col gap-6'>
      <div>
        <h1 className='text-2xl font-bold tracking-tight text-[#0c2847]'>Offline Payments</h1>
        <p className='text-sm text-muted-foreground'>
          Controls whether offline/cash payments recorded through &quot;Mark as Paid&quot; are counted as real
          revenue across the admin panel, or kept as an internal note only.
        </p>
      </div>

      <OfflinePaymentSettingsClient countInReports={settings.countInReports} />
    </div>
  )
}

export default OfflinePaymentSettingsPage
