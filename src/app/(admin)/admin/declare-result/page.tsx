import type { Metadata } from 'next'

import { listExternalApplyCategories, listResultHistory, listResultRows } from '@/lib/allotment/declare-result'
import { requirePermission } from '@/lib/rbac/authorize'
import DeclareResultClient from '@/views/admin/declare-result/DeclareResultClient'

export const metadata: Metadata = {
  title: 'Declare Result — IGM Admin Portal'
}

export const dynamic = 'force-dynamic'

const DeclareResultPage = async () => {
  await requirePermission('allotment:perform')

  const externalCategories = await listExternalApplyCategories()

  const [draw, auction, ...externalBuckets] = await Promise.all([
    listResultRows('draw_allotment'),
    listResultRows('auction_result'),
    ...externalCategories.map(c => listResultRows('external_category_allotment', c.id))
  ])

  const tableMissing = draw.tableMissing || auction.tableMissing || externalBuckets.some(b => b.tableMissing)

  // Each tab (draw, auction, and one per external-apply category — Saras
  // Jyotisar, Mela Ground, etc.) gets its own history, not one list mixing
  // every tab together (confirmed live, 2026-11-30 — "ye to ek hi mai kar
  // diya bhai").
  const [drawHistory, auctionHistory, ...externalHistories] = tableMissing
    ? [[], [], ...externalCategories.map(() => [])]
    : await Promise.all([
        listResultHistory('draw_allotment'),
        listResultHistory('auction_result'),
        ...externalCategories.map(c => listResultHistory('external_category_allotment', c.id))
      ])

  const externalTabs = externalCategories.map((category, index) => ({
    categoryId: category.id,
    categoryName: category.name,
    pending: externalBuckets[index].pending,
    declared: externalBuckets[index].declared,
    history: externalHistories[index]
  }))

  return (
    <div className='flex flex-col gap-6'>
      <div>
        <h1 className='text-2xl font-bold tracking-tight text-[#0c2847]'>Declare Result</h1>
        <p className='text-sm text-muted-foreground'>
          Upload the booth-wise result sheet (draw/manual, an auction category&apos;s physical-auction winners, or an
          external-apply category&apos;s Google Form applicants), review who gets which booth, then declare to notify
          applicants.
        </p>
      </div>

      <DeclareResultClient
        drawPending={draw.pending}
        drawDeclared={draw.declared}
        drawHistory={drawHistory}
        auctionPending={auction.pending}
        auctionDeclared={auction.declared}
        auctionHistory={auctionHistory}
        externalTabs={externalTabs}
        tableMissing={tableMissing}
      />
    </div>
  )
}

export default DeclareResultPage
