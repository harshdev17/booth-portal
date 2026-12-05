'use client'

import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { DownloadIcon, Loader2Icon } from 'lucide-react'

import { Button } from '@/components/ui/button'

export default function PoliceExportButton() {
  const searchParams = useSearchParams()
  const [isExporting, setIsExporting] = useState(false)

  const handleExport = async () => {
    if (isExporting) return
    setIsExporting(true)

    try {
      const params = new URLSearchParams()
      const q = searchParams.get('q')
      const category = searchParams.get('category')
      if (q) params.set('q', q)
      if (category) params.set('category', category)

      const qs = params.toString()
      const url = qs ? `/api/police/export?${qs}` : '/api/police/export'

      const response = await fetch(url)
      if (!response.ok) {
        throw new Error('Export failed')
      }

      const blob = await response.blob()
      const downloadUrl = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = downloadUrl
      a.download = `police-allotted-stalls-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.URL.revokeObjectURL(downloadUrl)
    } catch {
      alert('Failed to export data. Please try again.')
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <Button
      type='button'
      variant='outline'
      onClick={handleExport}
      disabled={isExporting}
      className='shrink-0 gap-2 border-[#0c2847]/20 text-[#0c2847] hover:bg-[#0c2847]/5'
    >
      {isExporting ? <Loader2Icon className='size-4 animate-spin' /> : <DownloadIcon className='size-4' />}
      {isExporting ? 'Exporting...' : 'Export CSV'}
    </Button>
  )
}
