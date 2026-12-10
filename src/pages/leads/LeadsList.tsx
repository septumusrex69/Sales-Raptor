import { Fragment, useEffect, useMemo, useState } from 'react'
import { whatsAppLink, whatsAppNumber, whatsAppOpening } from '../../lib/whatsapp'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Phone,
  Mail,
  MessageCircle,
  StickyNote,
  CheckSquare,
  Calendar,
  ArrowRightLeft,
  UserCog,
  XCircle,
  Search,
  SlidersHorizontal,
  Columns3,
  Plus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
} from 'lucide-react'
import { useAppStore } from '../../store/AppStore'
import { useAuth } from '../../store/AuthContext'
import { useBuzzBox } from '../../store/BuzzBoxContext'
import { canBeClientLiaison, canEditOwned, canReassign as canReassignRole, useDefaultOwnerFilter, isAssignableOwner} from '../../lib/permissions'
import { Card } from '../../components/ui/Card'
import { StatusBadge, ServiceBadge, ClassificationBadge } from '../../components/ui/Badge'
import { UserAvatar } from '../../components/ui/Avatar'
import { RowMenu } from '../../components/ui/RowMenu'
import { Modal, FormField, inputClass } from '../../components/ui/Modal'
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal'
import { LeadForm } from '../../components/layout/QuickAdd'
import { PeriodFilter } from '../../components/ui/PeriodFilter'
import { LeadsColumnsMenu } from '../../components/leads/LeadsColumnsMenu'
import { LeadsKpiRow, type LeadsKpiValues } from '../../components/leads/LeadsKpiRow'
import { RejectLeadModal } from '../../components/leads/RejectLeadModal'
import { SortHeader } from '../../components/ui/SortHeader'
import { DATE_GROUP_CLASS } from '../../components/ui/DateGroupHeading'
import { dateGroupLabel, relativeDayLabel } from '../../lib/dateLabels'
import { ConvertLeadModal } from '../../components/leads/ConvertLeadModal'
import { useSalesLists } from '../../lib/salesLists'
import { formatCurrency, formatDate, formatLeadNumber, daysAgoLabel, industries, leadClassifications, provinces, services, TODAY } from '../../data/mockData'
import { readParam } from '../../lib/drilldown'
import { leadGroup, type LeadGroup } from '../../lib/dealKind'
import { decodeSalesMonthParam, getCurrentSalesMonth, isWithinPeriod, type SalesMonthPeriod } from '../../lib/salesMonth'
import { isMeaningfulActivity } from '../../lib/meaningfulActivity'
import { ALL_COLUMNS, defaultVisibleColumns, SORTABLE_COLUMN_KEYS, type ColumnKey, type SortKey } from '../../lib/leadColumns'
import type { Lead, LeadClassification, LeadStatus, ProductService } from '../../types'
import { LEAD_STATUSES, isActiveLead } from '../../lib/leadStatus'
import { clockNow } from '../../lib/clock.ts'

const ALL_STATUSES: LeadStatus[] = LEAD_STATUSES
const SCORE_THRESHOLDS = ['All', '80', '60', '40', '20'] as const
const PAGE_SIZES = [10, 25, 50, 100]

function leadAgeLabel(iso: string) {
  const days = Math.max(0, Math.floor((TODAY.getTime() - new Date(iso).getTime()) / (1000 * 60 * 60 * 24)))
  if (days === 0) return 'Today'
  if (days === 1) return '1 day'
  return `${days} days`
}

function followUpTone(iso?: string) {
  if (!iso) return 'text-slate-400'
  const due = new Date(iso)
  if (due < TODAY && due.toDateString() !== TODAY.toDateString()) return 'text-[var(--c-rust-deep)] font-medium'
  if (due.toDateString() === TODAY.toDateString()) return 'text-[var(--c-gold)] font-medium'
  return 'text-slate-600'
}

function isStaleClassAContact(lead: Lead) {
  if (lead.classification !== 'A') return false
  if (!lead.lastContactAt) return true
  const days = (TODAY.getTime() - new Date(lead.lastContactAt).getTime()) / (1000 * 60 * 60 * 24)
  return days > 7
}

export function LeadsList() {
  const store = useAppStore()
  const { sources: leadSources } = useSalesLists()
  const { leads, deals, activities, users, userById, updateLead, rejectLead, deleteLead, convertLeadToClient, addActivity } = store
  const { currentUser } = useAuth()
  const buzzbox = useBuzzBox()
  const canReassign = canReassignRole(currentUser)
  const reps = useMemo(() => users.filter((u) => isAssignableOwner(u.role)), [users])
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'All' | LeadStatus>(() => (readParam(searchParams, 'status') as LeadStatus) ?? 'All')
  const [classification, setClassification] = useState<'All' | LeadClassification>(() => (readParam(searchParams, 'classification') as LeadClassification) ?? 'All')
  const [scoreThreshold, setScoreThreshold] = useState<(typeof SCORE_THRESHOLDS)[number]>('All')
  const [owner, setOwner] = useDefaultOwnerFilter(readParam(searchParams, 'owner'), currentUser)
  const [service, setService] = useState<'All' | ProductService>(() => (readParam(searchParams, 'service') as ProductService) ?? 'All')
  const [province, setProvince] = useState(() => readParam(searchParams, 'province') ?? 'All')
  const [source, setSource] = useState<'All' | string>(() => readParam(searchParams, 'source') ?? 'All')

  /* WHICH LEADS (Stephan, 10 Dec, Raptor H23): "Leads is just everybody that's coming in ... and then we need
     to have leads that are distinguished to be for debt collection services". Everybody is the first
     list; debt collection is its own, because that lead is worked here to a signed mandate and never
     becomes a deal; the rest are the services a deal is opened for. Read off the lead's services. */
  const [whichLeads, setWhichLeads] = useState<'all' | LeadGroup>(() => {
    const asked = readParam(searchParams, 'kind')
    return asked === 'debt-collection' || asked === 'services' || asked === 'undecided' ? asked : 'all'
  })

  const [showMoreFilters, setShowMoreFilters] = useState(false)
  const [industry, setIndustry] = useState('All')
  const [country, setCountry] = useState('All')
  const [city, setCity] = useState(() => readParam(searchParams, 'city') ?? 'All')

  const [period, setPeriod] = useState<SalesMonthPeriod>(() => decodeSalesMonthParam(searchParams.get('salesMonth')) ?? getCurrentSalesMonth(TODAY))
  const [visibleColumns, setVisibleColumns] = useState<Record<ColumnKey, boolean>>(() => defaultVisibleColumns())
  const [sortKey, setSortKey] = useState<SortKey>('dateAdded')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  const [addOpen, setAddOpen] = useState(false)
  const [reassignLead, setReassignLead] = useState<Lead | null>(null)
  const [deleteLeadTarget, setDeleteLeadTarget] = useState<Lead | null>(null)
  const [rejectLeadTarget, setRejectLeadTarget] = useState<Lead | null>(null)
  const [convertLeadTarget, setConvertLeadTarget] = useState<Lead | null>(null)
  const [openServicesFor, setOpenServicesFor] = useState<string | null>(null)

  // One-time drill-down filters carried in from Dashboard/Reports links — not exposed as UI controls.
  const [noNextActionFilter] = useState(() => readParam(searchParams, 'noNextAction') === '1')
  const [touchedFilter] = useState(() => readParam(searchParams, 'touched'))

  const cityOptions = useMemo(() => Array.from(new Set(leads.map((l) => l.city).filter((c): c is string => Boolean(c)))).sort(), [leads])

  function matchesLeadFilters(l: Lead) {
    // A lead stays on this list until it ends one way or the other — converted into a
    // client, or rejected. Both are still on file and still reportable; they just drop
    // out of the default working view so it stays about leads worth chasing today.
    // Picking "Converted" or "Rejected" explicitly still shows them.
    if (status === 'All' && !isActiveLead(l)) return false
    if (status !== 'All' && l.status !== status) return false
    if (source !== 'All' && l.source !== source) return false
    if (owner !== 'All' && l.ownerId !== owner) return false
    if (industry !== 'All' && l.industry !== industry) return false
    if (province !== 'All' && l.province !== province) return false
    if (country !== 'All' && l.country !== country) return false
    if (city !== 'All' && l.city !== city) return false
    if (service !== 'All' && !l.services?.includes(service)) return false
    if (classification !== 'All' && l.classification !== classification) return false
    if (scoreThreshold !== 'All' && l.score < Number(scoreThreshold)) return false
    return true
  }

  function matchesSearch(l: Lead) {
    if (!search) return true
    const q = search.toLowerCase()
    const hay = `${formatLeadNumber(l.leadNumber)} ${l.firstName} ${l.lastName} ${l.companyName} ${l.email ?? ''} ${l.phone ?? ''} ${l.mobile ?? ''} ${(l.services ?? []).join(' ')}`.toLowerCase()
    return hay.includes(q)
  }

  const inEveryGroup = useMemo(() => {
    const touchedLeadIds = touchedFilter
      ? new Set(activities.filter((a) => a.leadId && isMeaningfulActivity(a) && isWithinPeriod(a.activityDate, period)).map((a) => a.leadId as string))
      : undefined
    return leads.filter((l) => {
      if (!isWithinPeriod(l.createdAt, period)) return false
      if (!matchesLeadFilters(l)) return false
      if (!matchesSearch(l)) return false
      if (noNextActionFilter && l.nextFollowUpAt) return false
      if (touchedFilter && touchedLeadIds) {
        const isTouched = touchedLeadIds.has(l.id) || (l.lastContactAt && isWithinPeriod(l.lastContactAt, period))
        if (touchedFilter === '1' && !isTouched) return false
        if (touchedFilter === '0' && isTouched) return false
      }
      return true
    })
  }, [leads, activities, period, status, source, owner, industry, province, country, city, service, classification, scoreThreshold, search, noNextActionFilter, touchedFilter])

  /* The counts on the three lists are under every other filter, so a tab never promises rows it will not show. */
  const groupCounts = useMemo(() => {
    const counts: Record<LeadGroup, number> = { 'debt-collection': 0, services: 0, undecided: 0 }
    for (const l of inEveryGroup) counts[leadGroup(l)] += 1
    return counts
  }, [inEveryGroup])
  const filtered = useMemo(() => (whichLeads === 'all' ? inEveryGroup : inEveryGroup.filter((l) => leadGroup(l) === whichLeads)), [inEveryGroup, whichLeads])

  function computeKpis(rows: Lead[]): LeadsKpiValues {
    return {
      totalLeads: rows.length,
      newLeads: rows.filter((l) => l.status === 'No Contact Yet').length,
      qualified: rows.filter((l) => l.status === 'Hot Lead').length,
      converted: rows.filter((l) => l.status === 'Converted').length,
      estValueTotal: rows.reduce((s, l) => s + (l.estimatedValue ?? 0), 0),
      handoverTotal: rows.reduce((s, l) => s + (l.estimatedHandoverAmount ?? 0), 0),
    }
  }
  const kpiCurrent = useMemo(() => computeKpis(filtered), [filtered])

  function getSortValue(l: Lead, key: SortKey): string | number | undefined {
    switch (key) {
      case 'leadNumber':
        return l.leadNumber
      case 'companyLead':
        return l.companyName?.toLowerCase()
      case 'status':
        return l.status
      case 'classification':
        return l.classification
      case 'score':
        return l.score
      case 'estValue':
        return l.estimatedValue
      case 'handoverAmount':
        return l.estimatedHandoverAmount
      case 'nextFollowUp':
        return l.nextFollowUpAt
      case 'dateAdded':
        return l.createdAt
      case 'lastContact':
        return l.lastContactAt
      case 'owner':
        return userById(l.ownerId)?.name?.toLowerCase()
      case 'source':
        return l.source
    }
  }

  const sorted = useMemo(() => {
    const arr = [...filtered]
    arr.sort((a, b) => {
      const va = getSortValue(a, sortKey)
      const vb = getSortValue(b, sortKey)
      if (va == null && vb == null) return 0
      if (va == null) return 1
      if (vb == null) return -1
      const cmp = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb))
      return sortDir === 'asc' ? cmp : -cmp
    })
    return arr
  }, [filtered, sortKey, sortDir])

  useEffect(() => {
    setPage(1)
  }, [period, status, source, owner, industry, province, country, city, service, classification, scoreThreshold, search, pageSize, whichLeads])

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize))
  useEffect(() => {
    if (page > totalPages) setPage(totalPages)
  }, [totalPages, page])
  const pageItems = sorted.slice((page - 1) * pageSize, page * pageSize)

  function handleSort(colKey: ColumnKey) {
    const key = SORTABLE_COLUMN_KEYS[colKey]
    if (!key) return
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir('desc')
    }
  }

  function sortableHeader(colKey: ColumnKey, label: string, align: 'left' | 'right' | 'center' = 'left') {
    const sortKeyForCol = SORTABLE_COLUMN_KEYS[colKey]
    return (
      <SortHeader
        label={label}
        align={align}
        active={Boolean(sortKeyForCol) && sortKey === sortKeyForCol}
        dir={sortDir}
        onSort={sortKeyForCol ? () => handleSort(colKey) : undefined}
      />
    )
  }

  function logQuickAction(lead: Lead, type: 'Call' | 'Email' | 'WhatsApp') {
    addActivity({ type, subject: `${type} with ${lead.firstName} ${lead.lastName}`, leadId: lead.id, companyId: lead.companyId })
    updateLead(lead.id, { lastContactAt: clockNow().toISOString() })
    if (type === 'Call' && lead.phone) {
      // With BuzzBox connected the PABX rings the rep's extension and bridges the call; the
      // Activity above is already the log of it. Otherwise hand off to the device's dialler.
      if (buzzbox.canDial) void buzzbox.dial(lead.phone, `${lead.firstName} ${lead.lastName} (lead)`).then((r) => { if (!r.ok) alert(r.error) })
      else window.open(`tel:${lead.phone}`)
    }
    if (type === 'Email' && lead.email) window.open(`mailto:${lead.email}`)
    /* THROUGH whatsAppNumber (S9): "0821234567" as typed reached nobody -- wa.me needs the 27. */
    if (type === 'WhatsApp' && lead.mobile) {
      const wa = whatsAppNumber(lead.mobile)
      if (wa) window.open(whatsAppLink(wa, whatsAppOpening({ firstName: lead.firstName, senderName: currentUser?.name })), '_blank', 'noopener')
    }
  }

  const col = visibleColumns

  // The two columns that say which lead a row is stay put while the table scrolls sideways.
  // Their offsets are measured from what's actually showing rather than baked into class
  // names, so hiding one via the Columns menu doesn't strand a gap where it used to sit.
  const pinnedLeft = { leadNumber: 0, companyLead: col.leadNumber ? 100 : 0 }
  const visibleColumnCount = ALL_COLUMNS.filter((key) => col[key]).length + 1

  const groupTabs: { key: 'all' | LeadGroup; label: string; count: number; title: string }[] = [
    { key: 'all', label: 'All leads', count: inEveryGroup.length, title: 'Everybody who has come in' },
    { key: 'debt-collection', label: 'Debt collection', count: groupCounts['debt-collection'], title: 'Leads asking for debt collection: worked here to a signed mandate, never a deal' },
    { key: 'services', label: 'Other services', count: groupCounts.services, title: 'Letters of demand, listings and the other services a deal is opened for' },
    { key: 'undecided', label: 'No service yet', count: groupCounts.undecided, title: 'Nobody has said what they want yet' },
  ]

  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Which leads" className="flex flex-wrap gap-1 border-b border-slate-200">
        {groupTabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={whichLeads === t.key}
            title={t.title}
            onClick={() => setWhichLeads(t.key)}
            className={`-mb-px px-3 py-2 text-sm font-medium border-b-2 ${whichLeads === t.key ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
          >
            {t.label} <span className="ml-1 tabular-nums text-slate-400">{t.count}</span>
          </button>
        ))}
      </div>
      {/*
        Two groups, wrapping as groups.
        A flat row with `ml-auto` on the trailing pair looked fine until it wrapped: Columns fell
        to the start of the second line and the date sat at its far end, leaving a stretch of
        nothing between two controls that have no relationship. Filters now flow together and
        take whatever width is left; the one action stays pinned to the right of the first line
        and never joins the wrap.
      */}
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 w-52">
            <Search size={15} className="text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search leads..." className="text-sm outline-none flex-1 min-w-0" />
          </div>
          <SimpleSelect value={status} onChange={(v) => setStatus(v as typeof status)} options={['All', ...ALL_STATUSES]} labels={{ All: 'Status' }} />
          <SimpleSelect value={classification} onChange={(v) => setClassification(v as typeof classification)} options={['All', ...leadClassifications]} labels={{ All: 'Class' }} />
          <SimpleSelect value={owner} onChange={setOwner} options={['All', ...reps.map((r) => r.id)]} labels={{ All: 'Owner', ...Object.fromEntries(reps.map((r) => [r.id, r.name])) }} />
          <SimpleSelect value={service} onChange={(v) => setService(v as typeof service)} options={['All', ...services]} labels={{ All: 'Service' }} />
          <button
            onClick={() => setShowMoreFilters((s) => !s)}
            className="inline-flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          >
            <SlidersHorizontal size={14} /> More Filters
          </button>
          <LeadsColumnsMenu visibleColumns={visibleColumns} onChange={setVisibleColumns} icon={<Columns3 size={14} />} />
          {/* The period is a filter, so it belongs with the filters rather than beside the one
              button on the page that writes something. */}
          <PeriodFilter period={period} onChange={setPeriod} referenceDate={TODAY} align="left" />
        </div>
        <button
          onClick={() => setAddOpen(true)}
          className="inline-flex items-center gap-1.5 text-sm font-medium px-3.5 py-2 rounded-lg bg-brand-600 text-white hover:bg-brand-700 whitespace-nowrap shrink-0"
        >
          <Plus size={15} /> Add Lead
        </button>
      </div>

      {showMoreFilters && (
        <Card className="p-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <FormField label="Industry">
              <select className={inputClass} value={industry} onChange={(e) => setIndustry(e.target.value)}>
                <option>All</option>
                {industries.map((i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Country">
              <select className={inputClass} value={country} onChange={(e) => setCountry(e.target.value)}>
                <option>All</option>
                <option>South Africa</option>
              </select>
            </FormField>
            <FormField label="City / Town">
              <select className={inputClass} value={city} onChange={(e) => setCity(e.target.value)}>
                <option value="All">All</option>
                {cityOptions.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Score">
              <select className={inputClass} value={scoreThreshold} onChange={(e) => setScoreThreshold(e.target.value as typeof scoreThreshold)}>
                {SCORE_THRESHOLDS.map((v) => (
                  <option key={v} value={v}>
                    {v === 'All' ? 'All Scores' : `${v}+`}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Province">
              <select className={inputClass} value={province} onChange={(e) => setProvince(e.target.value)}>
                <option>All</option>
                {provinces.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Source">
              <select className={inputClass} value={source} onChange={(e) => setSource(e.target.value)}>
                <option>All</option>
                {leadSources.map((sc) => (
                  <option key={sc}>{sc}</option>
                ))}
              </select>
            </FormField>
            <div className="flex items-end">
              <button
                onClick={() => {
                  setIndustry('All')
                  setCountry('All')
                  setCity('All')
                  setScoreThreshold('All')
                  setProvince('All')
                  setSource('All')
                }}
                className="text-sm font-medium text-slate-500 hover:text-slate-700"
              >
                Reset filters
              </button>
            </div>
          </div>
        </Card>
      )}

      <LeadsKpiRow current={kpiCurrent} />

      <Card padded={false}>
        {/* Bounded height so the header can freeze against it — and so the list, not the
            chrome, is what fills the screen. */}
        <div className="overflow-auto max-h-[calc(100vh-19rem)]">
          {/* Sizes to its content and scrolls rather than compressing every column to fit.
              Squeezed to the container width, short values broke onto two lines — "No Contact
              / Yet", "Debt / Collection" — which quietly doubled the row height and undid the
              space the compact header just bought. */}
          <table className="min-w-full list-table whitespace-nowrap">
            <thead className="sticky top-0 z-20 bg-white">
              <tr className="text-left text-slate-400 border-b border-slate-100">
                {col.leadNumber && (
                  <th className="font-medium px-3 py-1.5 sticky z-30 bg-white min-w-[100px]" style={{ left: pinnedLeft.leadNumber }}>
                    {sortableHeader('leadNumber', 'Lead #')}
                  </th>
                )}
                {col.companyLead && (
                  <th className="font-medium px-2 py-1.5 bg-white sticky z-10 bg-white min-w-[180px]" style={{ left: pinnedLeft.companyLead }}>
                    {sortableHeader('companyLead', 'Company / Lead')}
                  </th>
                )}
                {col.dateAdded && <th className="font-medium px-2 py-1.5 bg-white">{sortableHeader('dateAdded', 'Added')}</th>}
                {col.contactPerson && <th className="font-medium px-2 py-1.5 bg-white">Contact Person</th>}
                {col.status && <th className="font-medium px-2 py-1.5 bg-white">{sortableHeader('status', 'Status')}</th>}
                {col.classification && <th className="font-medium px-2 py-1.5 bg-white">{sortableHeader('classification', 'Class')}</th>}
                {col.score && <th className="font-medium px-2 py-1.5 bg-white">{sortableHeader('score', 'Score')}</th>}
                {col.services && <th className="font-medium px-2 py-1.5 bg-white">Service(s)</th>}
                {col.estValue && <th className="font-medium px-2 py-1.5 bg-white text-right">{sortableHeader('estValue', 'Est. Value', 'right')}</th>}
                {col.handoverAmount && <th className="font-medium px-2 py-1.5 bg-white text-right">{sortableHeader('handoverAmount', 'Handover Amount', 'right')}</th>}
                {col.owner && <th className="font-medium px-2 py-1.5 bg-white">Owner</th>}
                {col.nextFollowUp && <th className="font-medium px-2 py-1.5 bg-white">{sortableHeader('nextFollowUp', 'Next Follow-up')}</th>}
                {col.lastContact && <th className="font-medium px-2 py-1.5 bg-white">{sortableHeader('lastContact', 'Last Contact')}</th>}
                {col.source && <th className="font-medium px-2 py-1.5 bg-white">Source</th>}
                {col.city && <th className="font-medium px-2 py-1.5 bg-white">City</th>}
                {col.province && <th className="font-medium px-2 py-1.5 bg-white">Province</th>}
                {col.leadAge && <th className="font-medium px-2 py-1.5 bg-white">Lead Age</th>}
                {col.jobTitle && <th className="font-medium px-2 py-1.5 bg-white">Job Title</th>}
                {col.phone && <th className="font-medium px-2 py-1.5 bg-white">Phone</th>}
                {col.email && <th className="font-medium px-2 py-1.5 bg-white">Email</th>}
                <th className="w-10"></th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((lead, i) => {
                const leadServices = lead.services ?? []
                const staleContact = isStaleClassAContact(lead)
                // Headings only make sense while the rows are in date order — under a sort by
                // score or value they'd be dividing the list on something it isn't sorted by.
                const group = sortKey === 'dateAdded' ? dateGroupLabel(lead.createdAt) : null
                const isFirstOfGroup = group !== null && (i === 0 || group !== dateGroupLabel(pageItems[i - 1].createdAt))
                return (
                  <Fragment key={lead.id}>
                  {isFirstOfGroup && (
                    <tr>
                      <td colSpan={visibleColumnCount} className={DATE_GROUP_CLASS}>
                        {group}
                      </td>
                    </tr>
                  )}
                  <tr onClick={() => navigate(`/leads/${lead.id}`)} className="border-b border-slate-50 hover:bg-slate-50 cursor-pointer">
                    {col.leadNumber && (
                      <td className="px-3 py-1.5 sticky z-10 bg-white" style={{ left: pinnedLeft.leadNumber }}>
                        <Link to={`/leads/${lead.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-slate-700 hover:text-brand-600">
                          {formatLeadNumber(lead.leadNumber)}
                        </Link>
                      </td>
                    )}
                    {col.companyLead && (
                      <td className="px-2 py-1.5 sticky z-10 bg-white" style={{ left: pinnedLeft.companyLead }}>
                        <Link to={`/leads/${lead.id}`} onClick={(e) => e.stopPropagation()} title={lead.companyName || `${lead.firstName} ${lead.lastName}`} className="block max-w-[16rem] truncate font-medium text-slate-700 hover:text-brand-600">
                          {lead.companyName || `${lead.firstName} ${lead.lastName}`}
                        </Link>
                      </td>
                    )}
                    {col.dateAdded && (
                      <td className="px-2 py-1.5 text-slate-500 whitespace-nowrap" title={formatDate(lead.createdAt)}>
                        {relativeDayLabel(lead.createdAt)}
                      </td>
                    )}
                    {col.contactPerson && (
                      <td className="px-2 py-1.5">
                        {/* One line: the job title rides after the name rather than under it,
                            which was what made every lead row two rows tall. */}
                        <span className="text-slate-700">
                          {lead.firstName} {lead.lastName}
                        </span>
                        {lead.jobTitle && <span className="text-slate-400"> · {lead.jobTitle}</span>}
                      </td>
                    )}
                    {col.status && (
                      <td className="px-2 py-1.5">
                        <StatusBadge status={lead.status} />
                      </td>
                    )}
                    {col.classification && (
                      <td className="px-2 py-1.5">{lead.classification ? <ClassificationBadge classification={lead.classification} /> : <span className="text-slate-300">—</span>}</td>
                    )}
                    {col.score && (
                      <td className="px-2 py-1.5">
                        <ScorePill score={lead.score} />
                      </td>
                    )}
                    {col.services && (
                      <td className="px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                        {leadServices.length === 0 ? (
                          <span className="text-slate-300">—</span>
                        ) : (
                          <div className="relative inline-flex items-center gap-1.5">
                            <ServiceBadge service={leadServices[0]} />
                            {leadServices.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setOpenServicesFor((v) => (v === lead.id ? null : lead.id))}
                                className="badge bg-slate-100 text-slate-500 hover:bg-slate-200"
                                title={leadServices.slice(1).join(', ')}
                              >
                                +{leadServices.length - 1}
                              </button>
                            )}
                            {openServicesFor === lead.id && (
                              <div className="absolute top-full left-0 mt-1.5 bg-white rounded-xl shadow-lg border border-slate-100 p-2.5 z-40 w-52 flex flex-wrap gap-1.5">
                                {leadServices.map((s) => (
                                  <ServiceBadge key={s} service={s} />
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    )}
                    {col.estValue && <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap font-medium text-slate-700">{formatCurrency(lead.estimatedValue)}</td>}
                    {col.handoverAmount && (
                      <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap text-slate-600">{lead.estimatedHandoverAmount != null ? formatCurrency(lead.estimatedHandoverAmount) : '—'}</td>
                    )}
                    {col.owner && (
                      <td className="px-2 py-1.5">
                        <div className="flex items-center gap-1.5">
                          <UserAvatar userId={lead.ownerId} size={18} />
                          <span className="text-slate-500">{userById(lead.ownerId)?.name.split(' ')[0]}</span>
                        </div>
                      </td>
                    )}
                    {col.nextFollowUp && (
                      <td className="px-2 py-1.5">
                        <Link to={`/leads/${lead.id}`} onClick={(e) => e.stopPropagation()} className={`hover:underline ${followUpTone(lead.nextFollowUpAt)}`}>
                          {formatDate(lead.nextFollowUpAt)}
                        </Link>
                      </td>
                    )}
                    {col.lastContact && (
                      <td className="px-2 py-1.5">
                        <div className="flex items-center gap-1.5">
                          <span>
                            <span className="text-slate-600">{formatDate(lead.lastContactAt)}</span>
                            {lead.lastContactAt && <span className="text-slate-400"> · {daysAgoLabel(lead.lastContactAt)}</span>}
                          </span>
                          {staleContact && (
                            <span title="Class A lead — no recent contact">
                              <AlertTriangle size={13} className="text-[var(--c-rust-deep)] shrink-0" />
                            </span>
                          )}
                        </div>
                      </td>
                    )}
                    {col.source && <td className="px-2 py-1.5 text-slate-500">{lead.source}</td>}
                    {col.city && <td className="px-2 py-1.5 text-slate-500">{lead.city ?? '—'}</td>}
                    {col.province && <td className="px-2 py-1.5 text-slate-500">{lead.province ?? '—'}</td>}
                    {col.leadAge && <td className="px-2 py-1.5 text-slate-500">{leadAgeLabel(lead.createdAt)}</td>}
                    {col.jobTitle && <td className="px-2 py-1.5 text-slate-500">{lead.jobTitle ?? '—'}</td>}
                    {col.phone && <td className="px-2 py-1.5 text-slate-500">{lead.phone ?? '—'}</td>}
                    {col.email && <td className="px-2 py-1.5 text-slate-500">{lead.email ?? '—'}</td>}
                    <td className="px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                      <RowMenu
                        items={[
                          { label: 'Call', icon: <Phone size={14} />, onClick: () => logQuickAction(lead, 'Call') },
                          { label: 'Email', icon: <Mail size={14} />, onClick: () => logQuickAction(lead, 'Email') },
                          { label: 'WhatsApp', icon: <MessageCircle size={14} />, onClick: () => logQuickAction(lead, 'WhatsApp') },
                          { label: 'Add note', icon: <StickyNote size={14} />, onClick: () => addActivity({ type: 'Note', subject: 'Note added', leadId: lead.id, companyId: lead.companyId }) },
                          { label: 'Add task', icon: <CheckSquare size={14} />, onClick: () => navigate(`/leads/${lead.id}`) },
                          { label: 'Schedule meeting', icon: <Calendar size={14} />, onClick: () => navigate(`/leads/${lead.id}`) },
                          ...(canEditOwned(currentUser, lead.ownerId)
                            ? [
                                {
                                  label: 'Convert to client',
                                  icon: <ArrowRightLeft size={14} />,
                                  onClick: () => setConvertLeadTarget(lead),
                                },
                              ]
                            : []),
                          ...(canReassign ? [{ label: 'Reassign', icon: <UserCog size={14} />, onClick: () => setReassignLead(lead) }] : []),
                          ...(canEditOwned(currentUser, lead.ownerId)
                            ? [
                                { label: 'Reject', icon: <XCircle size={14} />, danger: true, onClick: () => setRejectLeadTarget(lead) },
                                ...(lead.status === 'Converted'
                                  ? [] // deleting it would cascade to the client's deals
                                  : [{ label: 'Delete', icon: <Trash2 size={14} />, danger: true, onClick: () => setDeleteLeadTarget(lead) }]),
                              ]
                            : []),
                        ]}
                      />
                    </td>
                  </tr>
                  </Fragment>
                )
              })}
              {pageItems.length === 0 && (
                <tr>
                  <td colSpan={ALL_COLUMNS.length + 1} className="text-center text-slate-400 text-sm py-10">
                    No leads match your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-100">
          <span className="text-xs text-slate-400">
            Showing {sorted.length === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, sorted.length)} of {sorted.length} leads
          </span>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-30 disabled:pointer-events-none"
              >
                <ChevronLeft size={14} />
              </button>
              {paginationWindow(page, totalPages).map((p, i) =>
                p === '…' ? (
                  <span key={`e${i}`} className="px-1.5 text-slate-400 text-xs">
                    …
                  </span>
                ) : (
                  <button
                    key={p}
                    onClick={() => setPage(p)}
                    className={`w-7 h-7 rounded-lg text-xs font-medium ${p === page ? 'bg-brand-600 text-white' : 'text-slate-500 hover:bg-slate-100'}`}
                  >
                    {p}
                  </button>
                ),
              )}
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-30 disabled:pointer-events-none"
              >
                <ChevronRight size={14} />
              </button>
            </div>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white text-slate-600 outline-none"
            >
              {PAGE_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s} per page
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {addOpen && <LeadForm onClose={() => setAddOpen(false)} store={store} navigate={navigate} />}
      {reassignLead && (
        <Modal title="Reassign Lead" onClose={() => setReassignLead(null)} width={360}>
          <p className="text-sm text-slate-500 mb-3">
            Reassign <span className="font-medium text-slate-700">{reassignLead.firstName} {reassignLead.lastName}</span> to:
          </p>
          <div className="space-y-1">
            {reps.map((r) => (
              <button
                key={r.id}
                onClick={() => {
                  updateLead(reassignLead.id, { ownerId: r.id })
                  addActivity({ type: 'Status change', subject: `Lead reassigned to ${r.name}`, leadId: reassignLead.id, companyId: reassignLead.companyId })
                  setReassignLead(null)
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-50 text-left"
              >
                <UserAvatar userId={r.id} size={26} />
                <span className="text-sm font-medium text-slate-700">{r.name}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {convertLeadTarget && (
        <ConvertLeadModal
          liaisons={store.users.filter((u) => u.status === 'Active' && canBeClientLiaison(u))}
          lead={convertLeadTarget}
          openDeals={deals.filter((d) => d.leadId === convertLeadTarget.id && d.stage !== 'Won' && d.stage !== 'Rejected')}
          onClose={() => setConvertLeadTarget(null)}
          onConfirm={(confirmation) => {
            const result = convertLeadToClient(convertLeadTarget.id, confirmation)
            if (result) navigate(`/companies/${result.companyId}`)
          }}
        />
      )}
      {rejectLeadTarget && (
        <RejectLeadModal
          leadName={`${rejectLeadTarget.firstName} ${rejectLeadTarget.lastName}`}
          onClose={() => setRejectLeadTarget(null)}
          onConfirm={(reason, note) => rejectLead(rejectLeadTarget.id, reason, note)}
        />
      )}
      {deleteLeadTarget && (
        <ConfirmDeleteModal
          title="Delete Lead"
          itemLabel={`${formatLeadNumber(deleteLeadTarget.leadNumber)} — ${deleteLeadTarget.firstName} ${deleteLeadTarget.lastName}`}
          onClose={() => setDeleteLeadTarget(null)}
          onConfirm={() => deleteLead(deleteLeadTarget.id)}
        />
      )}
    </div>
  )
}

/** Windowed page-number list with ellipsis for large page counts, e.g. [1,'…',4,5,6,'…',12]. */
function paginationWindow(current: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const pages = new Set([1, 2, total - 1, total, current - 1, current, current + 1])
  const clamped = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b)
  const out: (number | '…')[] = []
  let prev = 0
  for (const p of clamped) {
    if (prev && p - prev > 1) out.push('…')
    out.push(p)
    prev = p
  }
  return out
}

function ScorePill({ score }: { score: number }) {
  const tone = score >= 81 ? 'bg-[var(--tint-rust-deep)] text-[var(--c-rust-deep)]' : score >= 61 ? 'bg-[var(--tint-gold)] text-[var(--c-gold)]' : score >= 31 ? 'bg-[var(--tint-steel)] text-[var(--c-steel)]' : 'bg-slate-100 text-slate-500'
  return <span className={`inline-flex items-center justify-center w-9 h-6 rounded-md text-xs font-semibold ${tone}`}>{score}</span>
}

function SimpleSelect({ value, onChange, options, labels }: { value: string; onChange: (v: string) => void; options: string[]; labels?: Record<string, string> }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white text-slate-600 outline-none"
    >
      {options.map((o) => (
        <option key={o} value={o}>
          {labels?.[o] ?? o}
        </option>
      ))}
    </select>
  )
}
