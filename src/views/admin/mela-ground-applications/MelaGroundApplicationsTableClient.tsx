'use client'

import { useState } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { Building2Icon, Loader2Icon, PencilIcon, PlusIcon, Trash2Icon, TicketIcon, XCircleIcon } from 'lucide-react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { getApplicationStatusConfig } from '@/lib/applications/status-config'
import type { MelaGroundApplicationRow } from '@/app/(admin)/admin/mela-ground-applications/page'

type AddFormState = {
  applicationNumber: string
  representativeName: string
  mobileNumber: string
  email: string
  paymentAmountRupees: string
}

const EMPTY_ADD_FORM: AddFormState = {
  applicationNumber: '',
  representativeName: '',
  mobileNumber: '',
  email: '',
  paymentAmountRupees: ''
}

type EditFormState = {
  applicationNumber: string
  representativeName: string
  mobileNumber: string
  email: string
  boothNumber: string
}

/** Strips the "MG-" prefix for display/editing — e.g. "MG-47" -> "47". Returns '' for an unassigned (TBA-...) or missing stall. */
function toBoothNumberInput(stallNumber: string | null): string {
  if (!stallNumber || !stallNumber.startsWith('MG-')) return ''

  return stallNumber.slice(3)
}

/**
 * Add / Edit / Delete / Cancel + bulk selection for the Mela Ground
 * Applications page — per explicit request, 2026-12-04. Category is fixed
 * (passed in as categoryId, no selector) since this page is dedicated to
 * Mela Ground alone. Mutations call router.refresh() instead of patching
 * local state — this table is server-paginated/filtered, so re-fetching
 * from the server keeps it correct with whatever filters are currently
 * applied.
 */
const MelaGroundApplicationsTableClient = ({
  rows,
  categoryId
}: {
  rows: MelaGroundApplicationRow[]
  categoryId: number | null
}) => {
  const router = useRouter()

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [addOpen, setAddOpen] = useState(false)
  const [addForm, setAddForm] = useState<AddFormState>(EMPTY_ADD_FORM)
  const [addSubmitting, setAddSubmitting] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)

  const [editingRow, setEditingRow] = useState<MelaGroundApplicationRow | null>(null)

  const [editForm, setEditForm] = useState<EditFormState>({
    applicationNumber: '',
    representativeName: '',
    mobileNumber: '',
    email: '',
    boothNumber: ''
  })

  const [assigningBoothNumbers, setAssigningBoothNumbers] = useState(false)
  const [assignBoothNumbersMessage, setAssignBoothNumbersMessage] = useState<string | null>(null)
  const [editSubmitting, setEditSubmitting] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkError, setBulkError] = useState<string | null>(null)

  const toggleOne = (id: number, checked: boolean) => {
    setSelectedIds(prev => {
      const next = new Set(prev)

      if (checked) next.add(id)
      else next.delete(id)

      return next
    })
  }

  const toggleAll = (checked: boolean) => {
    setSelectedIds(checked ? new Set(rows.map(r => r.id)) : new Set())
  }

  const handleAdd = async () => {
    if (categoryId === null) {
      setAddError('Mela Ground category could not be resolved — cannot create an application.')

      return
    }

    setAddSubmitting(true)
    setAddError(null)

    try {
      const response = await fetch('/api/admin/mela-ground-applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          categoryId,
          applicationNumber: addForm.applicationNumber.trim(),
          representativeName: addForm.representativeName.trim(),
          mobileNumber: addForm.mobileNumber.trim(),
          email: addForm.email.trim(),
          paymentAmountRupees: addForm.paymentAmountRupees.trim() === '' ? null : Number(addForm.paymentAmountRupees)
        })
      })

      const body = await response.json()

      if (!response.ok) {
        setAddError(body.error ?? 'Could not create this application.')

        return
      }

      setAddOpen(false)
      setAddForm(EMPTY_ADD_FORM)
      router.refresh()
    } catch {
      setAddError('Could not reach the server.')
    } finally {
      setAddSubmitting(false)
    }
  }

  const openEdit = (row: MelaGroundApplicationRow) => {
    setEditError(null)
    setEditingRow(row)
    setEditForm({
      applicationNumber: row.application_number,
      representativeName: row.representative_name,
      mobileNumber: row.mobile_number,
      email: row.email,
      boothNumber: toBoothNumberInput(row.stall_number)
    })
  }

  const handleEdit = async () => {
    if (!editingRow) return

    setEditSubmitting(true)
    setEditError(null)

    try {
      const response = await fetch(`/api/admin/mela-ground-applications/${editingRow.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationNumber: editForm.applicationNumber.trim(),
          representativeName: editForm.representativeName.trim(),
          mobileNumber: editForm.mobileNumber.trim(),
          email: editForm.email.trim(),
          boothNumber: editForm.boothNumber.trim()
        })
      })

      const body = await response.json()

      if (!response.ok) {
        setEditError(body.error ?? 'Could not update this application.')

        return
      }

      setEditingRow(null)
      router.refresh()
    } catch {
      setEditError('Could not reach the server.')
    } finally {
      setEditSubmitting(false)
    }
  }

  const cancelOne = async (row: MelaGroundApplicationRow) => {
    if (!confirm(`Cancel the allotment for ${row.application_number}?`)) return

    await fetch(`/api/admin/applications/${row.id}/cancel-allotment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Cancelled from Mela Ground Applications page' })
    })

    router.refresh()
  }

  const deleteOne = async (row: MelaGroundApplicationRow) => {
    if (!confirm(`Delete ${row.application_number} permanently? This cannot be undone.`)) return

    const response = await fetch(`/api/admin/mela-ground-applications/${row.id}`, { method: 'DELETE' })
    const body = await response.json()

    if (!response.ok) {
      alert(body.error ?? 'Could not delete this application.')

      return
    }

    router.refresh()
  }

  const bulkCancel = async () => {
    if (!confirm(`Cancel the allotment for ${selectedIds.size} selected application(s)?`)) return

    setBulkBusy(true)
    setBulkError(null)

    try {
      await Promise.all(
        Array.from(selectedIds).map(id =>
          fetch(`/api/admin/applications/${id}/cancel-allotment`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason: 'Bulk cancelled from Mela Ground Applications page' })
          })
        )
      )

      setSelectedIds(new Set())
      router.refresh()
    } catch {
      setBulkError('Could not reach the server for one or more cancellations.')
    } finally {
      setBulkBusy(false)
    }
  }

  const bulkDelete = async () => {
    if (!confirm(`Delete ${selectedIds.size} selected application(s) permanently? This cannot be undone.`)) return

    setBulkBusy(true)
    setBulkError(null)

    try {
      const results = await Promise.all(
        Array.from(selectedIds).map(async id => {
          const response = await fetch(`/api/admin/mela-ground-applications/${id}`, { method: 'DELETE' })

          return response.ok
        })
      )

      if (results.some(ok => !ok)) {
        setBulkError('Some applications could not be deleted (likely already paid — use Cancel for those instead).')
      }

      setSelectedIds(new Set())
      router.refresh()
    } catch {
      setBulkError('Could not reach the server for one or more deletions.')
    } finally {
      setBulkBusy(false)
    }
  }

  const assignBoothNumbers = async () => {
    setAssigningBoothNumbers(true)
    setAssignBoothNumbersMessage(null)

    try {
      const response = await fetch('/api/admin/mela-ground-applications/assign-booth-numbers', { method: 'POST' })
      const body = await response.json()

      if (!response.ok) {
        setAssignBoothNumbersMessage(body.error ?? 'Could not assign booth numbers.')

        return
      }

      setAssignBoothNumbersMessage(body.message)
      router.refresh()
    } catch {
      setAssignBoothNumbersMessage('Could not reach the server.')
    } finally {
      setAssigningBoothNumbers(false)
    }
  }

  return (
    <>
      <CardContent className='p-0'>
        <div className='flex flex-wrap items-center gap-2 p-4 border-b'>
          <Button type='button' size='sm' onClick={() => setAddOpen(true)} disabled={categoryId === null}>
            <PlusIcon className='size-4' />
            Add
          </Button>

          <Button
            type='button'
            size='sm'
            variant='outline'
            onClick={assignBoothNumbers}
            disabled={assigningBoothNumbers || categoryId === null}
            title='Numbers Allotted applications first, then Payment Required, 1-75'
          >
            {assigningBoothNumbers ? <Loader2Icon className='size-4 animate-spin' /> : <TicketIcon className='size-4' />}
            Assign Booth Numbers
          </Button>

          {selectedIds.size > 0 && (
            <>
              <Button type='button' size='sm' variant='outline' disabled={bulkBusy} onClick={bulkCancel}>
                {bulkBusy && <Loader2Icon className='size-4 animate-spin' />}
                Cancel Selected ({selectedIds.size})
              </Button>
              <Button type='button' size='sm' variant='destructive' disabled={bulkBusy} onClick={bulkDelete}>
                {bulkBusy && <Loader2Icon className='size-4 animate-spin' />}
                Delete Selected ({selectedIds.size})
              </Button>
            </>
          )}
        </div>

        {bulkError && (
          <Alert variant='destructive' className='m-4 mt-0'>
            <AlertDescription>{bulkError}</AlertDescription>
          </Alert>
        )}

        {assignBoothNumbersMessage && (
          <Alert className='m-4 mt-0'>
            <AlertDescription>{assignBoothNumbersMessage}</AlertDescription>
          </Alert>
        )}

        {rows.length === 0 ? (
          <div className='py-12 text-center'>
            <Building2Icon className='mx-auto size-10 text-muted-foreground/50 mb-2' />
            <p className='text-sm font-semibold text-muted-foreground'>No applications found.</p>
          </div>
        ) : (
          <div className='overflow-x-auto'>
            <table className='w-full text-left text-sm'>
              <thead className='border-b bg-muted/20 text-xs font-bold text-muted-foreground uppercase'>
                <tr>
                  <th className='w-10 py-3 px-4'>
                    <Checkbox
                      checked={selectedIds.size > 0 && selectedIds.size === rows.length}
                      onCheckedChange={checked => toggleAll(Boolean(checked))}
                    />
                  </th>
                  <th className='py-3 px-4'>Application No.</th>
                  <th className='py-3 px-4'>Applicant</th>
                  <th className='py-3 px-4'>Contact</th>
                  <th className='py-3 px-4'>Booth No.</th>
                  <th className='py-3 px-4'>Status</th>
                  <th className='py-3 px-4'>Payment</th>
                  <th className='py-3 px-4'>Created</th>
                  <th className='py-3 px-4 text-right'>Actions</th>
                </tr>
              </thead>
              <tbody className='divide-y'>
                {rows.map(row => {
                  const statusCfg = getApplicationStatusConfig(row.status)
                  const amountRupees = row.payment_amount_paise !== null ? (row.payment_amount_paise / 100).toLocaleString('en-IN') : null

                  return (
                    <tr key={row.id} className='hover:bg-muted/30 transition'>
                      <td className='py-3.5 px-4'>
                        <Checkbox checked={selectedIds.has(row.id)} onCheckedChange={checked => toggleOne(row.id, Boolean(checked))} />
                      </td>
                      <td className='py-3.5 px-4 font-mono text-xs font-semibold'>
                        <Link href={`/admin/applications/${row.encoded_id}`} className='hover:underline'>
                          {row.application_number}
                        </Link>
                      </td>
                      <td className='py-3.5 px-4 font-semibold text-[#0c2847]'>{row.representative_name}</td>
                      <td className='py-3.5 px-4 text-xs space-y-0.5'>
                        <p className='font-mono font-medium text-slate-800'>{row.mobile_number}</p>
                        <p className='text-muted-foreground truncate max-w-[180px]'>{row.email}</p>
                      </td>
                      <td className='py-3.5 px-4 font-mono text-sm font-bold text-[#0c2847]'>
                        {row.stall_number?.startsWith('MG-') ? row.stall_number.slice(3) : '—'}
                      </td>
                      <td className='py-3.5 px-4'>
                        <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${statusCfg.color}`}>
                          {statusCfg.label}
                        </span>
                      </td>
                      <td className='py-3.5 px-4 text-xs'>
                        {amountRupees !== null ? `₹${amountRupees}` : '—'}
                        {row.payment_status && <span className='block text-muted-foreground'>{row.payment_status}</span>}
                      </td>
                      <td className='py-3.5 px-4 text-xs text-muted-foreground'>{new Date(row.created_at).toLocaleDateString('en-IN')}</td>
                      <td className='py-3.5 px-4'>
                        <div className='flex items-center justify-end gap-1'>
                          <Button type='button' size='icon' variant='ghost' title='Edit' onClick={() => openEdit(row)}>
                            <PencilIcon className='size-4' />
                          </Button>
                          <Button type='button' size='icon' variant='ghost' title='Cancel allotment' onClick={() => cancelOne(row)}>
                            <XCircleIcon className='size-4 text-amber-600' />
                          </Button>
                          <Button type='button' size='icon' variant='ghost' title='Delete' onClick={() => deleteOne(row)}>
                            <Trash2Icon className='size-4 text-destructive' />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>

      <Dialog open={addOpen} onOpenChange={open => !addSubmitting && setAddOpen(open)}>
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>Add Application</DialogTitle>
            <DialogDescription>
              Creates a new Mela Ground application and starts payment collection — same as a 1-row Declare Result upload. Booth
              number is assigned manually later via Inventory.
            </DialogDescription>
          </DialogHeader>

          <div className='grid gap-3'>
            <Field>
              <FieldLabel>Application Number</FieldLabel>
              <Input
                placeholder='e.g. IGM-2026-123456'
                value={addForm.applicationNumber}
                onChange={e => setAddForm(prev => ({ ...prev, applicationNumber: e.target.value }))}
              />
            </Field>

            <Field>
              <FieldLabel>Representative Name</FieldLabel>
              <Input
                value={addForm.representativeName}
                onChange={e => setAddForm(prev => ({ ...prev, representativeName: e.target.value }))}
              />
            </Field>

            <Field>
              <FieldLabel>Mobile Number</FieldLabel>
              <Input value={addForm.mobileNumber} onChange={e => setAddForm(prev => ({ ...prev, mobileNumber: e.target.value }))} />
            </Field>

            <Field>
              <FieldLabel>Email</FieldLabel>
              <Input value={addForm.email} onChange={e => setAddForm(prev => ({ ...prev, email: e.target.value }))} />
            </Field>

            <Field>
              <FieldLabel>Payment Amount (optional)</FieldLabel>
              <Input
                type='number'
                placeholder='Leave blank for ₹15,000'
                value={addForm.paymentAmountRupees}
                onChange={e => setAddForm(prev => ({ ...prev, paymentAmountRupees: e.target.value }))}
              />
            </Field>

            {addError && (
              <Alert variant='destructive'>
                <AlertDescription>{addError}</AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter>
            <Button type='button' variant='outline' onClick={() => setAddOpen(false)} disabled={addSubmitting}>
              Cancel
            </Button>
            <Button type='button' onClick={handleAdd} disabled={addSubmitting}>
              {addSubmitting && <Loader2Icon className='size-4 animate-spin' />}
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={editingRow !== null} onOpenChange={open => !editSubmitting && !open && setEditingRow(null)}>
        <DialogContent className='sm:max-w-md'>
          <DialogHeader>
            <DialogTitle>Edit Application</DialogTitle>
            <DialogDescription>Updates the applicant&apos;s own detail — not the payment amount already set.</DialogDescription>
          </DialogHeader>

          <div className='grid gap-3'>
            <Field>
              <FieldLabel>Application Number</FieldLabel>
              <Input
                placeholder='e.g. IGM-2026-123456'
                value={editForm.applicationNumber}
                onChange={e => setEditForm(prev => ({ ...prev, applicationNumber: e.target.value }))}
              />
            </Field>

            <Field>
              <FieldLabel>Representative Name</FieldLabel>
              <Input
                value={editForm.representativeName}
                onChange={e => setEditForm(prev => ({ ...prev, representativeName: e.target.value }))}
              />
            </Field>

            <Field>
              <FieldLabel>Mobile Number</FieldLabel>
              <Input value={editForm.mobileNumber} onChange={e => setEditForm(prev => ({ ...prev, mobileNumber: e.target.value }))} />
            </Field>

            <Field>
              <FieldLabel>Email</FieldLabel>
              <Input value={editForm.email} onChange={e => setEditForm(prev => ({ ...prev, email: e.target.value }))} />
            </Field>

            <Field>
              <FieldLabel>Booth Number (1–75, optional)</FieldLabel>
              <Input
                type='number'
                min={1}
                max={75}
                placeholder='Leave blank to keep unassigned'
                value={editForm.boothNumber}
                onChange={e => setEditForm(prev => ({ ...prev, boothNumber: e.target.value }))}
              />
            </Field>

            {editError && (
              <Alert variant='destructive'>
                <AlertDescription>{editError}</AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter>
            <Button type='button' variant='outline' onClick={() => setEditingRow(null)} disabled={editSubmitting}>
              Cancel
            </Button>
            <Button type='button' onClick={handleEdit} disabled={editSubmitting}>
              {editSubmitting && <Loader2Icon className='size-4 animate-spin' />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export default MelaGroundApplicationsTableClient
