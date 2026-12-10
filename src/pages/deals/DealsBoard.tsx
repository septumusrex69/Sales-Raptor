import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { LayoutGrid, List, Plus, Search } from 'lucide-react'
import { useAppStore } from '../../store/AppStore'
import { useAuth } from '../../store/AuthContext'
import { canEditOwned, useDefaultOwnerFilter, isAssignableOwner} from '../../lib/permissions'
import { Card } from '../../components/ui/Card'
import { StageBadge } from '../../components/ui/Badge'
import { SortHeader } from '../../components/ui/SortHeader'
import { dealKind, dealStageLabel, isBoardDeal, stageColumnLabel } from '../../lib/dealKind'
import { DATE_GROUP_CLASS } from '../../components/ui/DateGroupHeading'
import { dateGroupLabel, relativeDayLabel } from '../../lib/dateLabels'
import { UserAvatar } from '../../components/ui/Avatar'
import { DealForm } from '../../components/layout/QuickAdd'
import { MarkRejectedModal, MarkWonModal } from './DealStageModals'
import { formatCurrency, formatDate, TODAY } from '../../data/mockData'
import { stageColor } from '../../lib/colors'
import { useSalesLists } from '../../lib/salesLists'
import { readParam } from '../../lib/drilldown'
import { decodeSalesMonthParam, isWithinPeriod } from '../../lib/salesMonth'
import type { Deal, DealStage } from '../../types'
import type { WonDealDetails } from '../../store/AppStore'


type DealSortKey = 'name' | 'company' | 'value' | 'stage' | 'probability' | 'owner' | 'createdAt' | 'expectedCloseDate'

export function DealsBoard() {
  const store = useAppStore()
  const { users, companyById, userById, moveDealStage, markDealWon, markDealRejected } = store
  /* DEALS ARE QUOTED SERVICES ONLY (Stephan, 10 Dec, Raptor H23): "the deals area is purely for the letter of
     demands, listings, all the other services except the debt collection." A debt collection mandate is
     worked on its lead and counted on the Mandates card; the signed one is kept as a record on the client
     and never drawn here (dealKind.ts). */
  const deals = useMemo(() => store.deals.filter(isBoardDeal), [store.deals])
  const { currentUser } = useAuth()
  const reps = useMemo(() => users.filter((u) => isAssignableOwner(u.role)), [users])
  /* The firm's stages (Settings -> Pipelines, Raptor H19); the shipped five until they load. */
  const lists = useSalesLists()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  // One-time drill-down filters carried in from Dashboard links — not exposed as UI controls.
  /* SEVERAL STAGES AT ONCE (the firm, 18 Oct: "tick them ... to filter them"). A drill-down link still
     arrives with one (?stage=Won), or several comma-separated. */
  const [stages, setStages] = useState<string[]>(() => (readParam(searchParams, 'stage') ?? '').split(',').filter(Boolean))
  const stageFilter = stages.length === 1 ? stages[0] : undefined
  const setStageFilter = (stage: string | undefined) => setStages(stage ? [stage] : [])
  // "atLeast" matches the Sales Funnel's "at this stage or further" framing (deals pile up
  // further down the pipeline in a snapshot, so an exact-stage match would undercount).
  const [stageAtLeast] = useState(() => readParam(searchParams, 'atLeast') === '1')
  const [noNextActionFilter] = useState(() => readParam(searchParams, 'noNextAction') === '1')
  const [overdueFilter] = useState(() => readParam(searchParams, 'overdue') === '1')
  const [salesMonthFilter] = useState(() => decodeSalesMonthParam(searchParams.get('salesMonth')))
  const [companyIdFilter] = useState(() => readParam(searchParams, 'company'))
  const [openOnlyFilter] = useState(() => readParam(searchParams, 'open') === '1')

  const [view, setView] = useState<'kanban' | 'table'>(() =>
    readParam(searchParams, 'view') === 'table' || stages.length > 0 || noNextActionFilter || overdueFilter || companyIdFilter || openOnlyFilter
      ? 'table'
      : 'kanban',
  )
  const [search, setSearch] = useState('')
  const [owner, setOwner] = useDefaultOwnerFilter(readParam(searchParams, 'owner'), currentUser)
  const [addOpen, setAddOpen] = useState(false)
  const [dragging, setDragging] = useState<string | null>(null)
  // Newest first: the question the table gets asked most often is "what came in recently?"
  const [sortKey, setSortKey] = useState<DealSortKey>('createdAt')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [wonModalFor, setWonModalFor] = useState<Deal | null>(null)
  const [rejectModalFor, setRejectModalFor] = useState<Deal | null>(null)

  const filtered = useMemo(() => {
    return deals.filter((d) => {
      if (owner !== 'All' && d.ownerId !== owner) return false
      if (search) {
        const q = search.toLowerCase()
        const company = companyById(d.companyId)?.name.toLowerCase() ?? ''
        const haystack = `${d.name} ${company} ${d.service ?? ''} ${d.notes ?? ''}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [deals, owner, search])

  // Further-restricted rows for Table view drill-down links — Kanban always shows the full board.
  const tableRows = useMemo(() => {
    if (view !== 'table') return filtered
    /* The funnel is the pipeline in order without Rejected: "at this stage or further". */
    const funnel = lists.stages.filter((s) => s !== 'Rejected')
    const stageFilterIndex = stageFilter ? funnel.indexOf(stageFilter) : -1
    return filtered.filter((d) => {
      if (stageFilter && stageAtLeast && stageFilterIndex >= 0) {
        if (funnel.indexOf(d.stage) < stageFilterIndex) return false
      } else if (stages.length > 0 && !stages.includes(d.stage)) {
        return false
      }
      if (noNextActionFilter && (d.stage === 'Won' || d.stage === 'Rejected' || d.nextActionAt)) return false
      if (overdueFilter && (d.stage === 'Won' || d.stage === 'Rejected' || new Date(d.expectedCloseDate) >= TODAY)) return false
      if (companyIdFilter && d.companyId !== companyIdFilter) return false
      if (openOnlyFilter && (d.stage === 'Won' || d.stage === 'Rejected')) return false
      if (salesMonthFilter) {
        const dateField = d.stage === 'Won' ? d.wonAt : d.stage === 'Rejected' ? d.rejectedAt : d.createdAt
        if (!isWithinPeriod(dateField, salesMonthFilter)) return false
      }
      return true
    })
  }, [filtered, view, lists.stages, stages, stageFilter, stageAtLeast, noNextActionFilter, overdueFilter, salesMonthFilter, companyIdFilter, openOnlyFilter])

  // Annotated rather than asserted: `as DealStage[]` would let a retired stage name through,
  // and a column nothing matches is a column of deals nobody can see.
  // A deal on a stage the list does not name (the saved lists failed to load) still gets a column, before Won.
  const strays = [...new Set(deals.map((d) => d.stage))].filter((s) => !lists.stages.includes(s))
  /* 'Mandate Sent' was the handover column. It is drawn only while a service deal is actually in it, so the
     board does not carry a column nothing can reach. */
  const openStages = lists.openStages.filter((s) => s !== 'Mandate Sent' || deals.some((d) => d.stage === s))
  const columns: DealStage[] = [...openStages, ...strays, 'Won', 'Rejected']

  function sortValue(d: Deal, key: DealSortKey): string | number | undefined {
    switch (key) {
      case 'name':
        return d.name.toLowerCase()
      case 'company':
        return companyById(d.companyId)?.name.toLowerCase()
      case 'value':
        return d.value
      case 'stage':
        // Pipeline order, not alphabetical — sorted by name, Rejected would land before Won.
        return lists.stages.indexOf(d.stage)
      case 'probability':
        return d.probability
      case 'owner':
        return userById(d.ownerId)?.name.toLowerCase()
      case 'createdAt':
        return d.createdAt
      case 'expectedCloseDate':
        return d.expectedCloseDate
    }
  }

  const tableSorted = useMemo(() => {
    const arr = [...tableRows]
    arr.sort((a, b) => {
      const va = sortValue(a, sortKey)
      const vb = sortValue(b, sortKey)
      // Deals missing the sorted field sink to the bottom either way, so flipping the
      // direction never floats a row of blanks to the top.
      if (va == null && vb == null) return 0
      if (va == null) return 1
      if (vb == null) return -1
      const cmp = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb))
      return sortDir === 'asc' ? cmp : -cmp
    })
    return arr
  }, [tableRows, sortKey, sortDir])

  function toggleSort(key: DealSortKey) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir('desc')
    }
  }

  function header(key: DealSortKey, label: string, align: 'left' | 'right' | 'center' = 'left') {
    return <SortHeader label={label} align={align} active={sortKey === key} dir={sortDir} onSort={() => toggleSort(key)} />
  }

  const totals = useMemo(() => {
    const open = deals.filter((d) => d.stage !== 'Won' && d.stage !== 'Rejected')
    const won = deals.filter((d) => d.stage === 'Won')
    return { pipeline: open.reduce((s, d) => s + d.value, 0), won: won.reduce((s, d) => s + d.value, 0), count: deals.length }
  }, [deals])

  return (
    <div className="space-y-4">
      <Card className="px-4 py-3">
        <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
          <span className="flex items-baseline gap-2">
            <span className="text-xs text-slate-400">Total Deals</span>
            <span className="text-lg font-bold text-slate-800 tabular-nums">{totals.count}</span>
          </span>
          <span className="flex items-baseline gap-2">
            <span className="text-xs text-slate-400">Pipeline Value</span>
            <span className="text-lg font-bold text-slate-800 tabular-nums">{formatCurrency(totals.pipeline)}</span>
          </span>
          <span className="flex items-baseline gap-2">
            <span className="text-xs text-slate-400">Revenue Won</span>
            <span className="text-lg font-bold text-[var(--c-gold-deep)] tabular-nums">{formatCurrency(totals.won)}</span>
          </span>
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 w-64">
          <Search size={15} className="text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search deals..." className="text-sm outline-none flex-1 min-w-0" />
        </div>
        {/* Working a stage is how the day is actually organised — every mandate that has gone
            out and is waiting, all in one list — so it needs a control, not only a drill-down
            link from somewhere else. */}
        <StagePicker stages={lists.stages} chosen={stages}
          onChange={(next) => { setStages(next); if (next.length) setView('table') }} />
        <select value={owner} onChange={(e) => setOwner(e.target.value)} className="text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white text-slate-600 outline-none">
          <option value="All">All Owners</option>
          {reps.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <div className="flex items-center bg-slate-100 rounded-lg p-1">
          <button onClick={() => setView('kanban')} className={`p-1.5 rounded-md ${view === 'kanban' ? 'bg-white shadow-sm text-slate-700' : 'text-slate-400'}`}>
            <LayoutGrid size={15} />
          </button>
          <button onClick={() => setView('table')} className={`p-1.5 rounded-md ${view === 'table' ? 'bg-white shadow-sm text-slate-700' : 'text-slate-400'}`}>
            <List size={15} />
          </button>
        </div>
        <button
          onClick={() => setAddOpen(true)}
          className="ml-auto inline-flex items-center gap-1.5 text-sm font-medium px-3.5 py-2 rounded-lg bg-brand-600 text-white hover:bg-brand-700"
        >
          <Plus size={15} /> Add Deal
        </button>
      </div>

      {view === 'kanban' ? (
        <div className="flex gap-4 overflow-x-auto pb-3">
          {columns.map((stage) => {
            const stageDeals = filtered.filter((d) => d.stage === stage)
            const stageValue = stageDeals.reduce((s, d) => s + d.value, 0)
            return (
              <div
                key={stage}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  const deal = deals.find((d) => d.id === dragging)
                  if (deal) {
                    if (stage === 'Won') setWonModalFor(deal)
                    else if (stage === 'Rejected') setRejectModalFor(deal)
                    else moveDealStage(deal.id, stage)
                  }
                  setDragging(null)
                }}
                className="w-72 shrink-0 bg-slate-50 rounded-xl flex flex-col max-h-[calc(100vh-320px)]"
              >
                <div className="px-3.5 py-3 flex items-center justify-between sticky top-0">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: stageColor(stage) }} />
                    <span className="text-sm font-semibold text-slate-700">{stageColumnLabel(stage)}</span>
                    <span className="text-xs text-slate-400">({stageDeals.length})</span>
                  </div>
                </div>
                <p className="px-3.5 text-xs text-slate-400 -mt-2 mb-2">{formatCurrency(stageValue)}</p>
                <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1.5">
                  {stageDeals.map((deal) => (
                    <DealCard
                      key={deal.id}
                      deal={deal}
                      canDrag={canEditOwned(currentUser, deal.ownerId)}
                      onDragStart={() => setDragging(deal.id)}
                      onOpen={() => navigate(`/deals/${deal.id}`)}
                    />
                  ))}
                  {stageDeals.length === 0 && <div className="text-xs text-slate-300 text-center py-6 border border-dashed border-slate-200 rounded-lg">Drop deals here</div>}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <Card padded={false}>
          <div className="overflow-x-auto">
            <table className="w-full list-table whitespace-nowrap">
              <thead>
                <tr className="text-left text-slate-400 border-b border-slate-100">
                  <th className="font-medium px-3 py-1.5">{header('name', 'Deal')}</th>
                  <th className="font-medium px-2 py-1.5">{header('company', 'Company')}</th>
                  <th className="font-medium px-2 py-1.5 text-right">{header('value', 'Value', 'right')}</th>
                  <th className="font-medium px-2 py-1.5">{header('stage', 'Stage')}</th>
                  <th className="font-medium px-2 py-1.5">{header('probability', 'Probability')}</th>
                  <th className="font-medium px-2 py-1.5">{header('owner', 'Owner')}</th>
                  <th className="font-medium px-2 py-1.5">{header('expectedCloseDate', 'Expected Close')}</th>
                </tr>
              </thead>
              <tbody>
                {tableSorted.map((deal, i) => {
                  // Headings only make sense while the rows are in date order — under a sort by
                  // value they'd be dividing the list on something it isn't sorted by.
                  const group = sortKey === 'createdAt' ? dateGroupLabel(deal.createdAt) : null
                  const isFirstOfGroup = group !== null && (i === 0 || group !== dateGroupLabel(tableSorted[i - 1].createdAt))
                  return (
                  <Fragment key={deal.id}>
                  {isFirstOfGroup && (
                    <tr>
                      <td colSpan={7} className={DATE_GROUP_CLASS}>
                        {group}
                      </td>
                    </tr>
                  )}
                  <tr onClick={() => navigate(`/deals/${deal.id}`)} className="border-b border-slate-50 hover:bg-slate-50 cursor-pointer">
                    <td className="px-3 py-1.5">
                      {/* The note rides after the name, not under it — under it, every deal with a
                          note was a two-line row, and the firm asked for one line throughout. */}
                      <span className="block max-w-[24rem] truncate" title={deal.notes ? `${deal.name} · ${deal.notes}` : deal.name}>
                        <Link to={`/deals/${deal.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-slate-700 hover:text-brand-600">
                          {deal.name}
                        </Link>
                        {deal.notes && <span className="text-slate-400"> · {deal.notes}</span>}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-slate-500"><span className="block max-w-[16rem] truncate" title={companyById(deal.companyId)?.name}>{companyById(deal.companyId)?.name}</span></td>
                    <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap font-medium text-slate-700">{formatCurrency(deal.value)}</td>
                    <td className="px-2 py-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setStageFilter(deal.stage)
                        }}
                        title={`Show only ${deal.stage}`}
                        className="cursor-pointer"
                      >
                        <StageBadge stage={deal.stage} label={dealStageLabel(deal)} />
                      </button>
                    </td>
                    <td className="px-2 py-1.5 text-slate-500 tabular-nums">{deal.probability}%</td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <UserAvatar userId={deal.ownerId} size={18} />
                        <span className="text-slate-500">{userById(deal.ownerId)?.name.split(' ')[0]}</span>
                      </div>
                    </td>
                    <td className="px-3 py-1.5 text-slate-500">{formatDate(deal.expectedCloseDate)}</td>
                  </tr>
                  </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {addOpen && <DealForm onClose={() => setAddOpen(false)} store={store} navigate={navigate} />}
      {wonModalFor && (
        <MarkWonModal
          deal={wonModalFor}
          onClose={() => setWonModalFor(null)}
          onSave={(details: WonDealDetails) => markDealWon(wonModalFor.id, details)}
        />
      )}
      {rejectModalFor && <MarkRejectedModal onClose={() => setRejectModalFor(null)} onSave={(reason, note) => markDealRejected(rejectModalFor.id, reason, note)} />}
    </div>
  )
}

function DealCard({ deal, canDrag, onDragStart, onOpen }: { deal: Deal; canDrag: boolean; onDragStart: () => void; onOpen: () => void }) {
  const { companyById, contactById } = useAppStore()
  const company = companyById(deal.companyId)
  const contact = contactById(deal.contactId)
  // Two short lines, which is what the firm asked every list to come down to: who and how much,
  // then everything else after a " · ". The note was a third block and the owner row a fourth;
  // the note is now the card's tooltip, so it is still one hover away.
  const lockedHint = canDrag ? null : "Only this deal's owner, a Sales Manager, or an Administrator can move its stage"
  const tip = [lockedHint, deal.notes].filter(Boolean).join('\n') || undefined
  return (
    <div
      draggable={canDrag}
      onDragStart={onDragStart}
      onClick={onOpen}
      title={tip}
      className={`bg-white rounded-md border border-slate-200 px-2.5 py-1.5 text-[12.5px] hover:border-slate-300 hover:shadow-sm transition-shadow ${canDrag ? 'cursor-pointer' : 'cursor-default'}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-medium text-slate-800 truncate min-w-0">{company?.name ?? deal.name}</p>
        {dealKind(deal) === 'Handover' ? (
          <p className="font-semibold text-slate-800 tabular-nums whitespace-nowrap shrink-0">
            {deal.handoverAmount != null ? formatCurrency(deal.handoverAmount) : '—'}
            <span className="text-[10px] font-medium text-slate-400 ml-1">book</span>
          </p>
        ) : (
          <p className="font-semibold text-slate-800 tabular-nums whitespace-nowrap shrink-0">{formatCurrency(deal.value)}</p>
        )}
      </div>
      <div className="flex items-center gap-1.5 text-[11px] text-slate-400 min-w-0">
        <UserAvatar userId={deal.ownerId} size={14} />
        <span className="truncate min-w-0" title={`Opened ${formatDate(deal.createdAt)} · Close ${formatDate(deal.expectedCloseDate)}`}>
          {deal.service ?? deal.name}
          {contact ? ` · ${contact.firstName} ${contact.lastName}` : ''}
          {` · ${relativeDayLabel(deal.createdAt)} · closes ${formatDate(deal.expectedCloseDate)}`}
        </span>
        <span className="ml-auto shrink-0 tabular-nums">{deal.probability}%</span>
      </div>
    </div>
  )
}

/**
 * TICK THE STAGES TO SEE (the firm, 18 Oct). A box per stage in a small panel under one button; the
 * button says what is chosen. Closes on a tap outside it, like the select it replaced.
 */
function StagePicker({ stages, chosen, onChange }: { stages: readonly string[]; chosen: string[]; onChange: (next: string[]) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  const label = chosen.length === 0 ? 'All Stages' : chosen.length === 1 ? chosen[0] : `${chosen.length} stages`
  return (
    <div className="relative" ref={box}>
      <button type="button" onClick={() => setOpen((o) => !o)} data-testid="stage-picker" aria-expanded={open}
        className={`text-sm border rounded-lg px-3 py-2 bg-white outline-none ${chosen.length ? 'border-navy-900 text-slate-800' : 'border-slate-200 text-slate-600'}`}>
        {label} <span className="text-slate-400">▾</span>
      </button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg" role="group" aria-label="Stages">
          {stages.map((st) => (
            <label key={st} className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
              <input type="checkbox" className="accent-brand-600" checked={chosen.includes(st)}
                onChange={(e) => onChange(e.target.checked ? [...chosen, st] : chosen.filter((x) => x !== st))} />
              {st}
            </label>
          ))}
          <div className="mt-1 flex justify-between border-t border-slate-100 px-2 pt-1.5 text-xs">
            <button type="button" className="text-slate-500 hover:text-slate-800" onClick={() => onChange([])}>All stages</button>
            <button type="button" className="font-medium text-brand-600 hover:underline" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>
      )}
    </div>
  )
}
