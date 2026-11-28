import type { Metadata } from 'next'

import { query } from '@/lib/db/client'
import { requirePermission } from '@/lib/rbac/authorize'
import ReleaseAllotmentLettersClient from '@/views/admin/settings/ReleaseAllotmentLettersClient'

export const metadata: Metadata = {
  title: 'Release Allotment Letters — IGM Admin Portal'
}

const ReleaseAllotmentLettersPage = async () => {
  await requirePermission('allotment:perform')

  const categories = await query<Array<{ id: number; name: string }>>(
    `SELECT id, name FROM categories WHERE status != 'archived' ORDER BY display_order ASC`
  )

  return (
    <div className='flex flex-col gap-6'>
      <div>
        <h1 className='text-2xl font-bold tracking-tight text-[#0c2847]'>Release Allotment Letters</h1>
        <p className='text-sm text-muted-foreground'>
          Releases the official Allotment Letter (and notifies the applicant by WhatsApp/email) for every allotted
          application that hasn&apos;t had its letter released yet — either for one category or for all of them at
          once. An application already released is never released or notified again.
        </p>
      </div>

      <ReleaseAllotmentLettersClient categories={categories} />
    </div>
  )
}

export default ReleaseAllotmentLettersPage
