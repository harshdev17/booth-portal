import { randomUUID } from 'node:crypto'

import { NextResponse } from 'next/server'

import { logAudit } from '@/lib/audit/log'
import { query } from '@/lib/db/client'
import { requirePermission } from '@/lib/rbac/authorize'
import { logServerError } from '@/lib/security/error-log'
import { decodeId } from '@/lib/security/opaque-id'
import { detectFileType } from '@/lib/uploads/file-signature'
import { storeFile } from '@/lib/uploads/storage'

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024 // 15 MB

const EXTENSION_BY_DETECTED_TYPE: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png'
}

/**
 * Admin: upload one optional supporting document for a Direct Allotment
 * made under a custom/draft category (migration 0098) — see the "Add
 * Booth/Stall" dialog's Direct Allotment section (InventoryTable.tsx), which
 * calls this once per attached file right after the stall/allotment is
 * created. Never public — served back only through
 * /api/admin/inventory/direct-allotment-documents/[key], gated the same way.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requirePermission('inventory:manage')

    const { id } = await params
    const directAllotmentId = decodeId(id) ?? (Number.isInteger(Number(id)) && Number(id) > 0 ? Number(id) : null)

    if (directAllotmentId === null) {
      return NextResponse.json({ error: 'Invalid direct allotment.' }, { status: 400 })
    }

    const allotmentRows = await query<Array<{ id: number }>>(`SELECT id FROM direct_allotments WHERE id = ? LIMIT 1`, [
      directAllotmentId
    ])

    if (!allotmentRows[0]) {
      return NextResponse.json({ error: 'Direct allotment not found.' }, { status: 404 })
    }

    const formData = await request.formData().catch(() => null)
    const file = formData?.get('file')

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: 'No file was uploaded.' }, { status: 400 })
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ error: 'File is too large (max 15 MB).' }, { status: 400 })
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    const detectedType = detectFileType(buffer)
    const typeInfo = detectedType ? EXTENSION_BY_DETECTED_TYPE[detectedType] : undefined

    if (!typeInfo) {
      return NextResponse.json({ error: 'Only PDF, JPG, or PNG files are accepted.' }, { status: 400 })
    }

    const filename = `${randomUUID()}.${typeInfo}`

    await storeFile(`direct-allotment-documents/${filename}`, buffer)

    const filePath = `/api/admin/inventory/direct-allotment-documents/${filename}`

    const result = await query<{ insertId: number }>(
      `INSERT INTO direct_allotment_documents (direct_allotment_id, file_path, original_filename, mime_type, uploaded_by_user_id)
       VALUES (?, ?, ?, ?, ?)`,
      [directAllotmentId, filePath, file.name || null, detectedType, session.userId]
    )

    await logAudit({
      actorUserId: session.userId,
      actorRoleKey: session.role.key,
      action: 'direct_allotment.document_uploaded',
      module: 'inventory',
      entityType: 'direct_allotment',
      entityId: String(directAllotmentId),
      newValue: { filePath, originalFilename: file.name }
    })

    return NextResponse.json({ success: true, id: result.insertId, filePath })
  } catch (error) {
    logServerError('api.admin.inventory.direct-allotments.documents', error)

    return NextResponse.json({ error: 'Failed to upload the document.' }, { status: 500 })
  }
}
