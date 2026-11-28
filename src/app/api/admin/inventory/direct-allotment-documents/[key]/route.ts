import { NextResponse } from 'next/server'

import { query } from '@/lib/db/client'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'
import { readStoredFile } from '@/lib/uploads/storage'

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  png: 'image/png'
}

/**
 * Serves a Direct Allotment's optional supporting document (migration
 * 0098) — unlike /api/maps/[key] or /api/notification-files/[key], this is
 * NOT public: these can be ID proof/Aadhaar scans the admin uploaded, so
 * every request must carry an authenticated session with inventory:manage.
 */
export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }) {
  await requirePermission('inventory:manage')

  const { key } = await params

  if (!/^[a-f0-9-]+\.(pdf|jpg|png)$/i.test(key)) {
    return NextResponse.json({ error: 'Not found.' }, { status: 404 })
  }

  try {
    const rows = await query<Array<{ original_filename: string | null }>>(
      `SELECT original_filename FROM direct_allotment_documents WHERE file_path = ? LIMIT 1`,
      [`/api/admin/inventory/direct-allotment-documents/${key}`]
    )

    if (!rows[0]) {
      return NextResponse.json({ error: 'Not found.' }, { status: 404 })
    }

    const extension = key.split('.').pop()?.toLowerCase() ?? ''
    const mimeType = MIME_BY_EXTENSION[extension]

    if (!mimeType) {
      return NextResponse.json({ error: 'Not found.' }, { status: 404 })
    }

    const fileBuffer = await readStoredFile(`direct-allotment-documents/${key}`)
    const filename = rows[0].original_filename || key

    return new Response(new Uint8Array(fileBuffer), {
      headers: {
        'Content-Type': mimeType,
        'Content-Disposition': `inline; filename="${encodeURIComponent(filename)}"`,
        'Cache-Control': 'private, no-store'
      }
    })
  } catch (error) {
    logServerError('api.admin.inventory.direct-allotment-documents.serve', error, { key })

    return NextResponse.json({ error: 'Something went wrong.' }, { status: 500 })
  }
}
