import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Images, RefreshCw, Wand2 } from 'lucide-react'
import { Card, CardHeader } from '../ui/Card'
import { useAuth } from '../../store/AuthContext'
import { monthDays, photoById, portalPhotoUrl } from '../../lib/portalPhotos'
import { approveMonth, fetchMonthRows, monthLabel, prepareMonth, rejectAndReplace, thisAndNextMonth, type MonthRow } from '../../lib/portalMonth'

/**
 * THE CLIENT PORTAL'S PHOTOGRAPHS, UNDER APPEARANCE (S23 · Raptor H21, 1 Dec). Stephan: "where do I approve it? I need
 * to approve it somewhere ... Under settings, under appearance. Build it there." This month and next, each with how
 * many days are approved, the month's photographs as a strip, and the three things he does with a month: let Raptor
 * prepare it (from the 15th the morning check does this by itself and rings him), approve it in one press, or go
 * through it day by day on /portal-looks, where the framing is set. An unapproved day still shows clients Llandudno.
 */
export function PortalPhotosCard() {
  const { currentUser } = useAuth()
  const months = thisAndNextMonth()
  return (
    <Card>
      <CardHeader title="Client portal photographs"
        subtitle="A photograph of South Africa for every day, the same for every client. Raptor prepares next month's on the 15th and lets you know; nothing shows until it is approved — an unapproved day shows Llandudno." />
      <div className="grid gap-4">
        {months.map((m) => <MonthStrip key={m} month={m} userId={currentUser?.id ?? null} />)}
      </div>
    </Card>
  )
}

function MonthStrip({ month, userId }: { month: string; userId: string | null }) {
  const days = monthDays(month)
  const [rows, setRows] = useState<Record<string, MonthRow>>({})
  const [busy, setBusy] = useState<'prepare' | 'approve' | 'reject' | null>(null)
  /* The day tapped in the strip, opened larger with "Not this one" under it. */
  const [open, setOpen] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [said, setSaid] = useState<string | null>(null)

  const load = useCallback(async () => {
    try { setRows(Object.fromEntries((await fetchMonthRows(month)).map((r) => [r.day, r]))) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }, [month])
  useEffect(() => { void load() }, [load])

  const approved = days.filter((d) => rows[d]?.approved_at).length
  const prepared = days.filter((d) => rows[d]).length
  const run = async (what: 'prepare' | 'approve') => {
    setBusy(what); setError(null); setSaid(null)
    try {
      if (what === 'prepare') {
        const n = (await prepareMonth(month, userId)).length
        setSaid(n ? `${n} day${n === 1 ? '' : 's'} prepared — look them over, then approve.` : 'Every day already has a photograph.')
      } else {
        const n = await approveMonth(month, userId)
        setSaid(n ? `${n} day${n === 1 ? '' : 's'} approved. Clients see them on their days.` : 'Every day was already approved.')
      }
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(null) }
  }

  /*
   * NOT THIS ONE (Stephan, 2 Dec: "if I don't agree with anything, it should go and look for other ones and then bring
   * it to me ... For approval"). The photograph is never offered again; the day gets a fresh one, unapproved, shown here
   * at once so he can approve it or turn that down too.
   */
  const reject = async (day: string) => {
    setBusy('reject'); setError(null); setSaid(null)
    try {
      const next = await rejectAndReplace(day, userId)
      setSaid(`${Number(day.slice(8))} ${monthLabel(month)}: replaced with "${photoById(next.photo_id)?.title ?? 'another photograph'}". It waits for your approval; that one will not be offered again.`)
      await load()
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(null) }
  }

  const all = approved === days.length
  return (
    <section className="rounded-xl border border-slate-200 p-3" data-testid="portal-photos-month" data-month={month}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-800">{monthLabel(month)}</p>
          <p className="text-xs text-slate-500" data-testid="portal-photos-count">
            {all
              ? <span className="inline-flex items-center gap-1 text-positive-700"><CheckCircle2 size={13} /> All {days.length} days approved</span>
              : `${approved} of ${days.length} days approved${prepared > approved ? ` · ${prepared - approved} prepared, waiting for you` : ''}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {prepared < days.length && (
            <button type="button" disabled={busy !== null} onClick={() => void run('prepare')} data-testid="portal-photos-prepare"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <Wand2 size={14} /> {busy === 'prepare' ? 'Preparing…' : 'Prepare the month'}
            </button>
          )}
          {!all && (
            <button type="button" disabled={busy !== null} onClick={() => void run('approve')} data-testid="portal-photos-approve"
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">
              <CheckCircle2 size={14} /> {busy === 'approve' ? 'Approving…' : 'Approve the whole month'}
            </button>
          )}
          <Link to={`/portal-looks?month=${month}`} data-testid="portal-photos-review"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
            <Images size={14} /> Review day by day
          </Link>
        </div>
      </div>
      {/* The month at a glance: one small picture a day, dimmed until approved, blank where nothing is chosen. */}
      <div className="mt-3 grid grid-cols-7 sm:grid-cols-[repeat(16,minmax(0,1fr))] gap-1" aria-label={`${monthLabel(month)} at a glance`}>
        {days.map((d) => {
          const r = rows[d]
          const p = r ? photoById(r.photo_id) : undefined
          return (
            <button type="button" key={d} disabled={!r} onClick={() => setOpen(open === d ? null : d)} aria-pressed={open === d}
              data-testid="portal-photos-day" data-day={d}
              title={`${Number(d.slice(8))} ${monthLabel(month)}${p ? ` · ${p.title}` : ' · not chosen'}${r?.approved_at ? ' · approved' : ''}`}
              className={`relative aspect-[4/3] overflow-hidden rounded bg-slate-100 ${r && !r.approved_at ? 'opacity-50' : ''} ${
                open === d ? 'ring-2 ring-brand-600 opacity-100' : ''}`}>
              {p && <img src={portalPhotoUrl(p, 160)} alt="" loading="lazy" className="h-full w-full object-cover" />}
              <span className="absolute left-0.5 top-0.5 rounded bg-black/45 px-1 text-[9px] text-white">{Number(d.slice(8))}</span>
            </button>
          )
        })}
      </div>
      {open && rows[open] && (() => {
        const r = rows[open]
        const p = photoById(r.photo_id)
        return (
          <div className="mt-3 flex flex-col sm:flex-row gap-3 rounded-lg bg-slate-50 p-3" data-testid="portal-photos-open">
            {p && <img src={portalPhotoUrl(p, 640)} alt={p.title} className="w-full sm:w-64 aspect-[4/3] rounded object-cover bg-slate-200" />}
            <div className="flex-1 min-w-0 text-sm">
              <p className="font-medium text-slate-800">{Number(open.slice(8))} {monthLabel(month)}{p ? ` · ${p.title}` : ''}</p>
              {p && <p className="text-xs text-slate-500">{p.place} · {p.kind} · photograph by {p.by}</p>}
              <p className="mt-1 text-xs text-slate-500">{r.approved_at ? 'Approved.' : 'Not approved yet: clients see Llandudno this day.'}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={busy !== null} onClick={() => void reject(open)} data-testid="portal-photos-reject"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-negative-100 bg-white px-3 py-1.5 text-sm text-negative-700 hover:bg-negative-50 disabled:opacity-50">
                  <RefreshCw size={14} /> {busy === 'reject' ? 'Finding another…' : 'Not this one — find another'}
                </button>
                <Link to={`/portal-looks?month=${month}`} className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                  Frame it day by day
                </Link>
              </div>
            </div>
          </div>
        )
      })()}
      {said && <p className="mt-2 text-xs text-slate-600" data-testid="portal-photos-said">{said}</p>}
      {error && <p className="mt-2 text-xs text-negative-700">{error}</p>}
    </section>
  )
}
