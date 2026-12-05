import { NextResponse } from 'next/server'

import { logAudit } from '@/lib/audit/log'
import { query } from '@/lib/db/client'
import { requirePermission } from '@/lib/rbac/authorize'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission('allotment:perform')
  const { id } = await params
  const categoryId = Number(id)

  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    return NextResponse.json({ error: 'Invalid category ID.' }, { status: 400 })
  }

  const body = (await request.json().catch(() => null)) as { deadlineAt?: string | null } | null
  const rawDeadline = typeof body?.deadlineAt === 'string' ? body.deadlineAt.trim() : ''
  const deadlineValue = rawDeadline ? rawDeadline.replace('T', ' ').slice(0, 19) : null

  await query(`UPDATE categories SET allotment_payment_deadline_at = ? WHERE id = ?`, [deadlineValue, categoryId])

  await logAudit({
    actorUserId: session.userId,
    actorRoleKey: null,
    action: 'category.payment_deadline_updated',
    module: 'settings',
    entityType: 'category',
    entityId: String(categoryId),
    newValue: { allotment_payment_deadline_at: deadlineValue }
  })

  return NextResponse.json({ success: true, deadlineAt: deadlineValue })
}
