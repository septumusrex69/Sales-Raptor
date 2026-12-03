import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Download, Loader2 } from 'lucide-react'
import clsx from 'clsx'
import { Card } from '../../components/ui/Card'
import { inputClass } from '../../components/ui/Modal'
import { rand } from '../../lib/money'
import { readXlsx } from '../../lib/xlsx'
import { buildXlsx, XLSX_MIME, type Cell } from '../../lib/xlsxWrite'
import { downloadBlob } from '../../lib/fileSave'
import { firmToday } from '../../lib/dateLabels'
import { useAuth } from '../../store/AuthContext'
import {
  OPENING_STATE, missingHeadings, openingPayload, openingSums, planOpenings, planSummary,
  type OpeningReport, type OpeningState, type PlannedOpening,
} from '../../lib/swordfishOpening'
import { applyOpenings, fetchOpeningCandidates, type OpeningOutcome } from '../../lib/swordfishOpeningApi'

/**
 * OPENING POSITIONS FROM SWORDFISH (Raptor H22, 3 Dec).
 *
 * The engine nets only its own allocations, and a payment Swordfish paid over has none -- so an imported account
 * opened owing everything it ever earned (DCR2181: the page R2 986,74, the engine R12 986,74). Swordfish's Payover
 * Details Report says what was TAKEN from every payment; this reads it, adds it up account by account, and sets each
 * account's opening position, so the next payment is split against what is really left.
 *
 * NOTHING IS OPENED THAT DOES NOT RECONCILE. An account is opened only where its rows add up and Raptor holds the
 * same money from Swordfish that the report does; the rest are held back with the reason, and the list can be
 * downloaded. The database decides again for itself (set_swordfish_openings) and can still refuse one this screen
 * would have sent -- Swordfish having taken more interest than the account has on it, say -- and says why.
 *
 * THE REPORT STAYS IN THE BROWSER. It is read here; only each account's reference and its five sums are sent. No
 * debtor's name leaves the page.
 */

const TONE: Record<OpeningState, string> = {
  open: 'bg-positive-100 text-positive-700',
  again: 'bg-positive-100 text-positive-700',
  differs: 'bg-amber-100 text-amber-800',
  rows: 'bg-negative-100 text-negative-700',
  no_account: 'bg-slate-100 text-slate-600',
  ambiguous: 'bg-negative-100 text-negative-700',
  split: 'bg-slate-100 text-slate-600',
  capital: 'bg-negative-100 text-negative-700',
  nothing: 'bg-slate-100 text-slate-500',
}
/* What needs a person first. */
const ORDER: OpeningState[] = ['differs', 'rows', 'capital', 'ambiguous', 'split', 'no_account', 'again', 'open', 'nothing']
/* A screen is not a spreadsheet: the table draws this many, and the download has all of them. */
const SHOWN = 300

export function SwordfishOpenings() {
  const { currentUser } = useAuth()
  const [fileName, setFileName] = useState<string | null>(null)
  const [report, setReport] = useState<OpeningReport | null>(null)
  const [plan, setPlan] = useState<PlannedOpening[] | null>(null)
  const [asAt, setAsAt] = useState(firmToday())
  const [reading, setReading] = useState<string | null>(null)
  const [sending, setSending] = useState<{ done: number; of: number } | null>(null)
  const [outcomes, setOutcomes] = useState<OpeningOutcome[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [only, setOnly] = useState<'held' | 'all'>('held')

  const summary = useMemo(() => (plan ? planSummary(plan) : null), [plan])
  const shown = useMemo(() => (plan ?? [])
    .filter((p) => (only === 'all' ? true : p.state !== 'open' && p.state !== 'again' && p.state !== 'nothing'))
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.reference.localeCompare(b.reference)), [plan, only])
  const refused = useMemo(() => (outcomes ?? []).filter((o) => o.outcome === 'held'), [outcomes])
  const opened = (outcomes ?? []).length - refused.length

  if (currentUser && currentUser.role !== 'Administrator') {
    return <Card className="p-5 text-sm text-slate-600">Setting opening positions is for an Administrator.</Card>
  }

  const match = async (r: OpeningReport, day: string) => {
    setReading(`Matching ${r.accounts.length.toLocaleString('en-ZA')} accounts to Raptor…`)
    const candidates = await fetchOpeningCandidates(r.accounts.map((a) => a.reference), day)
    setPlan(planOpenings(r, candidates))
  }

  const read = async (file: File) => {
    setError(null); setOutcomes(null); setPlan(null); setReport(null); setFileName(null)
    setReading('Reading the report…')
    try {
      const rows = await readXlsx(await file.arrayBuffer())
      const missing = missingHeadings(rows[0])
      if (missing.length > 0) {
        throw new Error(`This is not the Payover Details Report: it has no "${missing.join('", "')}" column.`)
      }
      const r = openingSums(rows)
      setFileName(file.name)
      setReport(r)
      await match(r, asAt)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setReading(null) }
  }

  /* The day decides which of Raptor's Swordfish payments are counted, so the match is asked again when it moves. */
  const changeDay = async (day: string) => {
    setAsAt(day)
    if (!report || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > firmToday()) return
    setError(null); setOutcomes(null)
    try { await match(report, day) } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setReading(null) }
  }

  const send = async () => {
    if (!plan) return
    const rows = openingPayload(plan)
    setError(null); setSending({ done: 0, of: rows.length })
    try {
      const result = await applyOpenings(rows, asAt, (done) => setSending({ done, of: rows.length }))
      setOutcomes(result)
      if (report) await match(report, asAt)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setSending(null); setReading(null) }
  }

  const download = () => {
    if (!plan) return
    const head = (t: string): Cell => ({ v: t, style: 'head' })
    const said = new Map(refused.map((o) => [o.reference, o.detail ?? 'Refused.']))
    const rows: Cell[][] = [[head('Reference'), head('Why it was held back'), head('Payments on the report'), head('Received on the report'),
      head('Swordfish payments in Raptor'), head('Held in Raptor'), head('Interest taken'), head('Fees taken'), head('To the client')]]
    for (const p of plan) {
      const why = said.get(p.reference) ?? (p.state === 'open' || p.state === 'again' || p.state === 'nothing' ? null : p.why)
      if (!why) continue
      rows.push([p.reference, why, { n: p.payments }, { n: p.received }, p.raptorPayments === null ? '' : { n: p.raptorPayments },
        p.raptorPaid === null ? '' : { n: p.raptorPaid }, { n: p.interestTaken }, { n: p.feesTaken }, { n: p.capitalPaid }])
    }
    downloadBlob(new Blob([buildXlsx('Held back', rows) as BlobPart], { type: XLSX_MIME }), `Opening positions held back ${asAt}.xlsx`)
  }

  const badDay = !/^\d{4}-\d{2}-\d{2}$/.test(asAt) || asAt > firmToday()

  return (
    <div className="space-y-5" data-testid="swordfish-openings">
      <div>
        <Link to="/trust/settings" className="inline-flex items-center gap-1 text-[12.5px] font-medium text-slate-500 hover:text-slate-700">
          <ArrowLeft size={13} /> Trust settings
        </Link>
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-800">Opening positions from Swordfish</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          What Swordfish had already taken on each imported account, from its Payover Details Report: the interest, the fees
          and what went to the client. Raptor then splits the next payment against what is really left. An account is opened
          only where the report and Raptor hold the same money; the rest are listed with the reason.
        </p>
      </div>

      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-end gap-4">
          <label className="block">
            <span className="text-[12.5px] font-medium text-slate-600">The Payover Details Report (.xlsx)</span>
            <input type="file" accept=".xlsx" data-testid="so-file" className="mt-1 block text-sm"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f) }} />
          </label>
          <label className="block">
            <span className="text-[12.5px] font-medium text-slate-600">The report runs up to</span>
            <input type="date" value={asAt} max={firmToday()} onChange={(e) => void changeDay(e.target.value)} data-testid="so-as-at"
              className={clsx(inputClass, 'mt-1 w-44')} />
          </label>
          {reading && <span className="flex items-center gap-1.5 text-sm text-slate-400"><Loader2 size={14} className="animate-spin" /> {reading}</span>}
        </div>
        {badDay && <p className="text-sm text-negative-700">An opening position is as at a day that has happened.</p>}
        {report && fileName && (
          <p className="text-sm text-slate-600" data-testid="so-read">
            <strong>{fileName}</strong>: {report.rows.toLocaleString('en-ZA')} payments on {report.accounts.length.toLocaleString('en-ZA')} accounts
            {report.unplaced > 0 && `, and ${report.unplaced} with no account on them (left out)`}.
            It stays in this browser: only each account&rsquo;s reference and its totals are sent.
          </p>
        )}
      </Card>

      {error && <div className="card bg-negative-50 p-4 text-sm text-negative-700" data-testid="so-error">{error}</div>}

      {outcomes && (
        <div className={clsx('card p-4 text-sm', refused.length ? 'bg-amber-50 text-amber-900' : 'bg-positive-50 text-positive-800')} data-testid="so-done">
          Opened {opened.toLocaleString('en-ZA')} {opened === 1 ? 'account' : 'accounts'}, as at {asAt}.
          {refused.length > 0 && ` ${refused.length} ${refused.length === 1 ? 'was' : 'were'} refused by the database and ${refused.length === 1 ? 'is' : 'are'} in the list below with the reason.`}
        </div>
      )}

      {plan && summary && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-6" data-testid="so-summary">
            <Tile label={outcomes ? 'Sent to be opened' : 'Will be opened'} value={summary.open.toLocaleString('en-ZA')} tone="text-positive-700" testid="so-open" />
            <Tile label="Held back" value={summary.held.toLocaleString('en-ZA')} tone={summary.held ? 'text-amber-700' : undefined} testid="so-held" />
            <Tile label="Received" value={rand(summary.received)} testid="so-received" />
            <Tile label="Interest taken" value={rand(summary.interestTaken)} testid="so-interest" />
            <Tile label="Fees taken" value={rand(summary.feesTaken)} testid="so-fees" />
            <Tile label="To clients" value={rand(summary.capitalPaid)} testid="so-capital" />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void send()} disabled={summary.open === 0 || !!sending || !!reading || badDay || !!outcomes} data-testid="so-apply"
              className="rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">
              {sending ? `Opening ${sending.done.toLocaleString('en-ZA')} of ${sending.of.toLocaleString('en-ZA')}…`
                /* ONCE, PER READING. Sent, the button is spent: choosing the report again (or another day) is what
                   offers it again, so nobody presses it twice to see whether the first press worked. */
                : outcomes ? 'Done' : `Open ${summary.open.toLocaleString('en-ZA')} ${summary.open === 1 ? 'account' : 'accounts'}`}
            </button>
            <button type="button" onClick={download} disabled={summary.held === 0 && refused.length === 0} data-testid="so-download"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50">
              <Download size={14} /> The accounts held back
            </button>
            <label className="ml-auto flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={only === 'all'} onChange={(e) => setOnly(e.target.checked ? 'all' : 'held')} data-testid="so-show-all" />
              Show the ones that reconcile too
            </label>
          </div>

          {refused.length > 0 && (
            <Card padded={false} className="overflow-x-auto" >
              <table className="w-full list-table" data-testid="so-refused">
                <thead><tr className="border-b border-slate-100 text-left text-slate-400">
                  <th className="px-4 py-2 font-medium">Reference</th><th className="px-3 py-2 font-medium">Refused by the database, because</th>
                </tr></thead>
                <tbody>
                  {refused.slice(0, SHOWN).map((o) => (
                    <tr key={o.reference} className="border-b border-slate-50">
                      <td className="px-4 py-2 font-medium tabular-nums text-slate-800">{o.reference}</td>
                      <td className="px-3 py-2 text-slate-600">{o.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}

          <Card padded={false} className="overflow-x-auto">
            <table className="w-full list-table" data-testid="so-table">
              <thead>
                <tr className="border-b border-slate-100 text-left text-slate-400">
                  <th className="px-4 py-2 font-medium">Reference</th>
                  <th className="px-3 py-2 font-medium">What happens</th>
                  <th className="px-3 py-2 text-right font-medium">On the report</th>
                  <th className="px-3 py-2 text-right font-medium">In Raptor</th>
                  <th className="px-3 py-2 text-right font-medium">Interest</th>
                  <th className="px-3 py-2 text-right font-medium">Fees</th>
                  <th className="px-3 py-2 text-right font-medium">To client</th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-6 text-center text-sm text-slate-400" data-testid="so-none-held">
                    Nothing is held back: every account on the report reconciles.
                  </td></tr>
                )}
                {shown.slice(0, SHOWN).map((p) => (
                  <tr key={p.reference} className="border-b border-slate-50 align-top" data-testid="so-row">
                    <td className="px-4 py-2 font-medium tabular-nums text-slate-800">{p.reference}</td>
                    <td className="px-3 py-2">
                      <span className={clsx('inline-block rounded-full px-2 py-0.5 text-[11.5px] font-medium', TONE[p.state])}>{OPENING_STATE[p.state]}</span>
                      {p.why && <div className="mt-1 max-w-xl text-[12.5px] text-slate-500">{p.why}</div>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">{rand(p.received)}<div className="text-[11.5px] text-slate-400">{p.payments} {p.payments === 1 ? 'payment' : 'payments'}</div></td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                      {p.raptorPaid === null ? '—' : rand(p.raptorPaid)}
                      {p.raptorPayments !== null && <div className="text-[11.5px] text-slate-400">{p.raptorPayments} {p.raptorPayments === 1 ? 'payment' : 'payments'}</div>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">{rand(p.interestTaken)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">{rand(p.feesTaken)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">{rand(p.capitalPaid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shown.length > SHOWN && (
              <p className="px-4 py-2 text-[12.5px] text-slate-500" data-testid="so-more">
                The first {SHOWN} of {shown.length.toLocaleString('en-ZA')}. The download has every one that is held back.
              </p>
            )}
          </Card>
        </>
      )}
    </div>
  )
}

function Tile({ label, value, tone, testid }: { label: string; value: string; tone?: string; testid: string }) {
  return (
    <Card className="p-3">
      <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-400">{label}</div>
      <div className={clsx('mt-1 text-lg font-semibold tabular-nums', tone ?? 'text-slate-800')} data-testid={testid}>{value}</div>
    </Card>
  )
}
