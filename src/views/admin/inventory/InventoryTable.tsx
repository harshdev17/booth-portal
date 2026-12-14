'use client'

import { useMemo, useState } from 'react'

import Link from 'next/link'

import {
  AlertTriangleIcon,
  ArrowDownIcon,
  ArrowLeftRightIcon,
  ArrowUpIcon,
  ArrowUpDownIcon,
  BanIcon,
  BellRingIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  DownloadIcon,
  FileTextIcon,
  HistoryIcon,
  InfoIcon,
  Loader2Icon,
  PencilIcon,
  PlusIcon,
  PrinterIcon,
  StoreIcon,
  Trash2Icon,
  UploadIcon,
  UserPlusIcon,
  XIcon
} from 'lucide-react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Field, FieldLabel } from '@/components/ui/field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toCsvField, toCsvTextField } from '@/lib/export/csv'
import { getPhysicalBoothCount } from '@/lib/inventory/stall-range'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'

export type ShopUnitRowData = {
  id: string // opaque-encoded id, for API calls
  stallNumber: string
  shopType: 'single' | 'double'
  categoryName: string

  // false for a category that was auto-created on the fly (status='draft',
  // never shown on the home page / appliable-to) — used to hide "Available"
  // from this row's Status dropdown, since such a category's stalls are for
  // direct allotment only by definition (see the 2026-10-28 changelog entry).
  categoryIsPublic?: boolean

  /** This stall's category's selection_method — drives which payment column(s) the CSV export shows when filtered to one category. */
  categorySelectionMethod?: string
  direction: string | null
  emdAmountPaise: number | null
  status:
    | 'available'
    | 'reserved'
    | 'reserved_for_direct_allotment'
    | 'reserved_for_kdb'
    | 'reserved_general'
    | 'allotted'
    | 'cancelled'
    | 'rejected'
  applicationNumber: string | null
  applicationId: number | null
  applicationEncodedId?: string | null
  isDirectAllotment?: boolean
  paymentStatus?: string | null
  paymentAmountPaise?: number | null

  /** Completion date of the pay_now/auction_final payment (or the direct-allotment record's own date) shown in "Stall Amount" — CSV export's "Payment Date" column. */
  paymentDate?: string | null

  /** Latest successful payment amount for this application, per purpose — independent of paymentAmountPaise. Used only by the CSV export's category-specific payment columns. */
  allotmentPaymentPaise?: number | null
  auctionParticipationPaymentPaise?: number | null
  auctionFinalPaymentPaise?: number | null
  isCancelled?: boolean
  cancelReason?: string | null
  allotmentPaymentDeadlineAt?: string | null
  isPaymentOverdue?: boolean
  /** Admin deliberately recorded no payment row for this allotment — show "Payment in Bank" instead of "Free Allotment" (migration 0105). */
  allottedNoPaymentRecorded?: boolean
  allotteeOrganisationName?: string | null
  allotteeRepresentativeName?: string | null
  allotteeFatherName?: string | null
  allotteeMobileNumber?: string | null
  allotteeEmail?: string | null
  allotteeAddress?: string | null
  allotteeAadhaarLast4?: string | null
  allotteeWorkPurpose?: string | null
  allotteeState?: string | null
  allotteeDistrict?: string | null

  /** Category-specific "describe your work/product" value — same as the allotment letter shows, see category-work-description.ts. */
  allotteeWorkCategory?: string | null
  createdAt: string
}

const STATUS_CONFIG: Record<ShopUnitRowData['status'], { label: string; color: string }> = {
  available: { label: 'Available', color: 'bg-emerald-100 text-emerald-800' },
  reserved: { label: 'Reserved for Payment', color: 'bg-amber-100 text-amber-800' },
  reserved_for_direct_allotment: { label: 'Reserved for Direct Allotment', color: 'bg-indigo-100 text-indigo-800' },
  reserved_for_kdb: { label: 'Reserved for KDB', color: 'bg-slate-200 text-slate-800' },
  reserved_general: { label: 'Reserved', color: 'bg-cyan-100 text-cyan-800' },
  allotted: { label: 'Allotted', color: 'bg-purple-100 text-purple-800' },
  cancelled: { label: 'Cancelled', color: 'bg-red-100 text-red-800' },
  rejected: { label: 'Rejected', color: 'bg-rose-100 text-rose-800' }
}

type StallCategoryTab =
  | 'all'
  | 'available'
  | 'allotted'
  | 'reserved'
  | 'reserved_kdb'
  | 'reserved_general'
  | 'public'
  | 'direct'
  | 'cancelled'

const ALL = '__all__'
const DEFAULT_PAGE_SIZE = 25
const PAGE_SIZE_OPTIONS = [25, 50, 100] as const

type StallFormState = {
  stallNumber: string
  shopType: 'single' | 'double' | ''
  categoryName: string
  categoryMode: 'existing' | 'new'
  newCategoryName: string
  newCategoryFee: string
  direction: string
  emdAmount: string
  status: ShopUnitRowData['status']
  isDirectAllotment: boolean
  allotteeName: string
  fatherName: string
  aadhaarNumber: string
  address: string
  mobileNumber: string
  email: string
  workPurpose: string
  notes: string
  sendNotification: boolean
}

const EMPTY_FORM: StallFormState = {
  stallNumber: '',
  shopType: '',
  categoryName: '',
  categoryMode: 'existing',
  newCategoryName: '',
  newCategoryFee: '',
  direction: '',
  emdAmount: '',
  status: 'available',
  isDirectAllotment: false,
  allotteeName: '',
  fatherName: '',
  aadhaarNumber: '',
  address: '',
  mobileNumber: '',
  email: '',
  workPurpose: '',
  notes: '',
  sendNotification: true
}

type AddStallFormState = {
  stallNumber: string
  shopType: 'single' | 'double' | ''
  categoryMode: 'existing' | 'new'
  categoryName: string
  newCategoryName: string
  newCategoryFee: string
  emdAmount: string
  direction: string
  isDirectAllotment: boolean
  status: 'available' | 'reserved_for_direct_allotment' | 'reserved_for_kdb' | 'reserved_general'
  allotteeName: string
  fatherName: string
  aadhaarNumber: string
  address: string
  mobileNumber: string
  email: string
  workPurpose: string
  notes: string
  sendNotification: boolean
}

const EMPTY_ADD_FORM: AddStallFormState = {
  stallNumber: '',
  shopType: '',
  categoryMode: 'existing',
  categoryName: '',
  newCategoryName: '',
  newCategoryFee: '',
  emdAmount: '',
  direction: '',
  isDirectAllotment: false,
  status: 'available',
  allotteeName: '',
  fatherName: '',
  aadhaarNumber: '',
  address: '',
  mobileNumber: '',
  email: '',
  workPurpose: '',
  notes: '',
  sendNotification: true
}

// Status is only ever shown/settable while editing an existing unit — a
// brand-new stall always starts 'available' (see the create API route) and
// 'allotted' is never admin-settable here, same reasoning as the DELETE
// guard above: that transition belongs to the Allotment module. 'cancelled'
// was dropped from this editable set per explicit request ("cancelled ki
// need nahi hai, bas 2 hi rakho"). Plain 'reserved' is ALSO excluded here
// (2026-10-28) — it means "payment pending on a real application" and must
// only ever be set by that actual payment flow (direct-allot route,
// draw-service), never picked by hand with no application behind it, which
// is exactly the bug this exclusion fixes: an admin had manually set a
// stall to 'reserved' via this dropdown with no application/direct_allotment
// row at all, leaving it stuck with no way to cancel (no allottee to
// cancel) and no way back to Available. 'reserved_for_direct_allotment' is
// the correct manual hold status for that use case instead.
const EDITABLE_EDIT_STATUSES: Array<ShopUnitRowData['status']> = [
  'available',
  'reserved_for_direct_allotment',
  'reserved_for_kdb',
  'reserved_general',
  'rejected'
]

function resolveCategoryFeeRupees(
  fees: Record<string, { allotmentAmountPaise: number | null; allotmentAmountSinglePaise: number | null; allotmentAmountDoublePaise: number | null }>,
  categoryName: string,
  shopType: 'single' | 'double' | ''
): string {
  const fee = fees[categoryName]

  if (!fee) return ''

  const paise =
    shopType === 'single'
      ? fee.allotmentAmountSinglePaise ?? fee.allotmentAmountPaise
      : shopType === 'double'
        ? fee.allotmentAmountDoublePaise ?? fee.allotmentAmountPaise
        : fee.allotmentAmountPaise

  if (paise === null || paise === undefined) return ''

  return String(Math.round(paise / 100))
}

/**
 * Owns the shop-unit row list client-side so delete (single or bulk)
 * removes rows from local state immediately instead of calling
 * router.refresh(), which was the real cost behind "delete is very slow"
 * (reported live) — refresh() re-ran every query the whole Inventory page
 * needs (~800ms on this remote DB) on top of the delete request itself. The
 * server is still the source of truth: on any delete failure, nothing is
 * removed locally and the real error is shown.
 */
const InventoryTable = ({
  initialRows,
  canManage,
  canSendReminder = false,
  categoryNames,
  categoryFeesByName = {},
  draftCategoryNames = [],
  directions,
  simplifiedTabs = false
}: {
  initialRows: ShopUnitRowData[]
  canManage: boolean

  /**
   * Gates the bulk "Send Payment Reminder" button on selected stalls'
   * applicants — moved here from the Applications list per explicit request
   * (2026-11-25): "ye reminder waala bulk option all applications mai ni
   * chahiye, inventory mai aayega" (an inventory-first admin wants to pick
   * stalls with pending fees and remind their applicants directly, rather
   * than hunting for the same applications on a separate list). Separate
   * from `canManage` (inventory:manage) since reminders are gated on the
   * existing payment:reminder permission, same as the Applications list's
   * removed version of this button.
   */
  canSendReminder?: boolean
  categoryNames: string[]

  /**
   * Each existing category's own configured fee, keyed by name — lets the
   * Add/Edit Stall dialogs auto-fill the Stall Amount field from the
   * category's real fee the moment a category is picked, instead of always
   * starting blank/0 with no indication of what it should be (same silent-
   * free-allotment risk already fixed for Direct Allotment's own form;
   * confirmed live, 2026-12-13, for Inventory's Add/Edit dialogs too). The
   * field stays fully editable — this is a per-stall override
   * (`shop_units.emd_amount_paise`), not a rename of the category's own fee.
   */
  categoryFeesByName?: Record<
    string,
    { allotmentAmountPaise: number | null; allotmentAmountSinglePaise: number | null; allotmentAmountDoublePaise: number | null }
  >

  /**
   * Names of categories with status='draft' — auto-created on the fly from
   * this same dialog, never given a real public apply form (see the
   * categoryIsPublic comment on ShopUnitRowData above). Direct Allotment's
   * optional supporting-document uploads only make sense for this case per
   * explicit request (2026-11-28): "ye only un cat ke liye jo custom rahe,
   * jinka koi form nahi banaya tha humne" — a category with a real apply
   * form already collects its own category-specific documents through the
   * normal application_documents flow, so this is additive only for the
   * ad-hoc case that has nothing.
   */
  draftCategoryNames?: string[]
  directions: string[]

  /**
   * Police portal only (per explicit request, 2026-11-03: "bas Allotted
   * aur Free bas itna hi") — collapses the 6-tab admin view (All,
   * Available, Allotted by Draw, Public/Draw Stalls, Direct Allotment,
   * Cancelled) down to 3 (All, Allotted, Available), with "Allotted"
   * combining both draw and direct allotments — police only needs to know
   * whether a stall is occupied, not by which allotment method.
   */
  simplifiedTabs?: boolean
}) => {
  const [rows, setRows] = useState(initialRows)
  const [availableCategories, setAvailableCategories] = useState<string[]>(categoryNames)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [deletingSingle, setDeletingSingle] = useState<ShopUnitRowData | null>(null)
  const [bulkDialogOpen, setBulkDialogOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [bulkStatus, setBulkStatus] = useState<ShopUnitRowData['status']>('available')
  const [isBulkUpdatingStatus, setIsBulkUpdatingStatus] = useState(false)
  const [bulkStatusError, setBulkStatusError] = useState<string | null>(null)

  const [search, setSearch] = useState('')
  const [stallCategoryTab, setStallCategoryTab] = useState<StallCategoryTab>('all')
  const [categoryFilter, setCategoryFilter] = useState(ALL)
  const [statusFilter, setStatusFilter] = useState(ALL)
  const [typeFilter, setTypeFilter] = useState(ALL)
  const [directionFilter, setDirectionFilter] = useState(ALL)
  const [feesPaidOnly, setFeesPaidOnly] = useState(false)

  type SortColumn = 'stallNumber' | 'shopType' | 'categoryName' | 'direction' | 'amount' | 'status' | 'createdAt'
  const [sortColumn, setSortColumn] = useState<SortColumn>('createdAt')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(1)

  // 'all' is a real option here (not just a large page size) — "all" option
  // requested explicitly, so it's tracked separately rather than picking some
  // very large number for PAGE_SIZE.
  const [pageSize, setPageSize] = useState<number | 'all'>(DEFAULT_PAGE_SIZE)

  const toggleSort = (column: SortColumn) => {
    if (sortColumn === column) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortColumn(column)
      setSortDirection('asc')
    }
  }

  type HistoryItem = {
    id: string
    timestamp: string
    action: string
    title: string
    description: string
    actorName?: string | null
    badgeColor: 'blue' | 'green' | 'amber' | 'red' | 'purple' | 'slate'
  }
  const [historyRow, setHistoryRow] = useState<ShopUnitRowData | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyEvents, setHistoryEvents] = useState<HistoryItem[]>([])
  const [historyError, setHistoryError] = useState<string | null>(null)

  const openHistoryDialog = async (row: ShopUnitRowData) => {
    setHistoryRow(row)
    setHistoryLoading(true)
    setHistoryError(null)
    setHistoryEvents([])

    try {
      const res = await fetch(`/api/admin/inventory/${row.id}/history`)
      const data = await res.json()

      if (!res.ok) {
        setHistoryError(data.error ?? 'Failed to load history.')

        return
      }

      setHistoryEvents(data.history || [])
    } catch {
      setHistoryError('Network error loading history.')
    } finally {
      setHistoryLoading(false)
    }
  }

  const [isSendingReminder, setIsSendingReminder] = useState<string | null>(null)
  const [reminderToast, setReminderToast] = useState<string | null>(null)

  const handleSendReminder = async (row: ShopUnitRowData) => {
    if (!row.applicationId) return
    setIsSendingReminder(row.id)
    setReminderToast(null)

    try {
      const res = await fetch(`/api/admin/applications/${row.applicationId}/send-payment-reminder`, {
        method: 'POST'
      })

      const data = await res.json()

      if (res.ok) {
        setReminderToast(`Payment reminder dispatched to ${row.applicationNumber || 'applicant'}!`)
        setTimeout(() => setReminderToast(null), 4000)
      } else {
        alert(data.error ?? 'Failed to send payment reminder.')
      }
    } catch {
      alert('Error sending payment reminder.')
    } finally {
      setIsSendingReminder(null)
    }
  }

  const [addOpen, setAddOpen] = useState(false)
  const [addForm, setAddForm] = useState<AddStallFormState>(EMPTY_ADD_FORM)
  const [addSubmitting, setAddSubmitting] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)

  // Optional supporting documents for Direct Allotment — only shown for a
  // custom/draft category with no real public apply form (see the
  // draftCategoryNames prop comment above). Kept as plain File state rather
  // than inside addForm since the submission itself only needs to switch to
  // multipart/form-data when at least one of these is actually attached.
  const [addDirectAllotmentDocs, setAddDirectAllotmentDocs] = useState<[File | null, File | null, File | null]>([
    null,
    null,
    null
  ])

  const addFormTargetsDraftCategory =
    addForm.categoryMode === 'new' ||
    (addForm.categoryMode === 'existing' && draftCategoryNames.includes(addForm.categoryName))

  const [addDirectMode, setAddDirectMode] = useState<'new' | 'existing'>('new')
  const [addAppSearchQuery, setAddAppSearchQuery] = useState('')
  const [addAppSearching, setAddAppSearching] = useState(false)
  const [addAppSearchResults, setAddAppSearchResults] = useState<
    Array<{
      id: string
      applicationNumber: string
      representativeName: string
      organisationName: string | null
      mobileNumber: string
      categoryId: number
      categoryName: string
    }>
  >([])
  const [addSelectedApp, setAddSelectedApp] = useState<{
    id: string
    applicationNumber: string
    representativeName: string
    organisationName: string | null
    mobileNumber: string
    categoryId: number
    categoryName: string
  } | null>(null)

  const searchAddApprovedApplications = async (q: string) => {
    setAddAppSearchQuery(q)
    if (q.trim().length < 3) {
      setAddAppSearchResults([])
      return
    }
    setAddAppSearching(true)
    try {
      const res = await fetch(`/api/admin/applications/search-approved?q=${encodeURIComponent(q.trim())}`)
      const data = await res.json().catch(() => ({}))
      if (res.ok && Array.isArray(data.results)) {
        setAddAppSearchResults(data.results)
      } else {
        setAddAppSearchResults([])
      }
    } catch {
      setAddAppSearchResults([])
    } finally {
      setAddAppSearching(false)
    }
  }

  const [editingRow, setEditingRow] = useState<ShopUnitRowData | null>(null)
  const [editForm, setEditForm] = useState<StallFormState>(EMPTY_FORM)
  const [editDirectMode, setEditDirectMode] = useState<'new' | 'existing'>('new')
  const [editAppSearchQuery, setEditAppSearchQuery] = useState('')
  const [editAppSearching, setEditAppSearching] = useState(false)
  const [editAppSearchResults, setEditAppSearchResults] = useState<
    Array<{
      id: string
      applicationNumber: string
      representativeName: string
      organisationName: string | null
      mobileNumber: string
      categoryId: number
      categoryName: string
    }>
  >([])
  const [editSelectedApp, setEditSelectedApp] = useState<{
    id: string
    applicationNumber: string
    representativeName: string
    organisationName: string | null
    mobileNumber: string
    categoryId: number
    categoryName: string
  } | null>(null)

  const searchEditApprovedApplications = async (q: string) => {
    setEditAppSearchQuery(q)
    if (q.trim().length < 3) {
      setEditAppSearchResults([])
      return
    }
    setEditAppSearching(true)
    try {
      const res = await fetch(`/api/admin/applications/search-approved?q=${encodeURIComponent(q.trim())}`)
      const data = await res.json().catch(() => ({}))
      if (res.ok && Array.isArray(data.results)) {
        setEditAppSearchResults(data.results)
      } else {
        setEditAppSearchResults([])
      }
    } catch {
      setEditAppSearchResults([])
    } finally {
      setEditAppSearching(false)
    }
  }
  const [editSubmitting, setEditSubmitting] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  // Cancellation state
  const [cancellingAllotmentRow, setCancellingAllotmentRow] = useState<ShopUnitRowData | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelSendNotification, setCancelSendNotification] = useState(true)
  const [isCancellingAllotment, setIsCancellingAllotment] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  // Shown right after a cancel succeeds, offering to immediately re-allocate
  // the now-freed stall — per explicit request, instead of the admin having
  // to separately find the row again and open "Re-allocate" from its Actions
  // menu. Declining (or closing) leaves the stall simply Available, same as
  // before this prompt existed.
  const [justCancelledRow, setJustCancelledRow] = useState<ShopUnitRowData | null>(null)

  // Interchange state
  const [interchangeDialogOpen, setInterchangeDialogOpen] = useState(false)
  const [interchangeFirstId, setInterchangeFirstId] = useState('')
  const [interchangeSecondId, setInterchangeSecondId] = useState('')
  const [interchangeReason, setInterchangeReason] = useState('')
  const [interchangeSendNotification, setInterchangeSendNotification] = useState(true)
  const [isInterchanging, setIsInterchanging] = useState(false)
  const [interchangeError, setInterchangeError] = useState<string | null>(null)

  // A stall whose allotment was cancelled is practically available again (cancelling
  // an allotment resets shop_units.status to 'available' — see cancel-allotment.ts —
  // the isCancelled flag only marks that it HAS a cancellation in its history), so it's
  // a valid interchange side like any other available stall, not excluded here.
  // shop_units.status === 'cancelled' is a different, separate meaning (the physical
  // stall itself is withdrawn from inventory) and is excluded — see interchangeStalls().
  const interchangeEligibleRows = useMemo(
    () => rows.filter(r => r.status !== 'cancelled' && r.status !== 'reserved_for_kdb' && r.status !== 'reserved_general'),
    [rows]
  )

  const resetInterchangeState = () => {
    setInterchangeFirstId('')
    setInterchangeSecondId('')
    setInterchangeReason('')
    setInterchangeSendNotification(true)
    setInterchangeError(null)
  }

  const handleInterchange = async () => {
    setInterchangeError(null)
    setIsInterchanging(true)

    try {
      const res = await fetch('/api/admin/inventory/interchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstShopUnitId: interchangeFirstId,
          secondShopUnitId: interchangeSecondId,
          reason: interchangeReason.trim(),
          sendNotifications: interchangeSendNotification
        })
      })

      const data = await res.json()

      if (!res.ok) {
        setInterchangeError(data.error ?? 'Could not interchange these stalls.')

        return
      }

      // Local row refresh is correct here, not router.refresh(): that call
      // re-runs every query the whole Inventory page needs (see the comment
      // above the InventoryTable component) just to reflect two rows'
      // changed application links — a full page reload's worth of DB work
      // for an update the client already has the exact before/after for.
      //
      // Swap the FULL allotment-related field bundle between the two rows
      // (not just applicationId/applicationNumber/status) — an earlier
      // version of this patch updated only those three fields and left
      // paymentStatus, paymentAmountPaise, isCancelled, isDirectAllotment,
      // cancelReason, and isPaymentOverdue holding whichever row's value
      // they'd had BEFORE the swap. That showed as a stall that had just
      // become empty/available still displaying "Cancelled" and "Paid"
      // badges left over from the allotment it no longer has, until a full
      // page reload re-fetched the real (correct) server state. A stall
      // that loses its allotment just has none of this bundle any more, so
      // the "other side" fields default to null/false/undefined rather than
      // carrying anything across.
      setRows(prev => {
        const firstRow = prev.find(r => r.id === data.first.shopUnitId)
        const secondRow = prev.find(r => r.id === data.second.shopUnitId)

        if (!firstRow || !secondRow) return prev

        const bundleFor = (apiSide: typeof data.first, sourceRow: ShopUnitRowData | undefined) => ({
          applicationId: apiSide.applicationId,
          applicationNumber: apiSide.applicationNumber,
          status: (apiSide.applicationId ? 'allotted' : 'available') as ShopUnitRowData['status'],
          isDirectAllotment: apiSide.applicationId ? sourceRow?.isDirectAllotment : undefined,
          paymentStatus: apiSide.applicationId ? sourceRow?.paymentStatus : null,
          paymentAmountPaise: apiSide.applicationId ? sourceRow?.paymentAmountPaise : null,
          isCancelled: apiSide.applicationId ? sourceRow?.isCancelled : false,
          cancelReason: apiSide.applicationId ? sourceRow?.cancelReason : null,
          isPaymentOverdue: apiSide.applicationId ? sourceRow?.isPaymentOverdue : false,
          allottedNoPaymentRecorded: apiSide.applicationId ? sourceRow?.allottedNoPaymentRecorded : false
        })

        // `second`'s old allotment-related fields now belong to `first`'s
        // stall (it gained second's applicant), and vice versa.
        const firstBundle = bundleFor(data.first, secondRow)
        const secondBundle = bundleFor(data.second, firstRow)

        return prev.map(r => {
          if (r.id === data.first.shopUnitId) {
            return { ...r, ...firstBundle, categoryName: data.first.categoryName || r.categoryName }
          }

          if (r.id === data.second.shopUnitId) {
            return { ...r, ...secondBundle, categoryName: data.second.categoryName || r.categoryName }
          }

          return r
        })
      })

      setInterchangeDialogOpen(false)
      resetInterchangeState()
    } catch {
      setInterchangeError('Failed to communicate with server.')
    } finally {
      setIsInterchanging(false)
    }
  }

  // Direct Re-allotment state
  const [allottingRow, setAllottingRow] = useState<ShopUnitRowData | null>(null)

  const [allotForm, setAllotForm] = useState({
    allotteeName: '',
    fatherName: '',
    aadhaarNumber: '',
    address: '',
    mobileNumber: '',
    email: '',
    workPurpose: '',
    paymentAmountRupees: '0',
    notes: '',
    sendNotification: true
  })

  const [isSubmittingAllot, setIsSubmittingAllot] = useState(false)
  const [allotError, setAllotError] = useState<string | null>(null)

  const handleConfirmCancelAllotment = async () => {
    if (!cancellingAllotmentRow) return
    setIsCancellingAllotment(true)
    setCancelError(null)

    try {
      const res = await fetch(`/api/admin/inventory/${cancellingAllotmentRow.id}/cancel-allotment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: cancelReason,
          sendNotification: cancelSendNotification
        })
      })

      const data = await res.json()

      if (!res.ok) {
        setCancelError(data.error ?? 'Failed to cancel allotment.')

        return
      }

      let releasedRow: ShopUnitRowData | null = null

      setRows(current =>
        current.map(r => {
          if (r.id !== cancellingAllotmentRow.id) return r

          // isCancelled must be set here too, not just status — the
          // "Re-allocate" action is gated on isCancelled (see canReallocate
          // below), and status alone becomes 'available' (the stall itself
          // isn't withdrawn, just freed), not 'cancelled'. Missing this
          // previously left the row with neither "Cancel" nor "Re-allocate"
          // showing until the admin refreshed the page.
          releasedRow = {
            ...r,
            status: 'available',
            applicationNumber: null,
            applicationId: null,
            isDirectAllotment: false,
            isCancelled: true,
            paymentStatus: null,
            paymentAmountPaise: null,
            isPaymentOverdue: false
          }

          return releasedRow
        })
      )

      setCancellingAllotmentRow(null)
      if (releasedRow) setJustCancelledRow(releasedRow)
    } catch {
      setCancelError('Network error while cancelling allotment.')
    } finally {
      setIsCancellingAllotment(false)
    }
  }

  const [bulkCancelOverdueDialogOpen, setBulkCancelOverdueDialogOpen] = useState(false)
  const [isBulkCancellingOverdue, setIsBulkCancellingOverdue] = useState(false)
  const [bulkCancelOverdueError, setBulkCancelOverdueError] = useState<string | null>(null)

  const [isSendingBulkReminder, setIsSendingBulkReminder] = useState(false)
  const [bulkReminderMessage, setBulkReminderMessage] = useState<string | null>(null)
  const [bulkReminderError, setBulkReminderError] = useState<string | null>(null)

  // Selected stalls with an applicant whose allotment payment isn't settled
  // yet — same eligibility notion as the single-row reminder button
  // (line ~294: row.applicationId + paymentStatus not success/paid).
  const selectedReminderApplicationIds = useMemo(
    () =>
      rows
        .filter(
          r =>
            selectedIds.has(r.id) &&
            r.applicationId &&
            r.paymentStatus !== 'success' &&
            r.paymentStatus !== 'paid'
        )
        .map(r => r.applicationId as number),
    [rows, selectedIds]
  )

  const handleBulkSendReminder = async () => {
    setIsSendingBulkReminder(true)
    setBulkReminderError(null)
    setBulkReminderMessage(null)

    try {
      const res = await fetch('/api/admin/applications/bulk-payment-reminder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationIds: selectedReminderApplicationIds.map(String) })
      })

      const data = await res.json()

      if (!res.ok) {
        setBulkReminderError(data.error ?? 'Failed to send reminders.')

        return
      }

      setBulkReminderMessage(data.message ?? 'Reminders sent.')
    } catch {
      setBulkReminderError('Network error. Please try again.')
    } finally {
      setIsSendingBulkReminder(false)
    }
  }

  // Any selected allotted or reserved-for-payment stall can be bulk
  // cancelled — not just overdue ones (per explicit request: admin wants to
  // cancel allotted stalls, and reserved ones before their deadline passes
  // too, not only after).
  const selectedCancelableIds = useMemo(
    () => rows.filter(r => selectedIds.has(r.id) && (r.status === 'allotted' || r.status === 'reserved') && !r.isCancelled).map(r => r.id),
    [rows, selectedIds]
  )

  const handleBulkCancelOverdue = async () => {
    setIsBulkCancellingOverdue(true)
    setBulkCancelOverdueError(null)

    try {
      const results = await Promise.all(
        selectedCancelableIds.map(id =>
          fetch(`/api/admin/inventory/${id}/cancel-allotment`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason: 'Bulk cancelled from Inventory', sendNotification: true })
          }).then(res => ({ id, ok: res.ok }))
        )
      )

      const succeededIds = new Set(results.filter(r => r.ok).map(r => r.id))
      const failedCount = results.length - succeededIds.size

      setRows(current =>
        current.map(r =>
          succeededIds.has(r.id)
            ? {
                ...r,
                status: 'available',
                applicationNumber: null,
                applicationId: null,
                isDirectAllotment: false,
                isCancelled: true,
                paymentStatus: null,
                paymentAmountPaise: null,
                isPaymentOverdue: false,
                allotmentPaymentDeadlineAt: null
              }
            : r
        )
      )

      setSelectedIds(prev => {
        const next = new Set(prev)

        succeededIds.forEach(id => next.delete(id))

        return next
      })

      if (failedCount > 0) {
        setBulkCancelOverdueError(`${failedCount} of ${results.length} could not be cancelled. Please retry those individually.`)
      } else {
        setBulkCancelOverdueDialogOpen(false)
      }
    } catch {
      setBulkCancelOverdueError('Network error while cancelling allotments.')
    } finally {
      setIsBulkCancellingOverdue(false)
    }
  }

  const openDirectAllotRowDialog = (row: ShopUnitRowData) => {
    setAllottingRow(row)
    setAllotError(null)
    setAllotForm({
      allotteeName: '',
      fatherName: '',
      aadhaarNumber: '',
      address: '',
      mobileNumber: '',
      email: '',
      workPurpose: '',
      paymentAmountRupees: row.emdAmountPaise ? String(Math.round(row.emdAmountPaise / 100)) : '0',
      notes: '',
      sendNotification: true
    })
  }

  const handleDirectAllotSubmit = async () => {
    if (!allottingRow) return

    if (!allotForm.allotteeName.trim()) {
      setAllotError('Organisation / Allottee name is mandatory.')

      return
    }

    if (!allotForm.fatherName.trim()) {
      setAllotError("Father's name is mandatory.")

      return
    }

    if (!/^\d{12}$/.test(allotForm.aadhaarNumber.trim().replace(/\s+/g, ''))) {
      setAllotError('Aadhaar number must be exactly 12 digits.')

      return
    }

    if (!allotForm.address.trim()) {
      setAllotError('Full address is mandatory.')

      return
    }

    if (!/^[6-9]\d{9}$/.test(allotForm.mobileNumber.trim().replace(/\D/g, '').slice(-10))) {
      setAllotError('A valid 10-digit mobile number is mandatory.')

      return
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(allotForm.email.trim())) {
      setAllotError('A valid email address is mandatory.')

      return
    }

    if (!allotForm.workPurpose.trim()) {
      setAllotError('Purpose of stall / activity is mandatory.')

      return
    }

    setIsSubmittingAllot(true)
    setAllotError(null)

    try {
      const res = await fetch(`/api/admin/inventory/${allottingRow.id}/direct-allot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(allotForm)
      })

      const data = await res.json()

      if (!res.ok) {
        setAllotError(data.error ?? 'Failed to allot stall.')

        return
      }

      setRows(current =>
        current.map(r =>
          r.id === allottingRow.id
            ? {
                ...r,
                status: (data.status as ShopUnitRowData['status']) || 'allotted',
                applicationNumber: data.applicationNumber || allotForm.allotteeName,
                isDirectAllotment: true
              }
            : r
        )
      )

      setAllottingRow(null)
    } catch {
      setAllotError('Failed to communicate with server.')
    } finally {
      setIsSubmittingAllot(false)
    }
  }

  // Shared predicate so the KPI tabs, and the category/direction breakdown
  // lists, can each compute "how many rows would match if every OTHER
  // currently active filter stayed as-is, ignoring just my own axis" — e.g.
  // the category list applies the tab/search/status/direction/feesPaid
  // filters but never categoryFilter itself, so every category stays
  // visible with an accurate count instead of the non-selected ones
  // vanishing once you pick one (confirmed live 2026-11-23: picking a
  // category made every other category disappear from its own list).
  const matchesFilters = (
    row: ShopUnitRowData,
    exclude?: { tab?: boolean; category?: boolean; direction?: boolean }
  ) => {
    if (!exclude?.tab) {
      if (stallCategoryTab === 'cancelled' && !row.isCancelled && row.status !== 'cancelled') return false
      if (stallCategoryTab === 'available' && (row.status !== 'available' || row.isCancelled)) return false
      if (stallCategoryTab === 'reserved' && (row.status !== 'reserved' || row.isCancelled)) return false
      if (stallCategoryTab === 'reserved_kdb' && (row.status !== 'reserved_for_kdb' || row.isCancelled)) return false
      if (stallCategoryTab === 'reserved_general' && (row.status !== 'reserved_general' || row.isCancelled)) return false
      if (
        stallCategoryTab === 'allotted' &&
        (simplifiedTabs
          ? !((row.status === 'allotted' || row.isDirectAllotment) && !row.isCancelled)
          : row.status !== 'allotted' || row.isDirectAllotment || row.isCancelled)
      )
        return false
      // Only an already-PAID/confirmed direct allotment shows here — one
      // still awaiting payment (status 'reserved') stays exclusively under
      // "Reserved for Payment" until it's actually paid and flips to
      // 'allotted', per explicit request (2026-12-07): "direct allotmnet mai
      // paid ya allote hi aaye, pending payment wale na show kare, agar
      // allotment ho jaaye to isme show hone lage ga".
      if (stallCategoryTab === 'direct' && (!row.isDirectAllotment || row.isCancelled || row.status !== 'allotted')) return false
      if (stallCategoryTab === 'public' && (row.isDirectAllotment || row.isCancelled || row.status === 'cancelled')) return false
    }

    const searchLower = search.trim().toLowerCase()

    if (searchLower) {
      // "120-124" style range query: match by numeric portion of the stall
      // number falling within the range, rather than a literal substring
      // (which would never match individual numbers like "121").
      const rangeMatch = searchLower.match(/^(\d+)\s*-\s*(\d+)$/)

      if (rangeMatch) {
        const rangeStart = Number(rangeMatch[1])
        const rangeEnd = Number(rangeMatch[2])
        const [lo, hi] = rangeStart <= rangeEnd ? [rangeStart, rangeEnd] : [rangeEnd, rangeStart]
        const stallNumericMatch = row.stallNumber?.match(/\d+/)
        const stallNumeric = stallNumericMatch ? Number(stallNumericMatch[0]) : null

        if (stallNumeric === null || stallNumeric < lo || stallNumeric > hi) return false
      } else {
        // A plain single-number search (e.g. "672") must also match a row
        // whose OWN stall_number is a combined range (e.g. "670-675") when
        // the searched number falls inside that range — not just an exact
        // substring of the range text itself, which "672" never is.
        // Reuses the same single-number-vs-range distinction as
        // getPhysicalBoothCount (lib/inventory/stall-range.ts): only a
        // genuine ascending "N-M" range (M > N) is treated as a range here.
        const searchNumeric = /^\d+$/.test(searchLower) ? Number(searchLower) : null
        const stallRangeMatch = row.stallNumber?.match(/^(\d+)\s*-\s*(\d+)$/)

        const isWithinStallRange =
          searchNumeric !== null &&
          stallRangeMatch !== null &&
          Number(stallRangeMatch[2]) > Number(stallRangeMatch[1]) &&
          searchNumeric >= Number(stallRangeMatch[1]) &&
          searchNumeric <= Number(stallRangeMatch[2])

        if (!isWithinStallRange) {
          const haystack = [
            row.stallNumber,
            row.categoryName,
            row.direction,
            row.applicationNumber,
            row.isDirectAllotment ? 'direct allotment direct entry' : 'public draw'
          ]
            .filter((v): v is string => v !== null)
            .join(' ')
            .toLowerCase()

          if (!haystack.includes(searchLower)) return false
        }
      }
    }

    if (
      !exclude?.category &&
      categoryFilter !== ALL &&
      row.categoryName.trim().toLowerCase() !== categoryFilter.trim().toLowerCase()
    )
      return false
    if (statusFilter !== ALL && row.status !== statusFilter) return false
    if (typeFilter !== ALL && row.shopType !== typeFilter) return false
    if (
      !exclude?.direction &&
      directionFilter !== ALL &&
      (row.direction?.trim().toLowerCase() || 'not specified') !== directionFilter.trim().toLowerCase()
    )
      return false

    if (feesPaidOnly && row.paymentStatus !== 'success' && row.paymentStatus !== 'paid') return false

    return true
  }

  const filteredRows = useMemo(() => {
    const filtered = rows.filter(row => matchesFilters(row))

    const sorted = [...filtered]
    const dir = sortDirection === 'asc' ? 1 : -1

    sorted.sort((a, b) => {
      switch (sortColumn) {
        case 'stallNumber':
          return dir * a.stallNumber.localeCompare(b.stallNumber, undefined, { numeric: true })
        case 'shopType':
          return dir * a.shopType.localeCompare(b.shopType)
        case 'categoryName':
          return dir * a.categoryName.localeCompare(b.categoryName)
        case 'direction':
          return dir * (a.direction ?? '').localeCompare(b.direction ?? '')

        case 'amount': {
          const aAmount = a.paymentAmountPaise ?? a.emdAmountPaise ?? 0
          const bAmount = b.paymentAmountPaise ?? b.emdAmountPaise ?? 0

          return dir * (aAmount - bAmount)
        }

        case 'status':
          return dir * a.status.localeCompare(b.status)
        case 'createdAt':
        default:
          return dir * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      }
    })

    return sorted
  }, [rows, stallCategoryTab, search, categoryFilter, statusFilter, typeFilter, directionFilter, feesPaidOnly, sortColumn, sortDirection])

  // Tab badge counts ("Available 0", "Allotted by Draw 258", ...) — each
  // applies every OTHER active filter (search/category/status/direction/
  // feesPaid) but ignores the tab selection itself, so e.g. picking a
  // category updates every tab's badge to that category's breakdown instead
  // of the badges staying frozen at the whole-inventory totals (per explicit
  // request — confirmed live 2026-11-23 that these looked "stuck").
  // Every count below sums physical booths (getPhysicalBoothCount), not
  // rows — a stall_number can itself be a range like "103-105" (several
  // adjacent booths combined into one shop_units row), which previously
  // counted as 1 instead of 3 everywhere on this page (fixed 2026-11-28
  // per explicit report).
  const sumBooths = (sumRows: ShopUnitRowData[]) =>
    sumRows.reduce((sum, r) => sum + getPhysicalBoothCount(r.stallNumber), 0)

  const tabCounts = useMemo(() => {
    const base = rows.filter(r => matchesFilters(r, { tab: true }))

    const total = sumBooths(base)
    const available = sumBooths(base.filter(r => r.status === 'available' && !r.isCancelled))
    const reserved = sumBooths(base.filter(r => r.status === 'reserved' && !r.isCancelled))
    const reservedKdb = sumBooths(base.filter(r => r.status === 'reserved_for_kdb' && !r.isCancelled))
    const reservedGeneral = sumBooths(base.filter(r => r.status === 'reserved_general' && !r.isCancelled))
    const allotted = sumBooths(base.filter(r => r.status === 'allotted' && !r.isDirectAllotment && !r.isCancelled))
    // Paid/confirmed only — a direct allotment still awaiting payment stays
    // under "Reserved for Payment" only, per explicit request (2026-12-07).
    const direct = sumBooths(base.filter(r => Boolean(r.isDirectAllotment) && !r.isCancelled && r.status === 'allotted'))
    const nonPublicStatuses: ShopUnitRowData['status'][] = ['cancelled', 'reserved_for_kdb', 'reserved_general']
    const publicStalls = sumBooths(base.filter(r => !r.isDirectAllotment && !r.isCancelled && !nonPublicStatuses.includes(r.status)))
    const cancelled = sumBooths(base.filter(r => Boolean(r.isCancelled) || r.status === 'cancelled'))

    // Draw-allotted + direct-allotted combined — simplifiedTabs' single
    // "Allotted" tab, since police only cares whether a stall is occupied.
    const allottedCombined = sumBooths(
      base.filter(r => (r.status === 'allotted' || Boolean(r.isDirectAllotment)) && !r.isCancelled && r.status !== 'cancelled')
    )

    return {
      total,
      available,
      reserved,
      reservedKdb,
      reservedGeneral,
      allotted,
      direct,
      public: publicStalls,
      cancelled,
      allottedCombined
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, search, categoryFilter, statusFilter, typeFilter, directionFilter, feesPaidOnly, simplifiedTabs])

  // Top KPI strip — mirrors tabCounts' base: every active filter EXCEPT the
  // tab itself. Using filteredRows (tab included) made these collapse to 0
  // whenever a status-based tab was selected, since e.g. "Allotted by Draw"
  // already excludes "available"/"reserved"/"direct" rows by construction —
  // fixed 2026-11-28 per explicit report that the cards went to 0 on tab
  // select. Fees Paid counts by paymentStatus rather than row.status, since
  // "paid" isn't a shop_units status value — it's the linked payment's own
  // status.
  const kpiCounts = useMemo(() => {
    const base = rows.filter(r => matchesFilters(r, { tab: true }))

    return {
      total: sumBooths(base),
      available: sumBooths(base.filter(r => r.status === 'available' && !r.isCancelled)),
      direct: sumBooths(base.filter(r => Boolean(r.isDirectAllotment) && !r.isCancelled && r.status === 'allotted')),
      reserved: sumBooths(base.filter(r => r.status === 'reserved' && !r.isCancelled)),
      feesPaid: sumBooths(base.filter(r => r.paymentStatus === 'success' || r.paymentStatus === 'paid'))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, search, categoryFilter, statusFilter, typeFilter, directionFilter, feesPaidOnly])

  // "By Category" / "By Direction" summary cards — each ignores its OWN
  // filter axis (same reasoning as tabCounts above), so every category/
  // direction stays listed with an accurate count even once one is selected,
  // instead of the non-selected ones disappearing (confirmed live
  // 2026-11-23: selecting one category made every other category vanish
  // from its own breakdown list).
  const filteredCategoryBreakdown = useMemo(() => {
    const base = rows.filter(r => matchesFilters(r, { category: true }))
    const counts = new Map<string, number>()

    for (const row of base) {
      counts.set(row.categoryName, (counts.get(row.categoryName) ?? 0) + getPhysicalBoothCount(row.stallNumber))
    }

    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, stallCategoryTab, search, statusFilter, typeFilter, directionFilter, feesPaidOnly])

  const filteredDirectionBreakdown = useMemo(() => {
    const base = rows.filter(r => matchesFilters(r, { direction: true }))
    const counts = new Map<string, number>()
    const display = new Map<string, string>()

    for (const row of base) {
      const raw = row.direction?.trim() || null
      const key = raw ? raw.toLowerCase() : 'not specified'

      if (!display.has(key)) display.set(key, raw ?? 'Not Specified')

      counts.set(key, (counts.get(key) ?? 0) + getPhysicalBoothCount(row.stallNumber))
    }

    return Array.from(counts.entries())
      .map(([key, count]): [string, number] => [display.get(key) ?? key, count])
      .sort((a, b) => b[1] - a[1])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, stallCategoryTab, search, categoryFilter, statusFilter, typeFilter, feesPaidOnly])

  const totalPages = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(filteredRows.length / pageSize))

  // Clamped rather than reset via an effect: changing a filter can shrink
  // totalPages below whatever `page` currently is, and clamping here
  // computes the valid page directly during render instead of needing a
  // setState-in-effect round-trip just to correct it afterward.
  const currentPage = Math.min(page, totalPages)

  const pageRows =
    pageSize === 'all' ? filteredRows : filteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  const deletableSelectedIds = useMemo(
    () => rows.filter(r => selectedIds.has(r.id) && r.status !== 'allotted').map(r => r.id),
    [rows, selectedIds]
  )

  const toggleRow = (id: string, checked: boolean) => {
    setSelectedIds(prev => {
      const next = new Set(prev)

      if (checked) next.add(id)
      else next.delete(id)

      return next
    })
  }

  const toggleAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(prev => {
        const next = new Set(prev)

        for (const row of pageRows) {
          if (!row.isCancelled) next.add(row.id)
        }

        return next
      })
    } else {
      setSelectedIds(prev => {
        const next = new Set(prev)

        for (const row of pageRows) next.delete(row.id)

        return next
      })
    }
  }

  const handleSingleDelete = async () => {
    if (!deletingSingle) return

    setIsDeleting(true)
    setError(null)

    try {
      const response = await fetch(`/api/admin/inventory/${deletingSingle.id}`, { method: 'DELETE' })
      const body = await response.json()

      if (!response.ok) {
        setError(body.error ?? 'Could not delete this booth/stall.')

        return
      }

      setRows(prev => prev.filter(r => r.id !== deletingSingle.id))
      setSelectedIds(prev => {
        const next = new Set(prev)

        next.delete(deletingSingle.id)

        return next
      })
      setDeletingSingle(null)
    } catch {
      setError('Could not reach the server. Please try again.')
    } finally {
      setIsDeleting(false)
    }
  }

  const handleBulkDelete = async () => {
    setIsDeleting(true)
    setError(null)

    try {
      const response = await fetch('/api/admin/inventory/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: deletableSelectedIds })
      })

      const body = await response.json()

      if (!response.ok) {
        setError(body.error ?? 'Could not delete the selected booths/stalls.')

        return
      }

      const deletedSet = new Set<string>(body.deletedIds)

      setRows(prev => prev.filter(r => !deletedSet.has(r.id)))
      setSelectedIds(new Set())
      setBulkDialogOpen(false)
    } catch {
      setError('Could not reach the server. Please try again.')
    } finally {
      setIsDeleting(false)
    }
  }

  const handleBulkStatusUpdate = async () => {
    setIsBulkUpdatingStatus(true)
    setBulkStatusError(null)

    try {
      const response = await fetch('/api/admin/inventory/bulk-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: deletableSelectedIds, status: bulkStatus })
      })

      const body = await response.json()

      if (!response.ok) {
        setBulkStatusError(body.error ?? 'Could not update status for the selected booths/stalls.')

        return
      }

      const updatedSet = new Set<string>(body.updatedIds)

      setRows(prev => prev.map(r => (updatedSet.has(r.id) ? { ...r, status: bulkStatus } : r)))
      setSelectedIds(new Set())
    } catch {
      setBulkStatusError('Could not reach the server. Please try again.')
    } finally {
      setIsBulkUpdatingStatus(false)
    }
  }

  const openEditDialog = (row: ShopUnitRowData) => {
    setEditError(null)
    setEditingRow(row)
    setEditForm({
      stallNumber: row.stallNumber,
      shopType: row.shopType,
      categoryName: row.categoryName,
      categoryMode: 'existing',
      newCategoryName: '',
      newCategoryFee: '',
      direction: row.direction ?? '',
      emdAmount: row.emdAmountPaise !== null ? String(row.emdAmountPaise / 100) : '',
      status: row.status,
      isDirectAllotment: Boolean(row.isDirectAllotment),
      allotteeName: row.applicationNumber ? row.applicationNumber : '',
      fatherName: '',
      aadhaarNumber: '',
      address: '',
      mobileNumber: '',
      email: '',
      workPurpose: '',
      notes: '',
      sendNotification: true
    })
  }

  const handleAddSubmit = async () => {
    const finalCategory = (addForm.categoryMode === 'new' ? addForm.newCategoryName.trim() : addForm.categoryName).trim()

    if (!addForm.stallNumber.trim() || !addForm.shopType || !finalCategory) {
      setAddError('Booth/Stall number, type, and category are required.')

      return
    }

    const isAddingExistingApp = addForm.isDirectAllotment && addDirectMode === 'existing'

    if (isAddingExistingApp) {
      if (!addSelectedApp) {
        setAddError('Please search and select an approved application.')

        return
      }
    } else if (addForm.isDirectAllotment) {
      if (!addForm.allotteeName.trim()) {
        setAddError('Organisation / Allottee name is mandatory.')

        return
      }

      if (!addForm.fatherName.trim()) {
        setAddError("Father's / Husband's name is mandatory.")

        return
      }

      if (!addForm.aadhaarNumber.trim() || !/^\d{12}$/.test(addForm.aadhaarNumber.trim())) {
        setAddError('A valid 12-digit Aadhaar number is mandatory.')

        return
      }

      if (!addForm.address.trim()) {
        setAddError('Complete postal address is mandatory.')

        return
      }

      if (!addForm.mobileNumber.trim() || addForm.mobileNumber.trim().replace(/\D/g, '').length !== 10) {
        setAddError('A valid 10-digit mobile number is mandatory.')

        return
      }

      if (!addForm.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addForm.email.trim())) {
        setAddError('A valid email address is mandatory.')

        return
      }

      if (!addForm.workPurpose.trim()) {
        setAddError('Purpose of stall / activity is mandatory.')

        return
      }
    }

    setAddSubmitting(true)
    setAddError(null)

    try {
      const response = await fetch('/api/admin/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stallNumber: addForm.stallNumber.trim(),
          shopType: addForm.shopType,
          categoryName: finalCategory,
          isNewCategory: addForm.categoryMode === 'new',
          newCategoryFee: addForm.newCategoryFee.trim(),
          emdAmountPaise:
            addForm.categoryMode === 'existing' && addForm.emdAmount.trim()
              ? Math.round(Number(addForm.emdAmount) * 100)
              : null,
          direction: addForm.direction.trim() || null,
          // An "Existing Application" direct allotment is created as a plain
          // (non-direct-allotment) stall first, same as Edit's own flow —
          // the actual application link + payment logic happens in the
          // separate link-existing call below, which needs a real
          // shop_unit_id to attach to.
          isDirectAllotment: isAddingExistingApp ? false : addForm.isDirectAllotment,
          status: isAddingExistingApp ? 'reserved_for_direct_allotment' : addForm.isDirectAllotment ? undefined : addForm.status,
          allotteeName: addForm.allotteeName.trim(),
          fatherName: addForm.fatherName.trim(),
          aadhaarNumber: addForm.aadhaarNumber.trim(),
          address: addForm.address.trim(),
          mobileNumber: addForm.mobileNumber.trim(),
          email: addForm.email.trim(),
          workPurpose: addForm.workPurpose.trim(),
          notes: addForm.notes.trim() || null,
          sendNotification: addForm.sendNotification
        })
      })

      const body = await response.json()

      if (!response.ok) {
        setAddError(body.error ?? 'Could not create this booth/stall.')

        return
      }

      if (isAddingExistingApp && addSelectedApp) {
        const linkRes = await fetch('/api/admin/direct-allotments/link-existing', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            applicationId: addSelectedApp.id,
            shopUnitId: String(body.id),
            paymentAmountRupees: addForm.emdAmount.trim() ? Number(addForm.emdAmount) : 0,
            notes: addForm.notes.trim() || undefined,
            confirmCategoryChange: true
          })
        })

        const linkData = await linkRes.json()

        if (!linkRes.ok) {
          setAddError(linkData.error ?? 'Stall created, but linking existing application failed.')

          return
        }

        setRows(prev => [
          ...prev,
          {
            id: body.id,
            stallNumber: addForm.stallNumber.trim(),
            shopType: addForm.shopType as 'single' | 'double',
            categoryName: finalCategory,
            direction: addForm.direction.trim() || null,
            emdAmountPaise: body.emdAmountPaise ?? null,
            status: linkData.shopStatus || (Number(addForm.emdAmount || 0) > 0 ? 'reserved' : 'allotted'),
            applicationNumber: addSelectedApp.applicationNumber,
            applicationId: Number(addSelectedApp.id),
            isDirectAllotment: true,
            paymentStatus: linkData.paymentStatus ?? null,
            paymentAmountPaise: Math.round(Number(addForm.emdAmount || 0) * 100) || null,
            isCancelled: false,
            createdAt: body.createdAt ?? new Date().toISOString()
          }
        ])

        if (!availableCategories.includes(finalCategory)) {
          setAvailableCategories(prev => [...prev, finalCategory].sort())
        }

        setAddForm(EMPTY_ADD_FORM)
        setAddDirectAllotmentDocs([null, null, null])
        setAddDirectMode('new')
        setAddSelectedApp(null)
        setAddAppSearchQuery('')
        setAddAppSearchResults([])
        setAddOpen(false)

        return
      }

      setRows(prev => [
        ...prev,
        {
          id: body.id,
          stallNumber: addForm.stallNumber.trim(),
          shopType: addForm.shopType as 'single' | 'double',
          categoryName: finalCategory,
          direction: addForm.direction.trim() || null,
          emdAmountPaise: body.emdAmountPaise ?? null,
          status: body.status || (addForm.isDirectAllotment ? 'allotted' : 'available'),
          applicationNumber: body.applicationNumber || (addForm.isDirectAllotment ? addForm.allotteeName.trim() : null),
          applicationId: body.applicationId ?? null,
          isDirectAllotment: addForm.isDirectAllotment,
          paymentStatus: body.paymentStatus ?? null,
          paymentAmountPaise: body.paymentAmountPaise ?? null,
          isCancelled: false,
          createdAt: body.createdAt ?? new Date().toISOString()
        }
      ])

      if (!availableCategories.includes(finalCategory)) {
        setAvailableCategories(prev => [...prev, finalCategory].sort())
      }

      // Upload any attached supporting documents against the just-created
      // direct allotment — fire sequentially (not Promise.all) so a failure
      // on one doesn't race ahead of the others' error reporting. The stall
      // itself is already created at this point regardless of outcome here,
      // so a failed upload is surfaced but doesn't roll back the allotment.
      if (body.directAllotmentId) {
        const attachedDocs = addDirectAllotmentDocs.filter((f): f is File => f !== null)

        for (const file of attachedDocs) {
          try {
            const docFormData = new FormData()

            docFormData.set('file', file)

            const docResponse = await fetch(`/api/admin/inventory/direct-allotments/${body.directAllotmentId}/documents`, {
              method: 'POST',
              body: docFormData
            })

            if (!docResponse.ok) {
              const docBody = await docResponse.json().catch(() => ({}))

              setAddError(`Stall created, but "${file.name}" failed to upload: ${docBody.error ?? 'unknown error'}`)
            }
          } catch {
            setAddError(`Stall created, but "${file.name}" failed to upload (network error).`)
          }
        }
      }

      setAddForm(EMPTY_ADD_FORM)
      setAddDirectAllotmentDocs([null, null, null])
      setAddDirectMode('new')
      setAddSelectedApp(null)
      setAddAppSearchQuery('')
      setAddAppSearchResults([])
      setAddOpen(false)
    } catch {
      setAddError('Could not reach the server. Please try again.')
    } finally {
      setAddSubmitting(false)
    }
  }

  const handleEditSubmit = async () => {
    if (!editingRow) return

    const finalEditCategory = (editForm.categoryMode === 'new' ? editForm.newCategoryName : editForm.categoryName).trim()

    if (!editForm.stallNumber.trim() || !editForm.shopType || !finalEditCategory) {
      setEditError('Booth/Stall number, type, and category are required.')

      return
    }

    const isDoingDirectAllotment =
      editForm.isDirectAllotment &&
      (editingRow.status === 'available' || editingRow.status === 'reserved_for_direct_allotment')

    if (isDoingDirectAllotment) {
      if (editDirectMode === 'existing') {
        if (!editSelectedApp) {
          setEditError('Please search and select an approved application.')

          return
        }
      } else {
        if (!editForm.allotteeName.trim()) {
          setEditError('Organisation / Allottee name is mandatory.')

          return
        }

      if (!editForm.fatherName.trim()) {
        setEditError("Father's / Husband's name is mandatory.")

        return
      }

      if (!editForm.aadhaarNumber.trim() || !/^\d{12}$/.test(editForm.aadhaarNumber.trim())) {
        setEditError('A valid 12-digit Aadhaar number is mandatory.')

        return
      }

      if (!editForm.address.trim()) {
        setEditError('Complete postal address is mandatory.')

        return
      }

      if (!editForm.mobileNumber.trim() || editForm.mobileNumber.trim().replace(/\D/g, '').length !== 10) {
        setEditError('A valid 10-digit mobile number is mandatory.')

        return
      }

      if (!editForm.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editForm.email.trim())) {
        setEditError('A valid email address is mandatory.')

        return
      }

      if (!editForm.workPurpose.trim()) {
        setEditError('Purpose of stall / activity is mandatory.')

        return
      }
      }
    }

    setEditSubmitting(true)
    setEditError(null)

    try {
      const response = await fetch(`/api/admin/inventory/${editingRow.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stallNumber: editForm.stallNumber.trim(),
          shopType: editForm.shopType,
          categoryName: finalEditCategory,
          isNewCategory: editForm.categoryMode === 'new',
          newCategoryFee: editForm.newCategoryFee.trim(),
          direction: editForm.direction.trim() || null,
          emdAmountPaise: editForm.emdAmount.trim() ? Math.round(Number(editForm.emdAmount) * 100) : null,
          status: editForm.status
        })
      })

      const body = await response.json()

      if (!response.ok) {
        setEditError(body.error ?? 'Could not update this booth/stall.')

        return
      }

      if (isDoingDirectAllotment && editDirectMode === 'existing' && editSelectedApp) {
        const linkRes = await fetch('/api/admin/direct-allotments/link-existing', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            applicationId: editSelectedApp.id,
            shopUnitId: String(editingRow.id),
            paymentAmountRupees: editForm.emdAmount.trim() ? Number(editForm.emdAmount) : 0,
            notes: editForm.notes.trim() || undefined,
            confirmCategoryChange: true
          })
        })

        const linkData = await linkRes.json()

        if (!linkRes.ok) {
          setEditError(linkData.error ?? 'Stall updated, but linking existing application failed.')

          return
        }

        setRows(prev =>
          prev.map(r =>
            r.id === editingRow.id
              ? {
                  ...r,
                  stallNumber: editForm.stallNumber.trim(),
                  shopType: editForm.shopType as 'single' | 'double',
                  categoryName: finalEditCategory,
                  direction: editForm.direction.trim() || null,
                  status: linkData.shopStatus || (Number(editForm.emdAmount || 0) > 0 ? 'reserved' : 'allotted'),
                  isDirectAllotment: true,
                  applicationNumber: editSelectedApp.applicationNumber,
                  applicantName: editSelectedApp.representativeName
                }
              : r
          )
        )
        setEditingRow(null)

        return
      }

      if (isDoingDirectAllotment) {
        const allotRes = await fetch(`/api/admin/inventory/${editingRow.id}/direct-allot`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            allotteeName: editForm.allotteeName.trim(),
            fatherName: editForm.fatherName.trim(),
            aadhaarNumber: editForm.aadhaarNumber.trim(),
            address: editForm.address.trim(),
            mobileNumber: editForm.mobileNumber.trim(),
            email: editForm.email.trim(),
            workPurpose: editForm.workPurpose.trim(),
            notes: editForm.notes.trim() || null,
            paymentAmountRupees: editForm.emdAmount.trim() ? Number(editForm.emdAmount) : 0,
            sendNotification: editForm.sendNotification
          })
        })

        const allotData = await allotRes.json()

        if (!allotRes.ok) {
          setEditError(allotData.error ?? 'Stall updated, but Direct Allotment failed.')

          return
        }

        setRows(prev =>
          prev.map(r =>
            r.id === editingRow.id
              ? {
                  ...r,
                  stallNumber: editForm.stallNumber.trim(),
                  shopType: editForm.shopType as 'single' | 'double',
                  categoryName: finalEditCategory,
                  direction: editForm.direction.trim() || null,
                  status: allotData.shopStatus || 'allotted',
                  isDirectAllotment: true,
                  applicationNumber: allotData.applicationNumber || editForm.allotteeName.trim(),
                  applicationId: allotData.applicationId ?? r.applicationId,
                  paymentStatus: allotData.paymentStatus || (Number(editForm.emdAmount) > 0 ? 'pending' : 'not_required'),
                  paymentAmountPaise: Math.round(Number(editForm.emdAmount || 0) * 100)
                }
              : r
          )
        )
      } else {
        const updatedId = editingRow.id

        setRows(prev =>
          prev.map(r =>
            r.id === updatedId
              ? {
                  ...r,
                  stallNumber: editForm.stallNumber.trim(),
                  shopType: editForm.shopType as 'single' | 'double',
                  categoryName: finalEditCategory,
                  direction: editForm.direction.trim() || null,
                  emdAmountPaise:
                    typeof body.emdAmountPaise === 'number'
                      ? body.emdAmountPaise
                      : editForm.emdAmount.trim()
                        ? Math.round(Number(editForm.emdAmount) * 100)
                        : null,
                  paymentAmountPaise: null,
                  status: editForm.status
                }
              : r
          )
        )
      }

      setEditingRow(null)
    } catch {
      setEditError('Could not reach the server. Please try again.')
    } finally {
      setEditSubmitting(false)
    }
  }

  const pageSelectableCount = pageRows.filter(r => !r.isCancelled).length
  const pageSelectedCount = pageRows.filter(r => !r.isCancelled && selectedIds.has(r.id)).length
  const allSelected = pageSelectableCount > 0 && pageSelectedCount === pageSelectableCount

  const hasActiveFilters =
    stallCategoryTab !== 'all' ||
    search.trim() !== '' ||
    categoryFilter !== ALL ||
    statusFilter !== ALL ||
    typeFilter !== ALL ||
    directionFilter !== ALL ||
    feesPaidOnly

  const clearFilters = () => {
    setStallCategoryTab('all')
    setSearch('')
    setCategoryFilter(ALL)
    setStatusFilter(ALL)
    setTypeFilter(ALL)
    setDirectionFilter(ALL)
    setFeesPaidOnly(false)
  }

  // Client-side, from filteredRows — the same rows currently on screen —
  // rather than the server /api/admin/inventory/export route, which always
  // ran one unfiltered query over the whole table and ignored every active
  // tab/search/category/status/type/direction/fees-paid filter (reported
  // live 2026-11-28). filteredRows already carries every field needed.
  const handleExportCsv = () => {
    // Payment columns are conditional on the active category filter, per
    // explicit request (2026-11-28): "if only refreshment filter ki export
    // ki to ye sab, else sabke to ye sab" — a single non-auction category
    // only needs "Allotment Payment"; a single auction category only needs
    // the two auction columns; "All Categories" always shows all three
    // (blank per row where not applicable), since rows from different
    // selection methods are mixed together.
    const categoryMethods =
      categoryFilter === ALL
        ? null
        : new Set(filteredRows.filter(r => r.categoryName === categoryFilter).map(r => r.categorySelectionMethod))

    const showAllotmentPaymentCol = categoryFilter === ALL || !categoryMethods || [...categoryMethods].some(m => m !== 'auction')
    const showAuctionPaymentCols = categoryFilter === ALL || !categoryMethods || [...categoryMethods].some(m => m === 'auction')

    const formatRupees = (paise: number | null | undefined) =>
      paise !== null && paise !== undefined ? String(paise / 100) : ''

    const header = [
      'Booth/Stall No.',
      'Single/Double',
      'Category',
      'Direction',
      'Stall Amount',
      'Status',
      'Application Number',
      'Payment Date',
      ...(showAllotmentPaymentCol ? ['Allotment Payment'] : []),
      ...(showAuctionPaymentCols ? ['Auction Participation Payment', 'Auction Final Payment'] : []),
      'Organisation/Allottee Name',
      'Representative/Contact Person',
      "Father's Name",
      'Mobile Number',
      'Email',
      'Address',
      'State',
      'District',
      'Aadhaar (Last 4)',
      'Work Purpose',
      'Work Category'
    ]

    // Allottee columns only have data for a row that's actually allotted
    // (draw or direct) — an available/reserved stall has no applicant yet,
    // so those columns are correctly left blank for it. Stall Amount mirrors
    // the on-screen column's own fallback (emdAmountPaise, then
    // paymentAmountPaise) — the export previously used emdAmountPaise alone,
    // which is null once a stall is allotted and its real amount only lives
    // in paymentAmountPaise, so this column exported blank for every
    // allotted row (reported live, 2026-11-28).
    const body = filteredRows.map(row => {
      const stallAmount =
        row.emdAmountPaise && row.emdAmountPaise > 0
          ? row.emdAmountPaise
          : row.paymentAmountPaise && row.paymentAmountPaise > 0
            ? row.paymentAmountPaise
            : null

      return [
        row.stallNumber,
        row.shopType === 'single' ? 'Single' : 'Double',
        row.categoryName,
        row.direction ?? '',
        formatRupees(stallAmount),
        STATUS_CONFIG[row.status]?.label ?? row.status,
        row.applicationNumber ?? '',
        row.paymentDate ? new Date(row.paymentDate).toLocaleDateString('en-IN') : '',
        ...(showAllotmentPaymentCol ? [formatRupees(row.allotmentPaymentPaise)] : []),
        ...(showAuctionPaymentCols
          ? [formatRupees(row.auctionParticipationPaymentPaise), formatRupees(row.auctionFinalPaymentPaise)]
          : []),
        row.allotteeOrganisationName ?? '',
        row.allotteeRepresentativeName ?? '',
        row.allotteeFatherName ?? '',
        row.allotteeMobileNumber ?? '',
        row.allotteeEmail ?? '',
        row.allotteeAddress ?? '',
        row.allotteeState ?? '',
        row.allotteeDistrict ?? '',
        row.allotteeAadhaarLast4 ?? '',
        row.allotteeWorkPurpose ?? '',
        row.allotteeWorkCategory ?? ''
      ]
    })

    // Mobile Number and Aadhaar (Last 4) are numeric-looking columns forced
    // to text — otherwise Excel renders the mobile number in scientific
    // notation and strips a leading zero from the Aadhaar digits (confirmed
    // live, 2026-12-08).
    const textColumnIndexes = new Set([header.indexOf('Mobile Number'), header.indexOf('Aadhaar (Last 4)')])

    // UTF-8 BOM prefix — without it, Excel opens this CSV using the system's
    // default (non-Unicode) codepage and renders any Hindi/Punjabi text as
    // mojibake instead of asking which encoding to use (confirmed live,
    // 2026-12-08). Every other CSV export in this codebase already does
    // this (shop-units-csv.ts, applications export, reports, police
    // export) — this client-side one was missed.
    const csv =
      '﻿' +
      [header, ...body]
        .map(line => line.map((value, index) => (textColumnIndexes.has(index) ? toCsvTextField(value) : toCsvField(value))).join(','))
        .join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')

    link.href = url
    link.download = `booth-stall-inventory-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)

    // Fire-and-forget audit record — never blocks or fails the download.
    fetch('/api/admin/inventory/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rowCount: filteredRows.length,
        filters: {
          tab: stallCategoryTab,
          search,
          category: categoryFilter === ALL ? null : categoryFilter,
          status: statusFilter === ALL ? null : statusFilter,
          type: typeFilter === ALL ? null : typeFilter,
          direction: directionFilter === ALL ? null : directionFilter,
          feesPaidOnly
        }
      })
    }).catch(() => {})
  }

  return (
    <div className='flex flex-col gap-4'>
      <div className='grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5'>
        <Card
          role='button'
          tabIndex={0}
          onClick={() => { setStallCategoryTab('all'); setPage(1) }}
          onKeyDown={e => e.key === 'Enter' && (setStallCategoryTab('all'), setPage(1))}
          className={`shadow-xs border-slate-200/80 cursor-pointer transition hover:shadow-sm ${
            stallCategoryTab === 'all' ? 'ring-2 ring-[#0c2847]/30' : ''
          }`}
        >
          <CardContent className='pt-5 pb-5'>
            <p className='text-xs font-bold uppercase tracking-wider text-muted-foreground'>Total Units</p>
            <div className='flex items-baseline justify-between mt-1'>
              <p className='text-2xl font-black text-[#0c2847]'>{kpiCounts.total}</p>
              <span className='text-[11px] text-muted-foreground'>All Booths/Stalls</span>
            </div>
          </CardContent>
        </Card>

        <Card
          role='button'
          tabIndex={0}
          onClick={() => { setStallCategoryTab('available'); setPage(1) }}
          onKeyDown={e => e.key === 'Enter' && (setStallCategoryTab('available'), setPage(1))}
          className={`shadow-xs border-emerald-200/60 bg-emerald-50/20 cursor-pointer transition hover:shadow-sm ${
            stallCategoryTab === 'available' ? 'ring-2 ring-emerald-500/30' : ''
          }`}
        >
          <CardContent className='pt-5 pb-5'>
            <p className='text-xs font-bold uppercase tracking-wider text-emerald-800'>Available Units</p>
            <div className='flex items-baseline justify-between mt-1'>
              <p className='text-2xl font-black text-emerald-700'>{kpiCounts.available}</p>
              <span className='text-[11px] text-emerald-700/80'>Draw / Open</span>
            </div>
          </CardContent>
        </Card>

        <Card
          role='button'
          tabIndex={0}
          onClick={() => { setStallCategoryTab('direct'); setPage(1) }}
          onKeyDown={e => e.key === 'Enter' && (setStallCategoryTab('direct'), setPage(1))}
          className={`shadow-xs border-purple-200/70 bg-purple-50/30 cursor-pointer transition hover:shadow-sm ${
            stallCategoryTab === 'direct' ? 'ring-2 ring-purple-500/30' : ''
          }`}
        >
          <CardContent className='pt-5 pb-5'>
            <p className='text-xs font-bold uppercase tracking-wider text-purple-800'>Direct Allotment</p>
            <div className='flex items-baseline justify-between mt-1'>
              <p className='text-2xl font-black text-purple-700'>{kpiCounts.direct}</p>
              <span className='text-[11px] text-purple-700/80 font-medium'>Admin Allotted</span>
            </div>
          </CardContent>
        </Card>

        <Card
          role='button'
          tabIndex={0}
          onClick={() => { setStallCategoryTab('reserved'); setPage(1) }}
          onKeyDown={e => e.key === 'Enter' && (setStallCategoryTab('reserved'), setPage(1))}
          className={`shadow-xs border-amber-200/60 bg-amber-50/20 cursor-pointer transition hover:shadow-sm ${
            stallCategoryTab === 'reserved' ? 'ring-2 ring-amber-500/30' : ''
          }`}
        >
          <CardContent className='pt-5 pb-5'>
            <p className='text-xs font-bold uppercase tracking-wider text-amber-800'>Reserved</p>
            <div className='flex items-baseline justify-between mt-1'>
              <p className='text-2xl font-black text-amber-700'>{kpiCounts.reserved}</p>
              <span className='text-[11px] text-amber-700/80'>On Hold</span>
            </div>
          </CardContent>
        </Card>

        <Card
          role='button'
          tabIndex={0}
          onClick={() => setFeesPaidOnly(prev => !prev)}
          onKeyDown={e => e.key === 'Enter' && setFeesPaidOnly(prev => !prev)}
          className={`shadow-xs border-teal-200/60 bg-teal-50/20 cursor-pointer transition hover:shadow-sm ${
            feesPaidOnly ? 'ring-2 ring-teal-500/30' : ''
          }`}
        >
          <CardContent className='pt-5 pb-5'>
            <p className='text-xs font-bold uppercase tracking-wider text-teal-800'>Allotment Payments</p>
            <div className='flex items-baseline justify-between mt-1'>
              <p className='text-2xl font-black text-teal-700'>{kpiCounts.feesPaid}</p>
              <span className='text-[11px] text-teal-700/80'>Fees Paid</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
        <Card className='shadow-xs flex flex-col'>
          <CardHeader className='border-b bg-muted/40 py-3 shrink-0'>
            <CardTitle className='text-sm font-bold text-[#0c2847]'>Booths/Stalls by Category</CardTitle>
            <CardDescription className='text-xs'>Reflects the filters applied below. Click a row to filter by it.</CardDescription>
          </CardHeader>
          <CardContent className='flex flex-col gap-1 pt-4 max-h-72 overflow-y-auto pr-3'>
            <button
              type='button'
              onClick={() => setCategoryFilter(ALL)}
              className={`flex items-center justify-between text-sm py-1.5 px-2 rounded-md transition ${
                categoryFilter === ALL ? 'bg-[#0c2847] text-white font-bold' : 'hover:bg-muted text-slate-700'
              }`}
            >
              <span className='truncate pr-2'>All Categories</span>
              <span className={`font-bold shrink-0 ${categoryFilter === ALL ? 'text-white' : 'text-[#0c2847]'}`}>
                {filteredCategoryBreakdown.reduce((sum, [, count]) => sum + count, 0)}
              </span>
            </button>
            {filteredCategoryBreakdown.length === 0 ? (
              <p className='text-sm text-muted-foreground px-2'>No booth/stall units match these filters.</p>
            ) : (
              filteredCategoryBreakdown.map(([name, count]) => {
                const isSelected = categoryFilter.trim().toLowerCase() === name.trim().toLowerCase()

                return (
                  <button
                    type='button'
                    key={name}
                    onClick={() => setCategoryFilter(name)}
                    className={`flex items-center justify-between text-sm py-1.5 px-2 rounded-md transition ${
                      isSelected ? 'bg-[#0c2847] text-white font-bold' : 'hover:bg-muted text-slate-700'
                    }`}
                  >
                    <span className='truncate pr-2'>{name}</span>
                    <span className={`font-bold shrink-0 ${isSelected ? 'text-white' : 'text-[#0c2847]'}`}>{count}</span>
                  </button>
                )
              })
            )}
          </CardContent>
        </Card>

        <Card className='shadow-xs flex flex-col'>
          <CardHeader className='border-b bg-muted/40 py-3 shrink-0'>
            <CardTitle className='text-sm font-bold text-[#0c2847]'>Booths/Stalls by Direction</CardTitle>
            <CardDescription className='text-xs'>Reflects the filters applied below. Click a row to filter by it.</CardDescription>
          </CardHeader>
          <CardContent className='flex flex-col gap-1 pt-4 max-h-72 overflow-y-auto pr-3'>
            <button
              type='button'
              onClick={() => setDirectionFilter(ALL)}
              className={`flex items-center justify-between text-sm py-1.5 px-2 rounded-md transition ${
                directionFilter === ALL ? 'bg-[#0c2847] text-white font-bold' : 'hover:bg-muted text-slate-700'
              }`}
            >
              <span className='truncate pr-2'>All Directions</span>
              <span className={`font-bold shrink-0 ${directionFilter === ALL ? 'text-white' : 'text-[#0c2847]'}`}>
                {filteredDirectionBreakdown.reduce((sum, [, count]) => sum + count, 0)}
              </span>
            </button>
            {filteredDirectionBreakdown.length === 0 ? (
              <p className='text-sm text-muted-foreground px-2'>No booth/stall units match these filters.</p>
            ) : (
              filteredDirectionBreakdown.map(([direction, count]) => {
                const isSelected = directionFilter.trim().toLowerCase() === direction.trim().toLowerCase()

                return (
                  <button
                    type='button'
                    key={direction}
                    onClick={() => setDirectionFilter(direction)}
                    className={`flex items-center justify-between text-sm py-1.5 px-2 rounded-md transition ${
                      isSelected ? 'bg-[#0c2847] text-white font-bold' : 'hover:bg-muted text-slate-700'
                    }`}
                  >
                    <span className='truncate pr-2'>{direction}</span>
                    <span className={`font-bold shrink-0 ${isSelected ? 'text-white' : 'text-[#0c2847]'}`}>{count}</span>
                  </button>
                )
              })
            )}
          </CardContent>
        </Card>
      </div>

    <Card className='shadow-xs w-full min-w-0 overflow-hidden'>
      {/* Navigation Tabs with Live Counts */}
      <div className='border-b bg-muted/20 px-4 pt-2.5 pb-0'>
        <div className='flex gap-2 sm:gap-6 overflow-x-auto'>
          <button
            type='button'
            onClick={() => { setStallCategoryTab('all'); setPage(1) }}
            className={`pb-2.5 text-xs sm:text-sm font-semibold transition border-b-2 flex items-center gap-2 cursor-pointer shrink-0 ${
              stallCategoryTab === 'all'
                ? 'border-[#0c2847] text-[#0c2847]'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            All Booths/Stalls
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${
              stallCategoryTab === 'all' ? 'bg-[#0c2847] text-white' : 'bg-muted text-muted-foreground'
            }`}>
              {tabCounts.total}
            </span>
          </button>

          <button
            type='button'
            onClick={() => { setStallCategoryTab('available'); setPage(1) }}
            className={`pb-2.5 text-xs sm:text-sm font-semibold transition border-b-2 flex items-center gap-2 cursor-pointer shrink-0 ${
              stallCategoryTab === 'available'
                ? 'border-emerald-600 text-emerald-700 font-bold'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Available
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${
              stallCategoryTab === 'available' ? 'bg-emerald-600 text-white' : 'bg-emerald-100 text-emerald-800'
            }`}>
              {tabCounts.available}
            </span>
          </button>

          <button
            type='button'
            onClick={() => { setStallCategoryTab('allotted'); setPage(1) }}
            className={`pb-2.5 text-xs sm:text-sm font-semibold transition border-b-2 flex items-center gap-2 cursor-pointer shrink-0 ${
              stallCategoryTab === 'allotted'
                ? 'border-purple-600 text-purple-700 font-bold'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {simplifiedTabs ? 'Allotted' : 'Allotted by Draw'}
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${
              stallCategoryTab === 'allotted' ? 'bg-purple-600 text-white' : 'bg-purple-100 text-purple-800'
            }`}>
              {simplifiedTabs ? tabCounts.allottedCombined : tabCounts.allotted}
            </span>
          </button>

          {!simplifiedTabs && (
            <button
              type='button'
              onClick={() => { setStallCategoryTab('reserved'); setPage(1) }}
              className={`pb-2.5 text-xs sm:text-sm font-semibold transition border-b-2 flex items-center gap-2 cursor-pointer shrink-0 ${
                stallCategoryTab === 'reserved'
                  ? 'border-amber-600 text-amber-700 font-bold'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Reserved for Payment
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                stallCategoryTab === 'reserved' ? 'bg-amber-600 text-white' : 'bg-amber-100 text-amber-800'
              }`}>
                {tabCounts.reserved}
              </span>
            </button>
          )}

          {!simplifiedTabs && (
            <button
              type='button'
              onClick={() => { setStallCategoryTab('reserved_kdb'); setPage(1) }}
              className={`pb-2.5 text-xs sm:text-sm font-semibold transition border-b-2 flex items-center gap-2 cursor-pointer shrink-0 ${
                stallCategoryTab === 'reserved_kdb'
                  ? 'border-slate-600 text-slate-700 font-bold'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Reserved for KDB
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                stallCategoryTab === 'reserved_kdb' ? 'bg-slate-600 text-white' : 'bg-slate-200 text-slate-800'
              }`}>
                {tabCounts.reservedKdb}
              </span>
            </button>
          )}

          {!simplifiedTabs && (
            <button
              type='button'
              onClick={() => { setStallCategoryTab('reserved_general'); setPage(1) }}
              className={`pb-2.5 text-xs sm:text-sm font-semibold transition border-b-2 flex items-center gap-2 cursor-pointer shrink-0 ${
                stallCategoryTab === 'reserved_general'
                  ? 'border-cyan-600 text-cyan-700 font-bold'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Reserved
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                stallCategoryTab === 'reserved_general' ? 'bg-cyan-600 text-white' : 'bg-cyan-100 text-cyan-800'
              }`}>
                {tabCounts.reservedGeneral}
              </span>
            </button>
          )}

          {!simplifiedTabs && (
            <>
              <button
                type='button'
                onClick={() => { setStallCategoryTab('direct'); setPage(1) }}
                className={`pb-2.5 text-xs sm:text-sm font-semibold transition border-b-2 flex items-center gap-2 cursor-pointer shrink-0 ${
                  stallCategoryTab === 'direct'
                    ? 'border-indigo-600 text-indigo-700 font-bold'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                Direct Allotment
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                  stallCategoryTab === 'direct' ? 'bg-indigo-700 text-white' : 'bg-indigo-100 text-indigo-800'
                }`}>
                  {tabCounts.direct}
                </span>
              </button>

              <button
                type='button'
                onClick={() => { setStallCategoryTab('cancelled'); setPage(1) }}
                className={`pb-2.5 text-xs sm:text-sm font-semibold transition border-b-2 flex items-center gap-2 cursor-pointer shrink-0 ${
                  stallCategoryTab === 'cancelled'
                    ? 'border-red-600 text-red-700 font-bold'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                Cancelled
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                  stallCategoryTab === 'cancelled' ? 'bg-red-600 text-white' : 'bg-red-100 text-red-800'
                }`}>
                  {tabCounts.cancelled}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {reminderToast && (
        <div className='mx-6 my-3 p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-md text-xs font-medium flex items-center justify-between shadow-2xs'>
          <span className='flex items-center gap-2'>
            <CheckCircle2Icon className='size-4 text-emerald-600 shrink-0' />
            {reminderToast}
          </span>
          <button
            type='button'
            onClick={() => setReminderToast(null)}
            className='text-emerald-700 font-bold hover:text-emerald-950 px-1 text-sm'
          >
            ✕
          </button>
        </div>
      )}

      <CardHeader className='border-b bg-muted/40 py-4'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <div>
            <CardTitle className='text-base font-bold text-[#0c2847]'>Booth/Stall Units</CardTitle>
            <CardDescription className='text-xs'>
              {filteredRows.length} of {rows.length} units
            </CardDescription>
          </div>

          <div className='flex items-center gap-2'>
            {canManage && (
              <Dialog open={interchangeDialogOpen} onOpenChange={openValue => { setInterchangeDialogOpen(openValue); if (!openValue) resetInterchangeState() }}>
                <DialogTrigger render={<Button type='button' variant='outline' size='sm' className='gap-1.5' />}>
                  <ArrowLeftRightIcon className='size-3.5' /> Interchange Stalls
                </DialogTrigger>
                <DialogContent className='sm:max-w-md'>
                  <DialogHeader>
                    <DialogTitle>Interchange Two Booth/Stall Units</DialogTitle>
                    <DialogDescription>
                      Swaps whatever category and allottee each stall currently has — the stall&apos;s own number and
                      location never move. At least one of the two must currently have an allottee; interchanging
                      two empty/available stalls does nothing.
                    </DialogDescription>
                  </DialogHeader>

                  <div className='flex flex-col gap-3'>
                    <Field>
                      <FieldLabel htmlFor='interchange-first'>First Stall</FieldLabel>
                      <select
                        id='interchange-first'
                        className='border-input h-9 w-full rounded-md border bg-transparent px-2.5 text-sm'
                        value={interchangeFirstId}
                        onChange={e => setInterchangeFirstId(e.target.value)}
                      >
                        <option value=''>Select a stall…</option>
                        {interchangeEligibleRows.map(r => (
                          <option key={r.id} value={r.id} disabled={r.id === interchangeSecondId}>
                            {r.stallNumber} ({r.categoryName}{r.direction ? `, ${r.direction}` : ''}) —{' '}
                            {STATUS_CONFIG[r.status].label}
                            {r.applicationNumber ? ` (${r.applicationNumber})` : ''}
                          </option>
                        ))}
                      </select>
                    </Field>

                    <Field>
                      <FieldLabel htmlFor='interchange-second'>Second Stall</FieldLabel>
                      <select
                        id='interchange-second'
                        className='border-input h-9 w-full rounded-md border bg-transparent px-2.5 text-sm'
                        value={interchangeSecondId}
                        onChange={e => setInterchangeSecondId(e.target.value)}
                      >
                        <option value=''>Select a stall…</option>
                        {interchangeEligibleRows.map(r => (
                          <option key={r.id} value={r.id} disabled={r.id === interchangeFirstId}>
                            {r.stallNumber} ({r.categoryName}{r.direction ? `, ${r.direction}` : ''}) —{' '}
                            {STATUS_CONFIG[r.status].label}
                            {r.applicationNumber ? ` (${r.applicationNumber})` : ''}
                          </option>
                        ))}
                      </select>
                    </Field>

                    <Field>
                      <FieldLabel htmlFor='interchange-reason'>Reason for Interchange *</FieldLabel>
                      <Textarea
                        id='interchange-reason'
                        value={interchangeReason}
                        onChange={e => setInterchangeReason(e.target.value)}
                        placeholder='e.g. Applicant requested a corner stall swap'
                        rows={2}
                      />
                    </Field>

                    <div className='flex items-center gap-2'>
                      <Checkbox
                        id='interchange-notify'
                        checked={interchangeSendNotification}
                        onCheckedChange={checked => setInterchangeSendNotification(checked === true)}
                      />
                      <Label htmlFor='interchange-notify' className='text-xs font-normal'>
                        Notify affected applicant(s) via WhatsApp &amp; Email
                      </Label>
                    </div>

                    {interchangeError && (
                      <Alert variant='destructive'>
                        <AlertDescription>{interchangeError}</AlertDescription>
                      </Alert>
                    )}
                  </div>

                  <DialogFooter>
                    <Button type='button' variant='outline' onClick={() => setInterchangeDialogOpen(false)} disabled={isInterchanging}>
                      Cancel
                    </Button>
                    <Button
                      type='button'
                      onClick={handleInterchange}
                      disabled={
                        isInterchanging ||
                        !interchangeFirstId ||
                        !interchangeSecondId ||
                        interchangeFirstId === interchangeSecondId ||
                        !interchangeReason.trim() ||

                        // Both sides empty: nothing would actually change.
                        (!interchangeEligibleRows.find(r => r.id === interchangeFirstId)?.applicationId &&
                          !interchangeEligibleRows.find(r => r.id === interchangeSecondId)?.applicationId)
                      }
                    >
                      {isInterchanging && <Loader2Icon className='animate-spin' />}
                      Interchange
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            )}

            {canManage && deletableSelectedIds.length > 0 && (
              <div className='flex items-center gap-1.5'>
                <Select value={bulkStatus} onValueChange={value => setBulkStatus((value as ShopUnitRowData['status']) ?? bulkStatus)}>
                  <SelectTrigger size='sm' className='w-32'>
                    <SelectValue>{STATUS_CONFIG[bulkStatus].label}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {EDITABLE_EDIT_STATUSES.map(status => (
                      <SelectItem key={status} value={status}>
                        {STATUS_CONFIG[status].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button type='button' variant='outline' size='sm' onClick={handleBulkStatusUpdate} disabled={isBulkUpdatingStatus}>
                  {isBulkUpdatingStatus && <Loader2Icon className='animate-spin' />}
                  Set Status ({deletableSelectedIds.length})
                </Button>
              </div>
            )}

            {canSendReminder && selectedReminderApplicationIds.length > 0 && (
              <div className='flex items-center gap-1.5'>
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  className='gap-1.5 border-emerald-300 text-emerald-800 hover:bg-emerald-50'
                  onClick={handleBulkSendReminder}
                  disabled={isSendingBulkReminder}
                >
                  {isSendingBulkReminder ? <Loader2Icon className='size-3.5 animate-spin' /> : <BellRingIcon className='size-3.5' />}
                  Send Payment Reminder ({selectedReminderApplicationIds.length})
                </Button>
                {bulkReminderError && <span className='text-xs font-semibold text-destructive'>{bulkReminderError}</span>}
                {bulkReminderMessage && <span className='text-xs font-semibold text-emerald-700'>{bulkReminderMessage}</span>}
              </div>
            )}

            {canManage && selectedCancelableIds.length > 0 && (
              <Dialog open={bulkCancelOverdueDialogOpen} onOpenChange={setBulkCancelOverdueDialogOpen}>
                <DialogTrigger render={<Button type='button' variant='destructive' size='sm' className='gap-1.5' />}>
                  <BanIcon className='size-3.5' />
                  Cancel Allotment ({selectedCancelableIds.length})
                </DialogTrigger>
                <DialogContent className='sm:max-w-sm'>
                  <DialogHeader>
                    <DialogTitle>Cancel allotment for {selectedCancelableIds.length} stall(s)?</DialogTitle>
                    <DialogDescription>
                      This releases each stall back to Available and cancels the applicant&apos;s allotment — the
                      applicant will be notified by WhatsApp &amp; Email. This cannot be undone.
                    </DialogDescription>
                  </DialogHeader>

                  {bulkCancelOverdueError && (
                    <Alert variant='destructive'>
                      <AlertDescription>{bulkCancelOverdueError}</AlertDescription>
                    </Alert>
                  )}

                  <DialogFooter>
                    <Button type='button' variant='outline' onClick={() => setBulkCancelOverdueDialogOpen(false)} disabled={isBulkCancellingOverdue}>
                      Cancel
                    </Button>
                    <Button type='button' variant='destructive' onClick={handleBulkCancelOverdue} disabled={isBulkCancellingOverdue}>
                      {isBulkCancellingOverdue && <Loader2Icon className='animate-spin' />}
                      Confirm Cancel
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            )}

            {canManage && deletableSelectedIds.length > 0 && (
              <Dialog open={bulkDialogOpen} onOpenChange={setBulkDialogOpen}>
                <DialogTrigger render={<Button variant='destructive' size='sm' />}>
                  <Trash2Icon />
                  Delete {deletableSelectedIds.length} Selected
                </DialogTrigger>
                <DialogContent className='sm:max-w-sm'>
                  <DialogHeader>
                    <DialogTitle>Delete {deletableSelectedIds.length} stall(s)?</DialogTitle>
                    <DialogDescription>This permanently removes the selected booths/stalls from inventory. This cannot be undone.</DialogDescription>
                  </DialogHeader>

                  {error && (
                    <Alert variant='destructive'>
                      <AlertDescription>{error}</AlertDescription>
                    </Alert>
                  )}

                  <DialogFooter>
                    <Button type='button' variant='outline' onClick={() => setBulkDialogOpen(false)} disabled={isDeleting}>
                      Cancel
                    </Button>
                    <Button type='button' variant='destructive' onClick={handleBulkDelete} disabled={isDeleting}>
                      {isDeleting && <Loader2Icon className='animate-spin' />}
                      Delete
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            )}

            {canManage && (
              <Dialog
                open={addOpen}
                onOpenChange={open => {
                  setAddOpen(open)

                  if (!open) {
                    setAddForm(EMPTY_ADD_FORM)
                    setAddDirectAllotmentDocs([null, null, null])
                    setAddError(null)
                    setAddDirectMode('new')
                    setAddSelectedApp(null)
                    setAddAppSearchQuery('')
                    setAddAppSearchResults([])
                  }
                }}
              >
                <DialogTrigger render={<Button size='sm' />}>
                  <PlusIcon />
                  Add Booth/Stall
                </DialogTrigger>
                <DialogContent className='sm:max-w-3xl max-h-[92vh] overflow-y-auto'>
                  <DialogHeader>
                    <DialogTitle>Add Booth/Stall Unit</DialogTitle>
                    <DialogDescription>
                      Create a booth/stall unit in inventory. Optionally assign directly to an allottee.
                    </DialogDescription>
                  </DialogHeader>

                  {/* Allotment Guidelines Banner */}
                  <div className='rounded-lg border border-[#0c2847]/15 bg-[#0c2847]/[0.03] p-3 text-xs text-slate-800'>
                    <div className='flex items-center gap-2 font-semibold text-[#0c2847] mb-2'>
                      <InfoIcon className='size-4 text-[#0c2847] shrink-0' />
                      <span>Allotment Guidelines &amp; Rules</span>
                    </div>
                    <div className='grid gap-2 sm:grid-cols-3 text-[11px] leading-relaxed'>
                      <div className='rounded-md border border-slate-200/80 bg-white/90 p-2.5'>
                        <span className='font-bold text-[#0c2847] block mb-0.5'>Public / Draw Stalls</span>
                        <span className='text-slate-600'>Direct Allotment OFF: Stalls are pooled for verified applicants via the automated Draw Process.</span>
                      </div>
                      <div className='rounded-md border border-slate-200/80 bg-white/90 p-2.5'>
                        <span className='font-bold text-[#0c2847] block mb-0.5'>Direct Allotment</span>
                        <span className='text-slate-600'>Direct Allotment ON: Assigned directly to an organisation or applicant without participating in the public draw.</span>
                      </div>
                      <div className='rounded-md border border-slate-200/80 bg-white/90 p-2.5'>
                        <span className='font-bold text-[#0c2847] block mb-0.5'>Fee &amp; Allotment Letter</span>
                        <span className='text-slate-600'>If fee is ₹0, the official Allotment Letter is dispatched immediately. If fee &gt; ₹0, a secure payment link is sent first.</span>
                      </div>
                    </div>
                  </div>

                  <div className='grid gap-4 py-1'>
                    <div className='grid grid-cols-2 gap-3'>
                      <div className='grid gap-1.5'>
                        <Label htmlFor='add-stall-number'>Booth/Stall Number <span className='text-destructive'>*</span></Label>
                        <Input
                          id='add-stall-number'
                          value={addForm.stallNumber}
                          onChange={e => setAddForm(prev => ({ ...prev, stallNumber: e.target.value }))}
                          placeholder='e.g. A-101'
                        />
                      </div>

                      <div className='grid gap-1.5'>
                        <Label>Type <span className='text-destructive'>*</span></Label>
                        <Select
                          value={addForm.shopType || undefined}
                          onValueChange={value =>
                            setAddForm(prev => {
                              const shopType = (value as 'single' | 'double') ?? ''

                              return {
                                ...prev,
                                shopType,
                                emdAmount:
                                  prev.categoryMode === 'existing' && prev.categoryName
                                    ? resolveCategoryFeeRupees(categoryFeesByName, prev.categoryName, shopType)
                                    : prev.emdAmount
                              }
                            })
                          }
                        >
                          <SelectTrigger className='w-full'>
                            <SelectValue placeholder='Select type' />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value='single'>Single</SelectItem>
                            <SelectItem value='double'>Double</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className='grid gap-1.5'>
                      <div className='flex items-center justify-between'>
                        <Label>Category <span className='text-destructive'>*</span></Label>
                        <button
                          type='button'
                          onClick={() => setAddForm(prev => ({
                            ...prev,
                            categoryMode: prev.categoryMode === 'existing' ? 'new' : 'existing',
                            categoryName: '',
                            newCategoryName: '',
                            newCategoryFee: '',
                            emdAmount: ''
                          }))}
                          className='text-xs text-primary font-medium hover:underline'
                        >
                          {addForm.categoryMode === 'existing' ? '+ Create New Category' : '← Select Existing'}
                        </button>
                      </div>
                      {addForm.categoryMode === 'existing' ? (
                        <>
                          <Select
                            value={addForm.categoryName || undefined}
                            onValueChange={value =>
                              setAddForm(prev => ({
                                ...prev,
                                categoryName: value ?? '',
                                emdAmount: resolveCategoryFeeRupees(categoryFeesByName, value ?? '', prev.shopType)
                              }))
                            }
                          >
                            <SelectTrigger className='w-full'>
                              <SelectValue placeholder='Select category' />
                            </SelectTrigger>
                            <SelectContent>
                              {availableCategories.map(name => (
                                <SelectItem key={name} value={name}>
                                  {name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <p className='text-[11px] text-muted-foreground'>
                            Auto-filled from <strong>Settings &gt; Category Configuration</strong> below — stays editable if this stall needs a different amount.
                          </p>
                          <div className='grid gap-1.5 pt-1'>
                            <Label htmlFor='add-emd'>Stall Amount in ₹</Label>
                            <Input
                              id='add-emd'
                              type='number'
                              min='0'
                              value={addForm.emdAmount}
                              onChange={e => setAddForm(prev => ({ ...prev, emdAmount: e.target.value }))}
                              placeholder='0'
                            />
                          </div>
                        </>
                      ) : (
                        <div className='space-y-2.5'>
                          <Input
                            value={addForm.newCategoryName}
                            onChange={e => setAddForm(prev => ({ ...prev, newCategoryName: e.target.value }))}
                            placeholder='New Category Name (e.g. VIP Enclosure / Govt Pavilions)'
                            autoFocus
                          />
                          <div className='grid gap-1'>
                            <Label htmlFor='add-new-cat-fee' className='text-xs font-semibold'>
                              Initial Stall / Allotment Amount in ₹ (optional)
                            </Label>
                            <Input
                              id='add-new-cat-fee'
                              type='number'
                              min='0'
                              value={addForm.newCategoryFee}
                              onChange={e => setAddForm(prev => ({ ...prev, newCategoryFee: e.target.value }))}
                              placeholder='e.g. 30000'
                            />
                            <p className='text-[11px] text-muted-foreground'>
                              Note: You can manage and update category fees, GST, and payment deadlines anytime from <strong>Settings &gt; Category Configuration</strong>. Future stalls added to this category will automatically share this price.
                            </p>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className='grid gap-1.5'>
                      <Label htmlFor='add-direction'>Direction (optional)</Label>
                      <Input
                        id='add-direction'
                        value={addForm.direction}
                        onChange={e => setAddForm(prev => ({ ...prev, direction: e.target.value }))}
                        placeholder='e.g. North / Food Court Zone A'
                      />
                    </div>

                    {!addForm.isDirectAllotment && (
                      <div className='grid gap-1.5'>
                        <Label htmlFor='add-status'>Status</Label>
                        <Select
                          value={addForm.status}
                          onValueChange={value => setAddForm(prev => ({ ...prev, status: (value as AddStallFormState['status']) ?? prev.status }))}
                          disabled={addForm.categoryMode === 'new'}
                        >
                          <SelectTrigger id='add-status' size='sm'>
                            <SelectValue>{STATUS_CONFIG[addForm.status].label}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value='available'>Available</SelectItem>
                            <SelectItem value='reserved_for_direct_allotment'>Reserved for Direct Allotment</SelectItem>
                            <SelectItem value='reserved_for_kdb'>Reserved for KDB</SelectItem>
                            <SelectItem value='reserved_general'>Reserved</SelectItem>
                          </SelectContent>
                        </Select>
                        {addForm.categoryMode === 'new' && (
                          <p className='text-xs text-muted-foreground'>
                            A brand-new custom category&apos;s stalls are always &quot;Reserved for Direct Allotment&quot; — this can&apos;t be changed here.
                          </p>
                        )}
                      </div>
                    )}

                    <div className='rounded-lg border p-3.5 bg-slate-50/80 dark:bg-slate-900/40 space-y-3'>
                      <div className='flex items-center justify-between gap-3'>
                        <div className='space-y-0.5'>
                          <div className='flex items-center gap-2'>
                            <Label htmlFor='direct-allotment-toggle' className='font-semibold text-sm cursor-pointer text-[#0c2847] dark:text-slate-100'>
                              Direct Allotment
                            </Label>
                            {addForm.isDirectAllotment && (
                              <Badge className='bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200 border-purple-200 text-[10px] py-0 px-1.5'>
                                Admin Only
                              </Badge>
                            )}
                          </div>
                          <p className='text-xs text-muted-foreground'>
                            Directly assign this stall to an organisation / VIP without public application
                          </p>
                        </div>
                        <Switch
                          id='direct-allotment-toggle'
                          checked={addForm.isDirectAllotment}
                          onCheckedChange={checked => setAddForm(prev => ({ ...prev, isDirectAllotment: checked }))}
                        />
                      </div>

                      {addForm.isDirectAllotment && (
                        <div className='grid gap-3 pt-2.5 border-t border-slate-200 dark:border-slate-800'>
                          <div className='flex gap-2'>
                            <Button
                              type='button'
                              size='sm'
                              variant={addDirectMode === 'new' ? 'default' : 'outline'}
                              onClick={() => setAddDirectMode('new')}
                            >
                              New Allottee
                            </Button>
                            <Button
                              type='button'
                              size='sm'
                              variant={addDirectMode === 'existing' ? 'default' : 'outline'}
                              onClick={() => setAddDirectMode('existing')}
                            >
                              Existing Application
                            </Button>
                          </div>

                          {addDirectMode === 'existing' ? (
                            <div className='space-y-3'>
                              <div className='grid gap-1.5'>
                                <Label>Search Approved Application <span className='text-destructive'>*</span></Label>
                                <Input
                                  value={addAppSearchQuery}
                                  onChange={e => searchAddApprovedApplications(e.target.value)}
                                  placeholder='Search by IGM application number, mobile number, or name'
                                />
                                {addAppSearching && <p className='text-xs text-muted-foreground'>Searching…</p>}
                                {!addAppSearching && addAppSearchQuery.trim().length >= 3 && addAppSearchResults.length === 0 && (
                                  <p className='text-xs text-muted-foreground'>No approved application found.</p>
                                )}
                                {addAppSearchResults.length > 0 && (
                                  <div className='max-h-44 overflow-y-auto rounded-md border bg-background divide-y'>
                                    {addAppSearchResults.map(app => (
                                      <button
                                        key={app.id}
                                        type='button'
                                        onClick={() => {
                                          setAddSelectedApp(app)
                                          setAddAppSearchResults([])
                                        }}
                                        className='w-full px-3 py-2 text-left text-xs hover:bg-muted/60 flex items-center justify-between gap-2'
                                      >
                                        <div>
                                          <p className='font-semibold text-[#0c2847]'>
                                            {app.applicationNumber} — {app.representativeName}
                                          </p>
                                          <p className='text-muted-foreground'>
                                            {app.organisationName ? `${app.organisationName} • ` : ''}
                                            {app.mobileNumber} • {app.categoryName}
                                          </p>
                                        </div>
                                        <Badge variant='outline' className='text-[10px]'>Select</Badge>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>

                              {addSelectedApp && (
                                <div className='rounded-md border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs flex items-center justify-between gap-2'>
                                  <div>
                                    <p className='font-semibold text-emerald-900'>
                                      Selected: {addSelectedApp.applicationNumber} ({addSelectedApp.representativeName})
                                    </p>
                                    <p className='text-emerald-700'>
                                      {addSelectedApp.mobileNumber} • {addSelectedApp.categoryName}
                                    </p>
                                  </div>
                                  <Button
                                    type='button'
                                    size='sm'
                                    variant='ghost'
                                    className='h-7 px-2 text-xs'
                                    onClick={() => setAddSelectedApp(null)}
                                  >
                                    Change
                                  </Button>
                                </div>
                              )}
                            </div>
                          ) : (
                          <div className='grid gap-3'>
                          <div className='grid sm:grid-cols-2 gap-3'>
                            <div className='grid gap-1.5'>
                              <Label htmlFor='add-allottee-name' className='text-xs font-semibold'>
                                Organisation / Allottee Name <span className='text-destructive'>*</span>
                              </Label>
                              <Input
                                id='add-allottee-name'
                                value={addForm.allotteeName}
                                onChange={e => setAddForm(prev => ({ ...prev, allotteeName: e.target.value }))}
                                placeholder='e.g. Haryana Tourism / Dept of Forest'
                              />
                            </div>

                            <div className='grid gap-1.5'>
                              <Label htmlFor='add-father-name' className='text-xs font-semibold'>
                                Father&apos;s / Husband&apos;s Name <span className='text-destructive'>*</span>
                              </Label>
                              <Input
                                id='add-father-name'
                                value={addForm.fatherName}
                                onChange={e => setAddForm(prev => ({ ...prev, fatherName: e.target.value }))}
                                placeholder='e.g. Shri Ram Kumar'
                              />
                            </div>
                          </div>

                          <div className='grid gap-1.5'>
                            <Label htmlFor='add-aadhaar' className='text-xs font-semibold'>
                              Aadhaar Card Number (12 digits) <span className='text-destructive'>*</span>
                            </Label>
                            <Input
                              id='add-aadhaar'
                              maxLength={12}
                              value={addForm.aadhaarNumber}
                              onChange={e => setAddForm(prev => ({ ...prev, aadhaarNumber: e.target.value.replace(/\D/g, '').slice(0, 12) }))}
                              placeholder='12-digit Aadhaar'
                            />
                            <p className='text-[11px] text-muted-foreground'>
                              Official 12-digit UID of allottee for verification.
                            </p>
                          </div>

                          <div className='grid gap-1.5'>
                            <Label htmlFor='add-address' className='text-xs font-semibold'>
                              Complete Postal Address <span className='text-destructive'>*</span>
                            </Label>
                            <Input
                              id='add-address'
                              value={addForm.address}
                              onChange={e => setAddForm(prev => ({ ...prev, address: e.target.value }))}
                              placeholder='Building, Street, City, State, PIN'
                            />
                          </div>

                          <div className='grid sm:grid-cols-2 gap-3'>
                            <div className='grid gap-1.5'>
                              <Label htmlFor='add-mobile' className='text-xs font-semibold'>
                                Mobile Number (10 digits) <span className='text-destructive'>*</span>
                              </Label>
                              <Input
                                id='add-mobile'
                                maxLength={10}
                                value={addForm.mobileNumber}
                                onChange={e => setAddForm(prev => ({ ...prev, mobileNumber: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                                placeholder='e.g. 9876543210'
                              />
                            </div>

                            <div className='grid gap-1.5'>
                              <Label htmlFor='add-email' className='text-xs font-semibold'>
                                Email Address <span className='text-destructive'>*</span>
                              </Label>
                              <Input
                                id='add-email'
                                type='email'
                                value={addForm.email}
                                onChange={e => setAddForm(prev => ({ ...prev, email: e.target.value }))}
                                placeholder='allottee@example.com'
                              />
                            </div>
                          </div>

                          <div className='grid gap-1.5'>
                            <Label htmlFor='add-purpose' className='text-xs font-semibold'>
                              Purpose of Stall / Activity <span className='text-destructive'>*</span>
                            </Label>
                            <Input
                              id='add-purpose'
                              value={addForm.workPurpose}
                              onChange={e => setAddForm(prev => ({ ...prev, workPurpose: e.target.value }))}
                              placeholder='e.g. Handicraft exhibition &amp; sales'
                            />
                          </div>

                          <div className='grid gap-1.5'>
                            <Label htmlFor='add-notes' className='text-xs font-semibold'>
                              Allotment Note / Memo Ref (optional)
                            </Label>
                            <Textarea
                              id='add-notes'
                              rows={2}
                              value={addForm.notes}
                              onChange={e => setAddForm(prev => ({ ...prev, notes: e.target.value }))}
                              placeholder='e.g. Allotted as per DC Office Order #412'
                            />
                          </div>

                          {/* Only for a custom/draft category with no real public
                              apply form (see draftCategoryNames prop comment) —
                              per explicit request (2026-11-28): "ye only un cat
                              ke liye jo custom rahe, jinka koi form nahi banaya
                              tha humne". A category with a real apply form
                              already collects its own documents through the
                              normal application flow. */}
                          {addFormTargetsDraftCategory && (
                            <div className='grid gap-1.5'>
                              <Label className='text-xs font-semibold'>Supporting Documents (optional, up to 3)</Label>
                              <div className='grid sm:grid-cols-3 gap-2'>
                                {([0, 1, 2] as const).map(slot => {
                                  const file = addDirectAllotmentDocs[slot]

                                  return (
                                    <div key={slot} className='flex flex-col gap-1'>
                                      <label
                                        htmlFor={`add-doc-${slot}`}
                                        className='flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-slate-300 px-2 text-xs font-medium text-muted-foreground hover:bg-muted/40'
                                      >
                                        <UploadIcon className='size-3.5' />
                                        <span className='truncate'>{file ? file.name : `Document ${slot + 1}`}</span>
                                      </label>
                                      <input
                                        id={`add-doc-${slot}`}
                                        type='file'
                                        accept='application/pdf,image/jpeg,image/png'
                                        className='hidden'
                                        onChange={e => {
                                          const nextFile = e.target.files?.[0] ?? null

                                          setAddDirectAllotmentDocs(prev => {
                                            const next = [...prev] as typeof prev

                                            next[slot] = nextFile

                                            return next
                                          })
                                        }}
                                      />
                                      {file && (
                                        <button
                                          type='button'
                                          onClick={() =>
                                            setAddDirectAllotmentDocs(prev => {
                                              const next = [...prev] as typeof prev

                                              next[slot] = null

                                              return next
                                            })
                                          }
                                          className='flex items-center gap-1 self-start text-[11px] text-destructive hover:underline'
                                        >
                                          <XIcon className='size-3' /> Remove
                                        </button>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                              <p className='text-[11px] text-muted-foreground'>
                                PDF, JPG, or PNG, up to 15 MB each — e.g. ID proof, authorization letter, photo.
                              </p>
                            </div>
                          )}
                          </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {addError && (
                    <Alert variant='destructive'>
                      <AlertDescription>{addError}</AlertDescription>
                    </Alert>
                  )}

                  <DialogFooter>
                    <Button type='button' variant='outline' onClick={() => setAddOpen(false)} disabled={addSubmitting}>
                      Cancel
                    </Button>
                    <Button type='button' onClick={handleAddSubmit} disabled={addSubmitting}>
                      {addSubmitting && <Loader2Icon className='animate-spin' />}
                      {addForm.isDirectAllotment ? 'Create & Allot Stall' : 'Create Booth/Stall'}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            )}
          </div>
        </div>

        {bulkStatusError && (
          <Alert variant='destructive' className='mt-3'>
            <AlertDescription>{bulkStatusError}</AlertDescription>
          </Alert>
        )}

        {rows.length > 0 && (
          <div className='mt-3 flex flex-wrap items-center gap-2'>
            <Input
              placeholder='Search stall, category, application no… (e.g. 120-124)'
              value={search}
              onChange={e => setSearch(e.target.value)}
              className='h-8 w-52 text-sm'
            />

            <Select value={categoryFilter} onValueChange={value => setCategoryFilter(value ?? ALL)}>
              <SelectTrigger size='sm' className='w-56' title={categoryFilter === ALL ? undefined : categoryFilter}>
                {/* Rendering the label explicitly rather than relying on
                    SelectValue's automatic item lookup — that lookup was
                    showing the raw "__all__" sentinel value instead of "All
                    Categories" (reported live), since this base-ui version's
                    internal item registry wasn't resolving it correctly for
                    dynamically-mapped <SelectItem>s. Widened from w-44 to
                    w-56 and truncate added — a long category name like
                    "Artisan Card Holders" was clipping its last letter,
                    which looked like the filter had silently selected the
                    wrong (non-matching) value even though it hadn't. */}
                <SelectValue>
                  <span className='block truncate'>{categoryFilter === ALL ? 'All Categories' : categoryFilter}</span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All Categories</SelectItem>
                {availableCategories.map(name => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={value => setStatusFilter(value ?? ALL)}>
              <SelectTrigger size='sm' className='w-32'>
                <SelectValue>
                  {statusFilter === ALL ? 'All Statuses' : STATUS_CONFIG[statusFilter as ShopUnitRowData['status']].label}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All Statuses</SelectItem>
                {(Object.keys(STATUS_CONFIG) as Array<ShopUnitRowData['status']>).map(status => (
                  <SelectItem key={status} value={status}>
                    {STATUS_CONFIG[status].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={typeFilter} onValueChange={value => setTypeFilter(value ?? ALL)}>
              <SelectTrigger size='sm' className='w-28'>
                <SelectValue>
                  {typeFilter === ALL ? 'All Types' : typeFilter === 'single' ? 'Single' : 'Double'}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All Types</SelectItem>
                <SelectItem value='single'>Single</SelectItem>
                <SelectItem value='double'>Double</SelectItem>
              </SelectContent>
            </Select>

            <Select value={directionFilter} onValueChange={value => setDirectionFilter(value ?? ALL)}>
              <SelectTrigger size='sm' className='w-36'>
                <span className='truncate'>{directionFilter === ALL ? 'All Directions' : directionFilter}</span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All Directions</SelectItem>
                {directions.map(direction => (
                  <SelectItem key={direction} value={direction}>
                    {direction}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {hasActiveFilters && (
              <Button type='button' variant='ghost' size='sm' onClick={clearFilters}>
                Clear
              </Button>
            )}

            <Button type='button' variant='outline' size='sm' onClick={handleExportCsv} className='ml-auto'>
              <DownloadIcon />
              Export to CSV
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent className='p-0 w-full min-w-0'>
        {rows.length === 0 ? (
          <div className='py-16 text-center'>
            <StoreIcon className='mx-auto mb-2 size-8 text-muted-foreground/50' />
            <p className='text-sm font-semibold text-muted-foreground'>
              No booth/stall units yet.{canManage ? ' Import a CSV to get started.' : ''}
            </p>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className='py-16 text-center'>
            <StoreIcon className='mx-auto mb-2 size-8 text-muted-foreground/50' />
            <p className='text-sm font-semibold text-muted-foreground'>No booth/stall units match these filters.</p>
            <Button type='button' variant='link' size='sm' onClick={clearFilters}>
              Clear filters
            </Button>
          </div>
        ) : (
          <Table className='min-w-[1000px]'>
            <TableHeader>
              <TableRow>
                {canManage && (
                  <TableHead className='w-10'>
                    <Checkbox checked={allSelected} onCheckedChange={checked => toggleAll(checked === true)} aria-label='Select all' />
                  </TableHead>
                )}
                {([
                  ['stallNumber', 'Booth/Stall No.'],
                  ['shopType', 'Type'],
                  ['categoryName', 'Category'],
                  ['direction', 'Direction'],
                  ['amount', 'Stall Amount'],
                  ['status', 'Status']
                ] as [SortColumn, string][]).map(([column, label]) => (
                  <TableHead key={column}>
                    <button
                      type='button'
                      onClick={() => toggleSort(column)}
                      className='inline-flex items-center gap-1 hover:text-foreground'
                    >
                      {label}
                      {sortColumn === column ? (
                        sortDirection === 'asc' ? (
                          <ArrowUpIcon className='size-3' />
                        ) : (
                          <ArrowDownIcon className='size-3' />
                        )
                      ) : (
                        <ArrowUpDownIcon className='size-3 opacity-40' />
                      )}
                    </button>
                  </TableHead>
                ))}
                <TableHead>Allotted To</TableHead>
                <TableHead>
                  <button
                    type='button'
                    onClick={() => toggleSort('createdAt')}
                    className='inline-flex items-center gap-1 hover:text-foreground'
                  >
                    Created
                    {sortColumn === 'createdAt' ? (
                      sortDirection === 'asc' ? (
                        <ArrowUpIcon className='size-3' />
                      ) : (
                        <ArrowDownIcon className='size-3' />
                      )
                    ) : (
                      <ArrowUpDownIcon className='size-3 opacity-40' />
                    )}
                  </button>
                </TableHead>
                {canManage && <TableHead className='text-right min-w-[190px]'>Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.map(row => (
                <TableRow key={row.id}>
                  {canManage && (
                    <TableCell>
                      {!row.isCancelled && (
                        <Checkbox
                          checked={selectedIds.has(row.id)}
                          onCheckedChange={checked => toggleRow(row.id, checked === true)}
                          aria-label={`Select booth/stall ${row.stallNumber}`}
                        />
                      )}
                    </TableCell>
                  )}
                  <TableCell className='font-mono font-bold text-[#0c2847]'>{row.stallNumber}</TableCell>
                  <TableCell className='capitalize'>{row.shopType}</TableCell>
                  <TableCell>{row.categoryName}</TableCell>
                  <TableCell>{row.direction ?? '—'}</TableCell>
                  <TableCell>
                    <div className='flex flex-col gap-1'>
                      {(() => {
                        // An explicit "no payment recorded" admin flag always wins over
                        // whatever EMD/category fee the stall happens to carry — the whole
                        // point of the flag is that no money was tracked for THIS allotment,
                        // regardless of what the stall's normal fee would otherwise be.
                        if (row.allottedNoPaymentRecorded && row.status === 'allotted') {
                          return (
                            <Badge className='bg-slate-600 text-white text-[10px] px-1.5 py-0 w-fit font-medium'>
                              Payment in Bank
                            </Badge>
                          )
                        }

                        const amount =
                          row.emdAmountPaise && row.emdAmountPaise > 0
                            ? row.emdAmountPaise
                            : row.paymentAmountPaise && row.paymentAmountPaise > 0
                            ? row.paymentAmountPaise
                            : null

                        if (!row.isPaymentOverdue && !amount && row.status === 'allotted') {
                          return (
                            <Badge className='bg-slate-600 text-white text-[10px] px-1.5 py-0 w-fit font-medium'>
                              Free Allotment
                            </Badge>
                          )
                        }

                        return (
                          <span className='font-medium text-slate-800 dark:text-slate-200'>
                            {amount ? `₹${(amount / 100).toLocaleString('en-IN')}` : '—'}
                          </span>
                        )
                      })()}
                      {row.allotmentPaymentDeadlineAt && row.status === 'reserved' && (
                        <span
                          className={`text-[10px] font-semibold ${row.isPaymentOverdue ? 'text-red-600' : 'text-muted-foreground'}`}
                        >
                          Due on {new Date(row.allotmentPaymentDeadlineAt).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric'
                          })}
                        </span>
                      )}
                      {row.isPaymentOverdue && (
                        <Badge variant='destructive' className='bg-red-600 text-white text-[10px] px-1.5 py-0 w-fit gap-1 font-bold animate-pulse'>
                          <ClockIcon className='size-2.5' /> Overdue
                        </Badge>
                      )}
                      {!row.isPaymentOverdue && (row.paymentStatus === 'success' || row.paymentStatus === 'paid') && (
                        <Badge className='bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] px-1.5 py-0 w-fit gap-1 font-semibold'>
                          <CheckCircle2Icon className='size-2.5' /> Paid (₹{(((row.paymentAmountPaise && row.paymentAmountPaise > 0 ? row.paymentAmountPaise : row.emdAmountPaise) || 0) / 100).toLocaleString('en-IN')})
                        </Badge>
                      )}
                      {!row.isPaymentOverdue && (row.paymentStatus === 'pending' || row.paymentStatus === 'initiated') && (
                        <Badge className='bg-amber-500 hover:bg-amber-600 text-white text-[10px] px-1.5 py-0 w-fit gap-1 font-semibold'>
                          <ClockIcon className='size-2.5' /> Pending
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    {row.isCancelled || row.status === 'cancelled' ? (
                      <div className='flex flex-col gap-1'>
                        <Badge className='bg-red-100 text-red-800 border-red-300 w-fit font-bold'>
                          Cancelled
                        </Badge>
                        {row.cancelReason && (
                          <span className='text-[10px] text-muted-foreground truncate max-w-[130px]' title={row.cancelReason}>
                            {row.cancelReason}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className='flex flex-wrap items-center gap-1.5'>
                        <Badge className={STATUS_CONFIG[row.status].color}>{STATUS_CONFIG[row.status].label}</Badge>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className='text-xs'>
                    {row.applicationNumber ? (
                      <div className='flex flex-col gap-0.5'>
                        {row.applicationEncodedId ? (
                          <Link
                            href={`/admin/applications/${row.applicationEncodedId}`}
                            className='font-mono font-medium text-slate-800 dark:text-slate-200 hover:underline hover:text-[#0c2847]'
                          >
                            {row.applicationNumber}
                          </Link>
                        ) : (
                          <span className='font-mono font-medium text-slate-800 dark:text-slate-200'>{row.applicationNumber}</span>
                        )}
                        {row.isDirectAllotment && (
                          <span className='inline-flex items-center gap-1 text-[10px] text-purple-700 font-semibold'>
                            <span className='size-1.5 rounded-full bg-purple-600'></span> Direct Allotment
                          </span>
                        )}
                      </div>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell className='text-xs text-muted-foreground whitespace-nowrap'>
                    {new Date(row.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </TableCell>
                  {canManage && (
                    <TableCell>
                      <div className='flex flex-nowrap items-center gap-1 justify-end min-w-[170px]'>
                        {/* Actions dropdown: Re-allocate, Cancel, Reminder, and the
                            Downloads (Application/Receipt/Letter) submenu items — grouped
                            into one menu so the row's visible buttons never wrap onto a
                            second line regardless of how many are applicable at once. */}
                        {(() => {
                          const hasReceipt = Boolean(
                            row.applicationId && (row.paymentStatus === 'success' || row.paymentStatus === 'paid')
                          )

                          const hasLetter = Boolean(
                            row.applicationId &&
                              !row.isCancelled &&
                              row.status !== 'cancelled' &&
                              (row.status === 'allotted' ||
                                row.paymentStatus === 'success' ||
                                row.paymentStatus === 'paid' ||
                                (row.isDirectAllotment && !row.paymentAmountPaise))
                          )

                          const hasApplication = Boolean(row.applicationId)
                          const canReallocate = row.isCancelled || row.status === 'cancelled'

                          // A stall "Reserved for Payment" with an active
                          // direct allotment (payment still pending) must
                          // also be cancellable — not just a fully
                          // 'allotted' one — otherwise an admin can never
                          // back out of a direct allotment before its
                          // payment completes.
                          const canCancel =
                            !row.isCancelled &&
                            row.status !== 'cancelled' &&
                            (row.status === 'allotted' || (row.status === 'reserved' && Boolean(row.applicationId)))

                          const canRemind = Boolean(
                            row.applicationId &&
                              !row.isCancelled &&
                              row.status !== 'cancelled' &&
                              (row.paymentStatus === 'pending' ||
                                row.paymentStatus === 'initiated' ||
                                row.isPaymentOverdue ||
                                row.status === 'reserved')
                          )

                          if (!hasReceipt && !hasLetter && !hasApplication && !canReallocate && !canCancel && !canRemind) {
                            return null
                          }

                          return (
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                render={
                                  <Button
                                    type='button'
                                    variant='outline'
                                    size='sm'
                                    className='h-7 px-2 text-xs font-medium text-slate-700 border-slate-300 hover:bg-slate-50 gap-1 shrink-0'
                                  >
                                    Actions <ChevronDownIcon className='size-3' />
                                  </Button>
                                }
                              />
                              <DropdownMenuContent align='end' className='w-52'>
                                {canReallocate && (
                                  <DropdownMenuItem
                                    className='whitespace-nowrap text-purple-700'
                                    onClick={() => openDirectAllotRowDialog(row)}
                                  >
                                    <UserPlusIcon className='size-3.5' /> Re-allocate
                                  </DropdownMenuItem>
                                )}
                                {canCancel && (
                                  <DropdownMenuItem
                                    className='whitespace-nowrap text-red-600'
                                    onClick={() => {
                                      setCancelError(null)
                                      setCancelReason('')
                                      setCancelSendNotification(true)
                                      setCancellingAllotmentRow(row)
                                    }}
                                  >
                                    <BanIcon className='size-3.5' /> Cancel Allotment
                                  </DropdownMenuItem>
                                )}
                                {canRemind && (
                                  <DropdownMenuItem
                                    className='whitespace-nowrap text-amber-700'
                                    disabled={isSendingReminder === row.id}
                                    onClick={() => handleSendReminder(row)}
                                  >
                                    {isSendingReminder === row.id ? (
                                      <Loader2Icon className='size-3.5 animate-spin' />
                                    ) : (
                                      <BellRingIcon className='size-3.5' />
                                    )}
                                    Send Reminder
                                  </DropdownMenuItem>
                                )}
                                {hasApplication && (
                                  <DropdownMenuItem
                                    className='whitespace-nowrap'
                                    render={
                                      <a
                                        href={`/api/admin/applications/${row.applicationId}/summary/pdf`}
                                        target='_blank'
                                        rel='noopener noreferrer'
                                      />
                                    }
                                  >
                                    <FileTextIcon className='size-3.5' /> Application Form
                                  </DropdownMenuItem>
                                )}
                                {hasReceipt && (
                                  <DropdownMenuItem
                                    className='whitespace-nowrap'
                                    render={
                                      <a
                                        href={`/api/admin/applications/${row.applicationId}/receipt/pdf`}
                                        target='_blank'
                                        rel='noopener noreferrer'
                                      />
                                    }
                                  >
                                    <PrinterIcon className='size-3.5' /> Payment Receipt
                                  </DropdownMenuItem>
                                )}
                                {hasLetter && (
                                  <DropdownMenuItem
                                    className='whitespace-nowrap'
                                    render={
                                      <a
                                        href={`/api/admin/applications/${row.applicationId}/allotment-letter/pdf`}
                                        target='_blank'
                                        rel='noopener noreferrer'
                                      />
                                    }
                                  >
                                    <FileTextIcon className='size-3.5' /> Allotment Letter
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )
                        })()}

                        {/* History: always visible, icon-only */}
                        <Button
                          type='button'
                          variant='ghost'
                          size='icon'
                          className='size-7 text-slate-600 hover:bg-slate-100 hover:text-slate-900 shrink-0'
                          title='View Stall History Timeline'
                          onClick={() => openHistoryDialog(row)}
                        >
                          <HistoryIcon className='size-3.5' />
                        </Button>

                        {/* Edit & Delete: always rendered (disabled, not hidden, for
                            allotted stalls) so every row keeps the same icon count and
                            row heights stay consistent down the table. A cancelled
                            ALLOTMENT (row.isCancelled) is practically available again —
                            cancelling resets shop_units.status to 'available' (see
                            cancel-allotment.ts and the interchangeEligibleRows comment
                            above) — so it's editable/deletable like any other available
                            stall; only a currently-allotted stall is actually blocked
                            (matches the API's own check in
                            api/admin/inventory/[id]/route.ts). Confirmed live,
                            2026-12-04. */}
                        <Button
                          type='button'
                          variant='ghost'
                          size='icon'
                          disabled={row.status === 'allotted'}
                          className='size-7 text-muted-foreground hover:bg-slate-100 hover:text-[#0c2847] shrink-0 disabled:opacity-30'
                          title={row.status === 'allotted' ? 'Cannot edit an allotted stall' : 'Edit Stall Details'}
                          onClick={() => openEditDialog(row)}
                        >
                          <PencilIcon className='size-3.5' />
                        </Button>
                        <Button
                          type='button'
                          variant='ghost'
                          size='icon'
                          disabled={row.status === 'allotted'}
                          className='size-7 text-red-600 hover:bg-red-50 hover:text-red-700 shrink-0 disabled:opacity-30 disabled:text-red-600'
                          title={row.status === 'allotted' ? 'Cannot delete an allotted stall' : 'Delete Stall'}
                          onClick={() => {
                            setError(null)
                            setDeletingSingle(row)
                          }}
                        >
                          <Trash2Icon className='size-3.5' />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {filteredRows.length > 0 && (
          <div className='flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm'>
            <p className='text-xs text-muted-foreground'>
              Showing{' '}
              <span className='font-semibold text-slate-700'>
                {pageSize === 'all' ? 1 : (currentPage - 1) * pageSize + 1}
              </span>
              –
              <span className='font-semibold text-slate-700'>
                {pageSize === 'all' ? filteredRows.length : Math.min(currentPage * pageSize, filteredRows.length)}
              </span>{' '}
              of <span className='font-semibold text-slate-700'>{filteredRows.length}</span>
            </p>

            <div className='flex items-center gap-3'>
              <div className='flex items-center gap-1.5'>
                <span className='text-xs text-muted-foreground'>Rows per page</span>
                <Select
                  value={String(pageSize)}
                  onValueChange={value => {
                    setPageSize(value === 'all' ? 'all' : Number(value))
                    setPage(1)
                  }}
                >
                  <SelectTrigger size='sm' className='h-8 w-[84px]'>
                    <SelectValue>{pageSize === 'all' ? 'All' : String(pageSize)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZE_OPTIONS.map(size => (
                      <SelectItem key={size} value={String(size)}>
                        {size}
                      </SelectItem>
                    ))}
                    <SelectItem value='all'>All</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {pageSize !== 'all' && totalPages > 1 && (
                <div className='flex items-center gap-2'>
                  <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    disabled={currentPage <= 1}
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                  >
                    <ChevronLeftIcon className='size-3.5' /> Previous
                  </Button>
                  <span className='px-2 text-xs font-semibold text-muted-foreground'>
                    Page {currentPage} of {totalPages}
                  </span>
                  <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    disabled={currentPage >= totalPages}
                    onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  >
                    Next <ChevronRightIcon className='size-3.5' />
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </CardContent>

      <Dialog open={!!deletingSingle} onOpenChange={open => !open && setDeletingSingle(null)}>
        <DialogContent className='sm:max-w-sm'>
          <DialogHeader>
            <DialogTitle>Delete Stall {deletingSingle?.stallNumber}?</DialogTitle>
            <DialogDescription>This permanently removes this booth/stall from inventory. This cannot be undone.</DialogDescription>
          </DialogHeader>

          {error && (
            <Alert variant='destructive'>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button type='button' variant='outline' onClick={() => setDeletingSingle(null)} disabled={isDeleting}>
              Cancel
            </Button>
            <Button type='button' variant='destructive' onClick={handleSingleDelete} disabled={isDeleting}>
              {isDeleting && <Loader2Icon className='animate-spin' />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editingRow} onOpenChange={open => !open && setEditingRow(null)}>
        <DialogContent className='sm:max-w-3xl max-h-[92vh] overflow-y-auto'>
          <DialogHeader>
            <DialogTitle>Edit Booth/Stall Unit {editingRow?.stallNumber}</DialogTitle>
            <DialogDescription>Update this booth/stall unit&apos;s details and allotment configuration.</DialogDescription>
          </DialogHeader>

          {/* Allotment Guidelines Banner */}
          <div className='rounded-lg border border-[#0c2847]/15 bg-[#0c2847]/[0.03] p-3 text-xs text-slate-800'>
            <div className='flex items-center gap-2 font-semibold text-[#0c2847] mb-2'>
              <InfoIcon className='size-4 text-[#0c2847] shrink-0' />
              <span>Editing Guidelines &amp; Rules</span>
            </div>
            <div className='grid gap-2 sm:grid-cols-3 text-[11px] leading-relaxed'>
              <div className='rounded-md border border-slate-200/80 bg-white/90 p-2.5'>
                <span className='font-bold text-[#0c2847] block mb-0.5'>Stall Details</span>
                <span className='text-slate-600'>Update stall number, type, category, and physical location direction.</span>
              </div>
              <div className='rounded-md border border-slate-200/80 bg-white/90 p-2.5'>
                <span className='font-bold text-[#0c2847] block mb-0.5'>Fee Protection</span>
                <span className='text-slate-600'>Stall fee is protected once allotted. Modifying stall details maintains financial audit history.</span>
              </div>
              <div className='rounded-md border border-slate-200/80 bg-white/90 p-2.5'>
                <span className='font-bold text-[#0c2847] block mb-0.5'>Direct Allotment in Edit</span>
                <span className='text-slate-600'>Available stalls can be assigned directly. If fee is ₹0, the Allotment Letter is issued immediately.</span>
              </div>
            </div>
          </div>

          <div className='grid gap-4 py-1'>
            <div className='grid grid-cols-2 gap-3'>
              <div className='grid gap-1.5'>
                <Label htmlFor='edit-stall-number'>Booth/Stall Number <span className='text-destructive'>*</span></Label>
                <Input
                  id='edit-stall-number'
                  value={editForm.stallNumber}
                  onChange={e => setEditForm(prev => ({ ...prev, stallNumber: e.target.value }))}
                  placeholder='e.g. A-101'
                />
              </div>

              <div className='grid gap-1.5'>
                <Label>Type <span className='text-destructive'>*</span></Label>
                <Select
                  value={editForm.shopType || undefined}
                  disabled={Boolean(
                    editingRow?.status === 'allotted' ||
                    editingRow?.paymentStatus === 'success' ||
                    editingRow?.paymentStatus === 'paid' ||
                    editingRow?.isDirectAllotment
                  )}
                  onValueChange={value =>
                    setEditForm(prev => {
                      const shopType = (value as 'single' | 'double') ?? ''

                      return {
                        ...prev,
                        shopType,
                        emdAmount: prev.categoryName
                          ? resolveCategoryFeeRupees(categoryFeesByName, prev.categoryName, shopType)
                          : prev.emdAmount
                      }
                    })
                  }
                >
                  <SelectTrigger className='w-full'>
                    <SelectValue placeholder='Select type' />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value='single'>Single</SelectItem>
                    <SelectItem value='double'>Double</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className='grid gap-1.5'>
              <div className='flex items-center justify-between'>
                <Label>Category <span className='text-destructive'>*</span></Label>
                {!Boolean(
                  editingRow?.status === 'allotted' ||
                  editingRow?.paymentStatus === 'success' ||
                  editingRow?.paymentStatus === 'paid' ||
                  editingRow?.isDirectAllotment
                ) && (
                  <button
                    type='button'
                    onClick={() => setEditForm(prev => ({
                      ...prev,
                      categoryMode: prev.categoryMode === 'existing' ? 'new' : 'existing',
                      categoryName: '',
                      newCategoryName: '',
                      newCategoryFee: '',
                      emdAmount: ''
                    }))}
                    className='text-xs text-primary font-medium hover:underline'
                  >
                    {editForm.categoryMode === 'existing' ? '+ Create New Category' : '← Select Existing'}
                  </button>
                )}
              </div>
              {editForm.categoryMode === 'existing' ? (
                <>
                  <Select
                    value={editForm.categoryName || undefined}
                    disabled={Boolean(
                      editingRow?.status === 'allotted' ||
                      editingRow?.paymentStatus === 'success' ||
                      editingRow?.paymentStatus === 'paid' ||
                      editingRow?.isDirectAllotment
                    )}
                    onValueChange={value =>
                      setEditForm(prev => ({
                        ...prev,
                        categoryName: value ?? '',
                        emdAmount: resolveCategoryFeeRupees(categoryFeesByName, value ?? '', prev.shopType)
                      }))
                    }
                  >
                    <SelectTrigger className='w-full'>
                      <SelectValue placeholder='Select category' />
                    </SelectTrigger>
                    <SelectContent>
                      {availableCategories.map(name => (
                        <SelectItem key={name} value={name}>
                          {name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className='text-[11px] text-muted-foreground'>
                    Changing category auto-fills the Stall Amount below from that category's configured fee — stays editable.
                  </p>
                </>
              ) : (
                <div className='space-y-2.5'>
                  <Input
                    value={editForm.newCategoryName}
                    onChange={e => setEditForm(prev => ({ ...prev, newCategoryName: e.target.value }))}
                    placeholder='New Category Name (e.g. VIP Enclosure / Govt Pavilions)'
                    autoFocus
                  />
                  <div className='grid gap-1'>
                    <Label htmlFor='edit-new-cat-fee' className='text-xs font-semibold'>
                      Initial Stall / Allotment Amount in ₹ (optional)
                    </Label>
                    <Input
                      id='edit-new-cat-fee'
                      type='number'
                      min='0'
                      value={editForm.newCategoryFee}
                      onChange={e => setEditForm(prev => ({ ...prev, newCategoryFee: e.target.value }))}
                      placeholder='e.g. 30000'
                    />
                    <p className='text-[11px] text-muted-foreground'>
                      Note: You can manage and update category fees, GST, and payment deadlines anytime from <strong>Settings &gt; Category Configuration</strong>. Future stalls added to this category will automatically share this price.
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className='grid gap-1.5'>
              <Label htmlFor='edit-direction'>Direction (optional)</Label>
              <Input
                id='edit-direction'
                value={editForm.direction}
                onChange={e => setEditForm(prev => ({ ...prev, direction: e.target.value }))}
                placeholder='e.g. North / Food Court Zone A'
              />
            </div>

            <div className='grid gap-1.5'>
              <div className='flex items-center justify-between'>
                <Label htmlFor='edit-emd'>Stall Amount in ₹</Label>
                {Boolean(
                  editingRow?.status === 'allotted' ||
                  editingRow?.paymentStatus === 'success' ||
                  editingRow?.paymentStatus === 'paid' ||
                  editingRow?.isDirectAllotment
                ) && (
                  <span className='text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded'>
                    Locked
                  </span>
                )}
              </div>
              <Input
                id='edit-emd'
                type='number'
                min='0'
                value={editForm.emdAmount}
                disabled={Boolean(
                  editingRow?.status === 'allotted' ||
                  editingRow?.paymentStatus === 'success' ||
                  editingRow?.paymentStatus === 'paid' ||
                  editingRow?.isDirectAllotment
                )}
                onChange={e => setEditForm(prev => ({ ...prev, emdAmount: e.target.value }))}
                className={
                  editingRow?.status === 'allotted' ||
                  editingRow?.paymentStatus === 'success' ||
                  editingRow?.paymentStatus === 'paid' ||
                  editingRow?.isDirectAllotment
                    ? 'bg-muted/60 text-muted-foreground cursor-not-allowed'
                    : ''
                }
              />
              {Boolean(
                editingRow?.status === 'allotted' ||
                editingRow?.paymentStatus === 'success' ||
                editingRow?.paymentStatus === 'paid' ||
                editingRow?.isDirectAllotment
              ) ? (
                <p className='text-[11px] text-amber-700 font-medium'>
                  Payment amount is fixed and cannot be modified once assigned or allotted.
                </p>
              ) : (
                <p className='text-[11px] text-muted-foreground'>
                  Leave blank or 0 if stall amount is set by category.
                </p>
              )}
            </div>

            {editingRow?.status !== 'allotted' && (
              <div className='grid gap-1.5'>
                <Label>Status</Label>
                <Select
                  value={editForm.status}
                  onValueChange={value =>
                    setEditForm(prev => ({ ...prev, status: (value as ShopUnitRowData['status']) ?? prev.status }))
                  }
                >
                  <SelectTrigger className='w-full'>
                    <SelectValue>{STATUS_CONFIG[editForm.status].label}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {/* "Available" used to be hidden here for a non-public
                        (auto-created, draft) category's stall — such a
                        category's stalls are for Direct Allotment only by
                        definition, since it was never set up with the fees/
                        guidelines/schedule a public application needs. Shown
                        unconditionally now (per explicit request, 2026-12-03)
                        to match the bulk status-change dropdown, which never
                        had this filter. */}
                    {EDITABLE_EDIT_STATUSES.map(status => (
                      <SelectItem key={status} value={status}>
                        {STATUS_CONFIG[status].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Direct Allotment Section — shown for Available stalls, and for
                stalls already marked "Reserved for Direct Allotment" (that
                status exists specifically so this section stays reachable
                for them, per explicit request). */}
            {(editingRow?.status === 'available' || editingRow?.status === 'reserved_for_direct_allotment') && (
              <div className='rounded-lg border p-3.5 bg-slate-50/80 dark:bg-slate-900/40 space-y-3'>
                <div className='flex items-center justify-between gap-3'>
                  <div className='space-y-0.5'>
                    <div className='flex items-center gap-2'>
                      <Label htmlFor='edit-direct-allotment-toggle' className='font-semibold text-sm cursor-pointer text-[#0c2847] dark:text-slate-100'>
                        Direct Allotment
                      </Label>
                      {editForm.isDirectAllotment && (
                        <Badge className='bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200 border-purple-200 text-[10px] py-0 px-1.5'>
                          Admin Only
                        </Badge>
                      )}
                    </div>
                    <p className='text-xs text-muted-foreground'>
                      Directly assign this stall to an organisation / VIP without public application
                    </p>
                  </div>
                  <Switch
                    id='edit-direct-allotment-toggle'
                    checked={editForm.isDirectAllotment}
                    onCheckedChange={checked => setEditForm(prev => ({ ...prev, isDirectAllotment: checked }))}
                  />
                </div>

                {editForm.isDirectAllotment && (
                  <div className='space-y-3 pt-2 border-t'>
                    <div className='flex gap-2'>
                      <Button
                        type='button'
                        size='sm'
                        variant={editDirectMode === 'new' ? 'default' : 'outline'}
                        onClick={() => setEditDirectMode('new')}
                      >
                        New Allottee
                      </Button>
                      <Button
                        type='button'
                        size='sm'
                        variant={editDirectMode === 'existing' ? 'default' : 'outline'}
                        onClick={() => setEditDirectMode('existing')}
                      >
                        Existing Application
                      </Button>
                    </div>

                    {editDirectMode === 'existing' ? (
                      <div className='space-y-3'>
                        <div className='grid gap-1.5'>
                          <Label>Search Approved Application <span className='text-destructive'>*</span></Label>
                          <Input
                            value={editAppSearchQuery}
                            onChange={e => searchEditApprovedApplications(e.target.value)}
                            placeholder='Search by IGM application number, mobile number, or name'
                          />
                          {editAppSearching && <p className='text-xs text-muted-foreground'>Searching…</p>}
                          {!editAppSearching && editAppSearchQuery.trim().length >= 3 && editAppSearchResults.length === 0 && (
                            <p className='text-xs text-muted-foreground'>No approved application found.</p>
                          )}
                          {editAppSearchResults.length > 0 && (
                            <div className='max-h-44 overflow-y-auto rounded-md border bg-background divide-y'>
                              {editAppSearchResults.map(app => (
                                <button
                                  key={app.id}
                                  type='button'
                                  onClick={() => {
                                    setEditSelectedApp(app)
                                    setEditAppSearchResults([])
                                  }}
                                  className='w-full px-3 py-2 text-left text-xs hover:bg-muted/60 flex items-center justify-between gap-2'
                                >
                                  <div>
                                    <p className='font-semibold text-[#0c2847]'>
                                      {app.applicationNumber} — {app.representativeName}
                                    </p>
                                    <p className='text-muted-foreground'>
                                      {app.organisationName ? `${app.organisationName} • ` : ''}
                                      {app.mobileNumber} • {app.categoryName}
                                    </p>
                                  </div>
                                  <Badge variant='outline' className='text-[10px]'>Select</Badge>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {editSelectedApp && (
                          <div className='rounded-md border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs flex items-center justify-between gap-2'>
                            <div>
                              <p className='font-semibold text-emerald-900'>
                                Selected: {editSelectedApp.applicationNumber} ({editSelectedApp.representativeName})
                              </p>
                              <p className='text-emerald-700'>
                                {editSelectedApp.mobileNumber} • {editSelectedApp.categoryName}
                              </p>
                            </div>
                            <Button
                              type='button'
                              size='sm'
                              variant='ghost'
                              className='h-7 px-2 text-xs'
                              onClick={() => setEditSelectedApp(null)}
                            >
                              Change
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <>
                    <div className='grid grid-cols-2 gap-3'>
                      <div className='grid gap-1.5'>
                        <Label htmlFor='edit-allottee-name'>Organisation / Allottee Name <span className='text-destructive'>*</span></Label>
                        <Input
                          id='edit-allottee-name'
                          value={editForm.allotteeName}
                          onChange={e => setEditForm(prev => ({ ...prev, allotteeName: e.target.value }))}
                          placeholder='e.g. Haryana Handlooms / Artisan Name'
                        />
                      </div>
                      <div className='grid gap-1.5'>
                        <Label htmlFor='edit-father-name'>Father&apos;s / Husband&apos;s Name <span className='text-destructive'>*</span></Label>
                        <Input
                          id='edit-father-name'
                          value={editForm.fatherName}
                          onChange={e => setEditForm(prev => ({ ...prev, fatherName: e.target.value }))}
                          placeholder='e.g. Ramesh Kumar'
                        />
                      </div>
                    </div>

                    <div className='grid grid-cols-2 gap-3'>
                      <div className='grid gap-1.5'>
                        <Label htmlFor='edit-aadhaar-number'>Aadhaar Number (12 digits) <span className='text-destructive'>*</span></Label>
                        <Input
                          id='edit-aadhaar-number'
                          value={editForm.aadhaarNumber}
                          maxLength={12}
                          onChange={e => setEditForm(prev => ({ ...prev, aadhaarNumber: e.target.value.replace(/\D/g, '') }))}
                          placeholder='12-digit UID'
                        />
                      </div>
                      <div className='grid gap-1.5'>
                        <Label htmlFor='edit-mobile-number'>Mobile Number <span className='text-destructive'>*</span></Label>
                        <Input
                          id='edit-mobile-number'
                          value={editForm.mobileNumber}
                          maxLength={10}
                          onChange={e => setEditForm(prev => ({ ...prev, mobileNumber: e.target.value.replace(/\D/g, '') }))}
                          placeholder='10-digit mobile'
                        />
                      </div>
                    </div>

                    <div className='grid grid-cols-2 gap-3'>
                      <div className='grid gap-1.5'>
                        <Label htmlFor='edit-email'>Email Address <span className='text-destructive'>*</span></Label>
                        <Input
                          id='edit-email'
                          type='email'
                          value={editForm.email}
                          onChange={e => setEditForm(prev => ({ ...prev, email: e.target.value }))}
                          placeholder='applicant@example.com'
                        />
                      </div>
                      <div className='grid gap-1.5'>
                        <Label htmlFor='edit-work-purpose'>Purpose of Stall / Activity <span className='text-destructive'>*</span></Label>
                        <Input
                          id='edit-work-purpose'
                          value={editForm.workPurpose}
                          onChange={e => setEditForm(prev => ({ ...prev, workPurpose: e.target.value }))}
                          placeholder='e.g. Handloom exhibition / food stall'
                        />
                      </div>
                    </div>

                    <div className='grid gap-1.5'>
                      <Label htmlFor='edit-address'>Full Postal Address <span className='text-destructive'>*</span></Label>
                      <Textarea
                        id='edit-address'
                        rows={2}
                        value={editForm.address}
                        onChange={e => setEditForm(prev => ({ ...prev, address: e.target.value }))}
                        placeholder='House/Shop No., Street, City, State, PIN'
                      />
                    </div>

                    <div className='grid gap-1.5'>
                      <Label htmlFor='edit-notes'>Admin Notes / Remarks (optional)</Label>
                      <Input
                        id='edit-notes'
                        value={editForm.notes}
                        onChange={e => setEditForm(prev => ({ ...prev, notes: e.target.value }))}
                        placeholder='Any administrative reference or note'
                      />
                    </div>

                    <div className='flex items-center justify-between rounded-md border p-2.5 bg-background'>
                      <div className='space-y-0.5'>
                        <Label htmlFor='edit-send-notif' className='text-xs font-medium cursor-pointer'>
                          Send WhatsApp &amp; Email Notifications
                        </Label>
                        <p className='text-[11px] text-muted-foreground'>
                          Dispatches automated payment link (if fee &gt; 0) or allotment confirmation to the applicant
                        </p>
                      </div>
                      <Switch
                        id='edit-send-notif'
                        checked={editForm.sendNotification}
                        onCheckedChange={checked => setEditForm(prev => ({ ...prev, sendNotification: checked }))}
                      />
                    </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Direct Allotment Summary Card if already allotted */}
            {(editingRow?.isDirectAllotment || editingRow?.status === 'allotted') && (
              <div className='rounded-lg border border-purple-200 bg-purple-50/70 p-3.5 space-y-2 text-xs'>
                <div className='flex items-center justify-between'>
                  <span className='font-bold text-purple-950 flex items-center gap-1.5'>
                    <CheckCircle2Icon className='size-4 text-purple-700' />
                    {editingRow.isDirectAllotment ? 'Direct Allotment Active' : 'Allotted by Draw'}
                  </span>
                  <Badge className='bg-purple-100 text-purple-800 border-purple-300 capitalize text-[10px]'>
                    {editingRow.paymentStatus ? `Payment: ${editingRow.paymentStatus}` : 'Allotted'}
                  </Badge>
                </div>
                <div className='grid grid-cols-2 gap-2 text-[11px] text-purple-900 pt-1 border-t border-purple-200/60'>
                  <div>
                    <span className='text-muted-foreground'>Applicant/Ref:</span>{' '}
                    <strong className='font-mono'>{editingRow.applicationNumber || '—'}</strong>
                  </div>
                  <div>
                    <span className='text-muted-foreground'>Payment Amount:</span>{' '}
                    <strong>₹{editingRow.paymentAmountPaise ? (editingRow.paymentAmountPaise / 100).toLocaleString('en-IN') : '0'}</strong>
                  </div>
                </div>
              </div>
            )}
          </div>

          {editError && (
            <Alert variant='destructive'>
              <AlertDescription>{editError}</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button type='button' variant='outline' onClick={() => setEditingRow(null)} disabled={editSubmitting}>
              Cancel
            </Button>
            <Button type='button' onClick={handleEditSubmit} disabled={editSubmitting}>
              {editSubmitting && <Loader2Icon className='animate-spin' />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cancel Allotment Confirmation Dialog */}
      <Dialog
        open={cancellingAllotmentRow !== null}
        onOpenChange={open => !open && !isCancellingAllotment && setCancellingAllotmentRow(null)}
      >
        <DialogContent className='max-w-md'>
          <DialogHeader>
            <DialogTitle className='flex items-center gap-2 text-destructive'>
              <AlertTriangleIcon className='size-5 text-red-600' /> Cancel Stall Allotment
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to cancel the allotment for Booth/Stall{' '}
              <span className='font-bold text-foreground'>{cancellingAllotmentRow?.stallNumber}</span>?
            </DialogDescription>
          </DialogHeader>

          {cancellingAllotmentRow?.applicationNumber && (
            <div className='rounded-md border bg-slate-50 p-2.5 text-xs text-slate-700'>
              <span className='font-semibold'>Currently Allotted To:</span>{' '}
              <span className='font-mono font-bold'>{cancellingAllotmentRow.applicationNumber}</span>
              <p className='mt-1 text-[11px] text-muted-foreground'>
                The stall will be released immediately and become available for re-allocation.
              </p>
            </div>
          )}

          <div className='space-y-3 py-2'>
            <div className='grid gap-1.5'>
              <Label htmlFor='cancel-reason' className='text-xs'>
                Reason for Cancellation (optional)
              </Label>
              <Input
                id='cancel-reason'
                placeholder='e.g. Applicant surrendered, non-payment, administrative order'
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
              />
            </div>

            <div className='flex items-center space-x-2 rounded-md border p-2.5 bg-slate-50'>
              <Checkbox
                id='cancel-notif'
                checked={cancelSendNotification}
                onCheckedChange={checked => setCancelSendNotification(checked === true)}
              />
              <label htmlFor='cancel-notif' className='text-xs font-medium cursor-pointer select-none text-slate-800'>
                Send cancellation update via WhatsApp &amp; Email
              </label>
            </div>

            {cancelError && (
              <Alert variant='destructive'>
                <AlertDescription>{cancelError}</AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              onClick={() => setCancellingAllotmentRow(null)}
              disabled={isCancellingAllotment}
            >
              Close
            </Button>
            <Button
              type='button'
              variant='destructive'
              onClick={handleConfirmCancelAllotment}
              disabled={isCancellingAllotment}
            >
              {isCancellingAllotment && <Loader2Icon className='mr-1.5 size-4 animate-spin' />}
              Confirm Cancel Allotment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Post-cancel "re-allocate now?" prompt — offered immediately after a
          cancel succeeds so the admin doesn't have to separately find the
          row again and open Re-allocate from its Actions menu. */}
      <Dialog open={justCancelledRow !== null} onOpenChange={open => !open && setJustCancelledRow(null)}>
        <DialogContent className='max-w-md'>
          <DialogHeader>
            <DialogTitle>Allotment Cancelled</DialogTitle>
            <DialogDescription>
              Booth/Stall <span className='font-bold text-foreground'>{justCancelledRow?.stallNumber}</span> has been
              released and is now Available. Allot it to someone else right now?
            </DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button type='button' variant='outline' onClick={() => setJustCancelledRow(null)}>
              Not Now
            </Button>
            <Button
              type='button'
              onClick={() => {
                const row = justCancelledRow

                setJustCancelledRow(null)
                if (row) openDirectAllotRowDialog(row)
              }}
            >
              <UserPlusIcon className='size-3.5' /> Re-allocate Now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Direct Re-allocate / Allot Dialog */}
      <Dialog
        open={allottingRow !== null}
        onOpenChange={open => !open && !isSubmittingAllot && setAllottingRow(null)}
      >
        <DialogContent className='sm:max-w-3xl max-h-[92vh] overflow-y-auto'>
          <DialogHeader>
            <DialogTitle className='flex items-center gap-2 text-purple-900'>
              <UserPlusIcon className='size-5 text-purple-700' /> Re-allocate Booth/Stall {allottingRow?.stallNumber}
            </DialogTitle>
            <DialogDescription>
              Directly allot this cancelled/vacant stall to an organisation or applicant with official application record and notifications.
            </DialogDescription>
          </DialogHeader>

          {/* Re-allocation Guidelines Banner */}
          <div className='rounded-lg border border-[#0c2847]/15 bg-[#0c2847]/[0.03] p-3 text-xs text-slate-800'>
            <div className='flex items-center gap-2 font-semibold text-[#0c2847] mb-2'>
              <InfoIcon className='size-4 text-[#0c2847] shrink-0' />
              <span>Direct Allotment Guidelines &amp; Rules</span>
            </div>
            <div className='grid gap-2 sm:grid-cols-3 text-[11px] leading-relaxed'>
              <div className='rounded-md border border-slate-200/80 bg-white/90 p-2.5'>
                <span className='font-bold text-[#0c2847] block mb-0.5'>Direct Assignment</span>
                <span className='text-slate-600'>Reassigns this stall directly to a verified applicant/organisation. The audit trail remains logged in history.</span>
              </div>
              <div className='rounded-md border border-slate-200/80 bg-white/90 p-2.5'>
                <span className='font-bold text-[#0c2847] block mb-0.5'>Paid Allotment (&gt; ₹0)</span>
                <span className='text-slate-600'>If stall fee &gt; ₹0, a secure payment link is dispatched via WhatsApp &amp; Email to confirm allotment.</span>
              </div>
              <div className='rounded-md border border-slate-200/80 bg-white/90 p-2.5'>
                <span className='font-bold text-[#0c2847] block mb-0.5'>Free / Exempt (₹0)</span>
                <span className='text-slate-600'>If fee is ₹0, the stall is confirmed immediately and the official Allotment Letter is sent directly to the allottee.</span>
              </div>
            </div>
          </div>

          {allottingRow && (
            <div className='flex flex-wrap items-center gap-2 rounded-md border bg-slate-50 p-2.5 text-xs text-slate-800'>
              <span className='font-bold'>Category:</span>
              <span>{allottingRow.categoryName}</span>
              <span>·</span>
              <span className='font-bold'>Type:</span>
              <span className='capitalize'>{allottingRow.shopType}</span>
              {allottingRow.direction && (
                <>
                  <span>·</span>
                  <span className='font-bold'>Direction:</span>
                  <span>{allottingRow.direction}</span>
                </>
              )}
            </div>
          )}

          <div className='grid gap-4 py-2'>
            <div className='grid gap-4 sm:grid-cols-2'>
              <div className='grid gap-1.5'>
                <Label htmlFor='allot-name'>Organisation / Allottee Name *</Label>
                <Input
                  id='allot-name'
                  placeholder='e.g. Haryana Handlooms'
                  value={allotForm.allotteeName}
                  onChange={e => setAllotForm(prev => ({ ...prev, allotteeName: e.target.value }))}
                />
              </div>

              <div className='grid gap-1.5'>
                <Label htmlFor='allot-father'>Father&apos;s / Husband&apos;s Name *</Label>
                <Input
                  id='allot-father'
                  placeholder='Father / Guardian name'
                  value={allotForm.fatherName}
                  onChange={e => setAllotForm(prev => ({ ...prev, fatherName: e.target.value }))}
                />
              </div>
            </div>

            <div className='grid gap-4 sm:grid-cols-2'>
              <div className='grid gap-1.5'>
                <Label htmlFor='allot-aadhaar'>Aadhaar Number (12 digits) *</Label>
                <Input
                  id='allot-aadhaar'
                  placeholder='12-digit Aadhaar'
                  maxLength={12}
                  value={allotForm.aadhaarNumber}
                  onChange={e => setAllotForm(prev => ({ ...prev, aadhaarNumber: e.target.value.replace(/\D/g, '') }))}
                />
              </div>

              <div className='grid gap-1.5'>
                <Label htmlFor='allot-mobile'>Mobile Number (10 digits) *</Label>
                <Input
                  id='allot-mobile'
                  placeholder='10-digit Indian Mobile'
                  maxLength={10}
                  value={allotForm.mobileNumber}
                  onChange={e => setAllotForm(prev => ({ ...prev, mobileNumber: e.target.value.replace(/\D/g, '') }))}
                />
              </div>
            </div>

            <div className='grid gap-4 sm:grid-cols-2'>
              <div className='grid gap-1.5'>
                <Label htmlFor='allot-email'>Email Address *</Label>
                <Input
                  id='allot-email'
                  type='email'
                  placeholder='allottee@example.com'
                  value={allotForm.email}
                  onChange={e => setAllotForm(prev => ({ ...prev, email: e.target.value }))}
                />
              </div>

              <div className='grid gap-1.5'>
                <Label htmlFor='allot-purpose'>Purpose of Stall / Activity *</Label>
                <Input
                  id='allot-purpose'
                  placeholder='e.g. Handloom exhibition and retail sales'
                  value={allotForm.workPurpose}
                  onChange={e => setAllotForm(prev => ({ ...prev, workPurpose: e.target.value }))}
                />
              </div>
            </div>

            <div className='grid gap-1.5'>
              <Label htmlFor='allot-address'>Full Postal Address *</Label>
              <Textarea
                id='allot-address'
                rows={2}
                placeholder='Village / Street, Tehsil, District, State, PIN'
                value={allotForm.address}
                onChange={e => setAllotForm(prev => ({ ...prev, address: e.target.value }))}
              />
            </div>

            <div className='grid gap-4 sm:grid-cols-2'>
              <div className='grid gap-1.5'>
                <Label htmlFor='allot-fee'>Stall Amount / Fee in ₹</Label>
                <Input
                  id='allot-fee'
                  type='number'
                  min='0'
                  placeholder='0'
                  value={allotForm.paymentAmountRupees}
                  onChange={e => setAllotForm(prev => ({ ...prev, paymentAmountRupees: e.target.value }))}
                />
                <p className='text-[11px] text-muted-foreground'>
                  If 0, stall is allotted immediately. If &gt; 0, payment link is generated.
                </p>
              </div>

              <div className='grid gap-1.5'>
                <Label htmlFor='allot-notes'>Internal Note (optional)</Label>
                <Input
                  id='allot-notes'
                  placeholder='Remarks or memo reference'
                  value={allotForm.notes}
                  onChange={e => setAllotForm(prev => ({ ...prev, notes: e.target.value }))}
                />
              </div>
            </div>

            <div className='flex items-center justify-between rounded-md border p-2.5 bg-background'>
              <div className='space-y-0.5'>
                <Label htmlFor='allot-send-notif' className='text-xs font-medium cursor-pointer'>
                  Send WhatsApp &amp; Email Notifications
                </Label>
                <p className='text-[11px] text-muted-foreground'>
                  Dispatches automated payment link (if fee &gt; 0) or allotment confirmation to the applicant
                </p>
              </div>
              <Switch
                id='allot-send-notif'
                checked={allotForm.sendNotification}
                onCheckedChange={checked => setAllotForm(prev => ({ ...prev, sendNotification: checked }))}
              />
            </div>

            {allotError && (
              <Alert variant='destructive'>
                <AlertDescription>{allotError}</AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              onClick={() => setAllottingRow(null)}
              disabled={isSubmittingAllot}
            >
              Cancel
            </Button>
            <Button
              type='button'
              onClick={handleDirectAllotSubmit}
              disabled={isSubmittingAllot}
            >
              {isSubmittingAllot && <Loader2Icon className='mr-1.5 size-4 animate-spin' />}
              Confirm Allotment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Stall History Dialog */}
      <Dialog open={historyRow !== null} onOpenChange={open => !open && setHistoryRow(null)}>
        <DialogContent className='sm:max-w-4xl max-h-[80vh] flex flex-col p-0 gap-0 overflow-hidden'>
          <DialogHeader className='px-6 py-4 border-b bg-card shrink-0'>
            <div className='flex items-center justify-between gap-3 pr-6'>
              <div className='flex items-center gap-2.5'>
                <div className='flex size-8 items-center justify-center rounded-md bg-slate-100 text-slate-700 shrink-0'>
                  <HistoryIcon className='size-4 text-slate-700' />
                </div>
                <div>
                  <DialogTitle className='text-base font-bold text-slate-900'>
                    Stall {historyRow?.stallNumber} Activity
                  </DialogTitle>
                  <p className='text-xs text-muted-foreground'>
                    {historyRow?.categoryName} · {historyRow?.shopType === 'double' ? 'Double' : 'Single'} Stall
                  </p>
                </div>
              </div>

              {historyRow && (
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold capitalize border ${
                  historyRow.status === 'available'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : historyRow.status === 'allotted'
                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}>
                  {historyRow.status}
                </span>
              )}
            </div>
          </DialogHeader>

          {historyRow && (
            <div className='grid grid-cols-2 sm:grid-cols-4 gap-4 px-6 py-3 bg-slate-50/70 border-b text-xs shrink-0'>
              <div>
                <span className='block text-[11px] text-muted-foreground'>Stall No.</span>
                <span className='font-bold text-slate-900 font-mono'>{historyRow.stallNumber}</span>
              </div>
              <div>
                <span className='block text-[11px] text-muted-foreground'>Direction</span>
                <span className='font-medium text-slate-800 truncate block'>{historyRow.direction || '—'}</span>
              </div>
              <div>
                <span className='block text-[11px] text-muted-foreground'>Stall Fee</span>
                <span className='font-medium text-slate-800'>
                  {historyRow.paymentAmountPaise
                    ? `₹${(historyRow.paymentAmountPaise / 100).toLocaleString('en-IN')}`
                    : historyRow.emdAmountPaise
                    ? `₹${(historyRow.emdAmountPaise / 100).toLocaleString('en-IN')}`
                    : '₹0'}
                </span>
              </div>
              <div>
                <span className='block text-[11px] text-muted-foreground'>Allottee / App</span>
                <span className='font-medium text-slate-800 truncate block'>
                  {historyRow.applicationNumber || '—'}
                </span>
              </div>
            </div>
          )}

          <div className='flex-1 overflow-y-auto px-6 py-5'>
            {historyLoading ? (
              <div className='flex flex-col items-center justify-center py-12 gap-2 text-muted-foreground'>
                <Loader2Icon className='size-5 animate-spin text-slate-600' />
                <p className='text-xs font-medium text-slate-600'>Loading activity...</p>
              </div>
            ) : historyError ? (
              <Alert variant='destructive' className='my-2'>
                <AlertDescription>{historyError}</AlertDescription>
              </Alert>
            ) : historyEvents.length === 0 ? (
              <div className='flex flex-col items-center justify-center py-12 text-center text-xs text-muted-foreground gap-1.5'>
                <HistoryIcon className='size-6 text-slate-300' />
                <p className='text-xs font-medium text-slate-600'>No recorded activity yet for this stall.</p>
              </div>
            ) : (
              <div className='relative border-l border-slate-200 ml-3 pl-6 space-y-6 py-1'>
                {historyEvents.map((evt, idx) => {
                  const dotColor = {
                    blue: 'bg-blue-600 ring-blue-100',
                    green: 'bg-emerald-600 ring-emerald-100',
                    amber: 'bg-amber-600 ring-amber-100',
                    red: 'bg-rose-600 ring-rose-100',
                    purple: 'bg-purple-600 ring-purple-100',
                    slate: 'bg-slate-400 ring-slate-100'
                  }[evt.badgeColor] || 'bg-slate-400 ring-slate-100'

                  return (
                    <div key={idx} className='relative group'>
                      <div className={`absolute -left-[27px] top-1.5 size-3 rounded-full ring-4 ${dotColor}`} />
                      <div className='space-y-1.5'>
                        <div className='flex items-baseline justify-between gap-3 flex-wrap'>
                          <h4 className='text-sm font-bold text-slate-900'>{evt.title}</h4>
                          <span className='text-xs text-muted-foreground shrink-0'>
                            {new Date(evt.timestamp).toLocaleString('en-IN', {
                              dateStyle: 'medium',
                              timeStyle: 'short'
                            })}
                          </span>
                        </div>
                        <p className='text-sm text-slate-600 leading-relaxed'>{evt.description}</p>
                        {evt.actorName && (
                          <p className='text-xs text-muted-foreground'>
                            by <span className='font-medium text-slate-700'>{evt.actorName}</span>
                          </p>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <DialogFooter className='px-6 py-3 border-t bg-slate-50/50 shrink-0 flex items-center justify-between sm:justify-between'>
            <span className='text-xs text-muted-foreground'>
              {historyEvents.length > 0 ? `${historyEvents.length} event${historyEvents.length > 1 ? 's' : ''}` : ''}
            </span>
            <Button type='button' variant='outline' size='sm' onClick={() => setHistoryRow(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
    </div>
  )
}

export default InventoryTable
