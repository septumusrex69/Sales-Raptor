import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'
import clsx from 'clsx'
import { Link } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { Modal, inputClass } from '../../components/ui/Modal'
import { CommissionModal, type CommissionModalClient } from '../../components/companies/CommissionModal'
import { bandWords, ruleKind, tierWords } from '../../lib/commissionRule'
import { supabase } from '../../lib/supabase'
import { rand, ratePercent, readRand } from '../../lib/money'
import { fetchSettingChanges, logSettingChange, type SettingChange } from '../../lib/payover'
import { fetchSwordfishHolding, fetchTrustOpening, setSwordfishHolding, setTrustOpening, type TrustOpening } from '../../lib/trust'
import type { SwordfishHolding } from '../../lib/swordfishHolding'
import { clockToday, firmClockState } from '../../lib/clock.ts'
import { AmountInput } from '../../components/ui/AmountInput'

/**
 * THE FOUR THINGS THAT DECIDE WHAT EVERY DEBTOR IS CHARGED AND EVERY CLIENT IS PAID.
 *
 * The Annexure B tariff as SQL reads it, the VAT rate, the allocation engine's cut-over, and each
 * client's commission. None of them is the sort of change anybody remembers making a month later,
 * which is why every one of them writes an audit line with a REASON -- and the reason is asked
 * for, because only the person pressing the button knows it.
 *
 * TWO OF THEM ARE READ-ONLY HERE, AND SAY WHY.
 *
 * The CUT-OVER freezes the moment the engine has split anything: every allocation was computed
 * against it, and moving it afterwards changes which payments were ever in scope without changing
 * a single row that says so. `protect_finance_cutover` reverts the change rather than raising, so
 * a screen that offered the field would silently do nothing -- worse than not offering it.
 *
 * The TARIFF is what the debtor was charged on the day of the action, and the rows are history as
 * much as configuration. Editing one restates fees already raised and, on imported rows, fees a
 * client has already been invoiced on. Adding a new period is the honest change and it is a
 * migration, because it is a fact about a gazette rather than a preference.
 */

interface Tariff {
  id: string
  item: string
  description: string
  rate: number | null
  fixed_amount: number | null
  cap_excl_vat: number | null
  effective_from: string
  effective_to: string | null
}

export function FinanceSettings() {
  const [tariffs, setTariffs] = useState<Tariff[]>([])
  const [vatRate, setVatRate] = useState<number | null>(null)
  const [cutover, setCutover] = useState<string | null>(null)
  const [lag, setLag] = useState<number>(1)
  const [statementOnly, setStatementOnly] = useState(false)
  const [allocations, setAllocations] = useState(0)
  const [changes, setChanges] = useState<SettingChange[]>([])
  const [rates, setRates] = useState<RateRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<RateRow | null>(null)
  const [vatModal, setVatModal] = useState(false)
  const [opening, setOpening] = useState<TrustOpening | null>(null)
  const [openingModal, setOpeningModal] = useState(false)
  const [swordfish, setSwordfish] = useState<SwordfishHolding | null>(null)
  const [swordfishModal, setSwordfishModal] = useState(false)

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const [t, f, a, c] = await Promise.all([
        supabase.from('annexure_b_tariffs').select('*').order('item').order('effective_from', { ascending: false }),
        supabase.from('firm_settings').select('vat_rate, finance_cutover_at, payover_lag_months, payouts_statement_only').limit(1).maybeSingle(),
        supabase.from('payment_allocations').select('id', { count: 'exact', head: true }),
        supabase.from('companies').select('id, name, code, commission_rate, commission_bands, commission_bands_source, commission_bands_dated, commission_tiers'),
      ])
      if (t.error) throw new Error(t.error.message)
      setTariffs((t.data ?? []) as unknown as Tariff[])
      const fs = f.data as { vat_rate: number | string; finance_cutover_at: string | null; payover_lag_months: number | null; payouts_statement_only: boolean | null } | null
      setVatRate(fs ? Number(fs.vat_rate) : null)
      setCutover(fs?.finance_cutover_at ?? null)
      setLag(fs?.payover_lag_months ?? 1)
      setStatementOnly(Boolean(fs?.payouts_statement_only))
      setAllocations(a.count ?? 0)
      /* HOW MANY ACCOUNTS A RATE WOULD MOVE, counted in the database rather than by loading the
         book: this screen must not become the thing that pulls 23 000 rows into a browser. */
      const counts = await supabase.rpc('money_position')
      const byCompany = new Map<string, number>()
      for (const r of ((counts.data ?? []) as { company_id: string }[])) {
        byCompany.set(r.company_id, (byCompany.get(r.company_id) ?? 0) + 1)
      }
      setRates(((c.data ?? []) as {
        id: string; name: string; code: string | null; commission_rate: number | null
        commission_bands: { upTo: number | null; rate: number }[] | null; commission_bands_source: string | null
        commission_bands_dated: string | null; commission_tiers: { prefix: string; rate: number }[] | null
      }[])
        .map((x): RateRow => ({
          id: x.id, name: x.name, code: x.code,
          rate: x.commission_rate === null ? null : Number(x.commission_rate),
          bands: x.commission_bands && x.commission_bands.length > 0 ? x.commission_bands : null,
          bandsSource: x.commission_bands_source,
          bandsDated: x.commission_bands_dated,
          tiers: x.commission_tiers,
          accounts: byCompany.get(x.id) ?? 0,
        }))
        .filter((x) => x.accounts > 0 || ruleKind({ commissionRate: x.rate, commissionBands: x.bands, commissionTiers: x.tiers }) !== 'none')
        .sort((a2, b2) => b2.accounts - a2.accounts))
      setOpening(await fetchTrustOpening())
      setSwordfish(await fetchSwordfishHolding().catch(() => null))
      setChanges(await fetchSettingChanges())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the finance settings.')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { void load() }, [load])

  /*
   * WRITTEN STRAIGHT, NOT THROUGH saveFirmSettings. That one writes the WHOLE row back, and this
   * screen never loaded the other twenty-eight columns -- saving from here would blank the firm's
   * address on a letterhead because somebody changed a payover date.
   */
  const saveLag = useCallback(async (months: number) => {
    const before = lag
    setLag(months)
    const { error: e } = await supabase.from('firm_settings')
      .update({ payover_lag_months: months }).eq('id', true)
    if (e) { setLag(before); setError(e.message); return }
    await logSettingChange({
      setting: 'payover_lag_months',
      oldValue: payoverLagLabel(before), newValue: payoverLagLabel(months),
      reason: 'Changed on the trust settings screen',
    })
    await load()
  }, [lag, load])

  /*
   * PAYMENTS OUT CONFIRMED FROM THE STATEMENT ONLY. The firm, 8 Oct: on staging both, "when we go
   * live ... just work from the statement". Written straight, like the lag, and logged: "who
   * stopped us marking payments paid by hand" is a question somebody will ask.
   */
  const saveStatementOnly = useCallback(async (on: boolean) => {
    const before = statementOnly
    setStatementOnly(on)
    const { error: e } = await supabase.from('firm_settings')
      .update({ payouts_statement_only: on }).eq('id', true)
    if (e) { setStatementOnly(before); setError(e.message); return }
    await logSettingChange({
      setting: 'payouts_statement_only',
      oldValue: before ? 'Bank statement only' : 'By hand or from the statement',
      newValue: on ? 'Bank statement only' : 'By hand or from the statement',
      reason: 'Changed on the trust settings screen',
    })
    await load()
  }, [statementOnly, load])

  const frozen = allocations > 0

  return (
    <div className="space-y-4">
      {/* THE TRUST LEDGER, FROM HERE (S21 · Raptor H19): the accountant's view of the books -- creditors, debtors and the
          reconciliation -- off the day's menu at the firm's wish to simplify, and one press away for whoever checks it. */}
      <Link to="/trust/ledger" data-testid="open-trust-ledger"
        className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-[13.5px] hover:bg-slate-50">
        <span><span className="font-semibold text-slate-800">Trust ledger</span><span className="ml-2 text-slate-500">The books behind the trust account, for checking and the accountant</span></span>
        <span className="text-sky-700">Open &rarr;</span>
      </Link>

      {error && (
        <div className="flex items-start gap-2 rounded-lg bg-negative-50 px-4 py-3 text-sm text-negative-700">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /><span>{error}</span>
        </div>
      )}
      {loading && <div className="py-16 text-center text-slate-400"><Loader2 className="mx-auto w-5 h-5 animate-spin" /></div>}

      {!loading && (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            <Card>
              <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-400">VAT rate</div>
              <div className="mt-1 flex items-baseline gap-3">
                <span className="text-[22px] font-medium tabular-nums text-slate-800">{ratePercent(vatRate)}</span>
                <button type="button" onClick={() => setVatModal(true)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-[12.5px] font-medium text-slate-700 hover:bg-slate-100">
                  Change
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Applied to every fee and every commission line from the moment it changes. Past
                lines keep the rate they were raised at.
              </p>
            </Card>

            <Card>
              <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-400">Allocation engine</div>
              <div className="mt-1 text-[22px] font-medium tabular-nums text-slate-800">
                {cutover ? new Date(cutover).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Off'}
              </div>
              <p className="mt-1 text-xs text-slate-400">
                {cutover
                  ? `Payments captured from this date are split by Raptor. ${allocations.toLocaleString('en-ZA')} allocated so far.`
                  : 'Nothing is being split. Payments are captured and left as they are.'}
              </p>
              {frozen && (
                <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  Frozen. Every allocation was computed against this date; moving it now would
                  change which payments were ever in scope without changing a row that says so.
                </p>
              )}
            </Card>

            {/*
              WHEN A CLOSED CYCLE IS ACTUALLY PAID OVER -- AND THIS IS THE ONE SETTING ON THE SCREEN
              RAPTOR GUESSED. The firm, describing the trust on the 6th of October: the 11 Aug -
              10 Sep money "has not been paid out on the 11th of October". That is a month after
              the cycle closed rather than the day after, so one month is the default -- but it is
              a guess at a date the firm promises a client their money, and the trust overview now
              prints it beside every cycle. A box that says so is cheaper than a wrong date on a
              screen about client money.

              NO REASON ASKED, UNLIKE THE OTHER TWO. The VAT rate and a commission rate restate
              money already moved; this moves no figure at all -- it names a day, and every amount
              on either side of it is unchanged. An audit line is still written, because "who
              decided we pay on the 11th of the next month" is a question somebody will ask.
            */}
            <Card>
              <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-400">
                When a payover is paid
              </div>
              <div className="mt-1 flex items-baseline gap-3">
                <span className="text-[22px] font-medium tabular-nums text-slate-800">
                  {payoverLagLabel(lag)}
                </span>
                <select
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-[12.5px] font-medium text-slate-700"
                  value={lag}
                  onChange={(e) => { void saveLag(Number(e.target.value)) }}>
                  {[0, 1, 2].map((m) => (
                    <option key={m} value={m}>{payoverLagLabel(m)}</option>
                  ))}
                </select>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                A cycle closing on 10 September is paid over on {payoverLagExample(lag)}. Raptor
                guessed this one &mdash; it is the date the trust overview quotes beside every
                cycle still holding money.
              </p>
            </Card>
            <Card>
              <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-400">
                How a payment out is settled
              </div>
              <label className="mt-2 flex items-start gap-2.5 text-[13.5px] text-slate-800">
                <input type="checkbox" className="mt-1" checked={statementOnly}
                  data-testid="statement-only"
                  onChange={(e) => { void saveStatementOnly(e.target.checked) }} />
                <span>
                  <span className="font-medium">From the bank statement only</span>
                  <span className="block text-xs text-slate-400 mt-0.5">
                    {statementOnly
                      ? 'A payover or refund is paid only when its line on the trust statement is allocated. Mark paid is switched off.'
                      : 'Off: a payment can also be marked paid by hand, and the statement confirms it later. Turn on at go-live.'}
                  </span>
                </span>
              </label>
            </Card>
            {/*
              WHERE THE TRUST OVERVIEW'S BANK FIGURE STARTS. Raptor only knows the statements that
              were imported, so without this the "in the trust account" figure leaves out whatever
              the account held before the first one (the firm, 10 Oct: the R15 021.04 "difference"
              was exactly that). Asked once, at go-live, off the bank's own statement, with a reason
              -- moving it moves the reconciliation, so it is logged like a rate.
            */}
            <Card>
              <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-400">
                Trust account opening balance
              </div>
              <div className="mt-1 flex items-baseline gap-3">
                <span className={clsx('text-[22px] font-medium tabular-nums',
                  opening?.asAt ? 'text-slate-800' : 'text-amber-700')} data-testid="opening-balance">
                  {opening?.asAt && opening.amount !== null ? rand(opening.amount) : 'Not captured'}
                </span>
                <button type="button" onClick={() => setOpeningModal(true)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-[12.5px] font-medium text-slate-700 hover:bg-slate-100">
                  {opening?.asAt ? 'Change' : 'Capture'}
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                {opening?.asAt
                  ? `The bank's balance at the end of ${openingDay(opening.asAt)}. The trust overview adds every statement line after that day.`
                  : 'The bank\u2019s balance on the day before the first statement you import. Until it is captured, the trust overview counts imported statement lines only.'}
              </p>
            </Card>
            {/*
              HELD FOR SWORDFISH PAYOVERS (S10), BESIDE THE OPENING BECAUSE IT IS PART OF IT: the money in
              the account at the cut-over that Swordfish, not Raptor, still pays out (11 Dec and 11 Jan).
              Swordfish cannot say whose it is, so it is one figure, set once with where it comes from.
              What is left after the last Swordfish run is the firm's to decide; nothing here closes it.
            */}
            <Card>
              <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-400">
                Held for Swordfish payovers
              </div>
              <div className="mt-1 flex items-baseline gap-3">
                <span className={clsx('text-[22px] font-medium tabular-nums', swordfish ? 'text-slate-800' : 'text-slate-400')}
                  data-testid="swordfish-holding">
                  {swordfish ? rand(swordfish.amount) : 'Not set'}
                </span>
                <button type="button" onClick={() => setSwordfishModal(true)} disabled={!opening?.asAt}
                  data-testid="swordfish-holding-set"
                  title={opening?.asAt ? undefined : 'Capture the opening balance first: the holding is part of it.'}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-[12.5px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                  {swordfish ? 'Change' : 'Set'}
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-400" data-testid="swordfish-holding-note">
                {swordfish
                  ? `Set at the opening (${swordfish.asAt ? openingDay(swordfish.asAt) : 'no opening'})${swordfish.setBy ? ` by ${swordfish.setBy}` : ''}: ${swordfish.reason}. `
                    + `${rand(swordfish.paidOut)} paid out (${swordfish.lines} ${swordfish.lines === 1 ? 'line' : 'lines'}), ${rand(swordfish.left)} left. `
                    + 'Its payouts are taken off it under To sort, Statement lines.'
                  : 'The trust money at the cut-over that Swordfish still pays out. Part of the opening balance, so it is set after it.'}
              </p>
            </Card>
            {/*
              BALANCES BROUGHT FORWARD (S10, HANDOFF §3a item 3), beside the other two things set once at
              the cut-over: what each client owed the firm, or was owed, in Swordfish, from Camille's
              Trust Debtors workbook. Its own page, because it is a file read and a row-by-row match.
            */}
            <Card>
              <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-400">
                Balances brought forward
              </div>
              <div className="mt-1 flex items-baseline gap-3">
                <Link to="/trust/brought-forward" data-testid="brought-forward-open"
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-[12.5px] font-medium text-slate-700 hover:bg-slate-100">
                  Bring forward from the Trust Debtors sheet
                </Link>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                What each client owed the firm, or was owed, at the cut-over. Owed comes off their next payover; a credit is paid with it.
              </p>
            </Card>
            {/*
              WHAT SWORDFISH HAD ALREADY TAKEN ON EACH IMPORTED ACCOUNT (Raptor H22, 3 Dec), from its Payover Details
              Report -- so the engine splits the next payment against what is really left. Its own page, like the
              balances above: a file read, a match account by account, and a list of what was held back.
            */}
            <Card>
              <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-400">
                Opening positions from Swordfish
              </div>
              <div className="mt-1 flex items-baseline gap-3">
                <Link to="/trust/swordfish-openings" data-testid="swordfish-openings-open"
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-[12.5px] font-medium text-slate-700 hover:bg-slate-100">
                  Set them from the Payover Details Report
                </Link>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                The interest, fees and capital Swordfish took on each account it handed over. Only accounts that reconcile are opened.
              </p>
            </Card>
          </div>

          <Card padded={false}>
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-400">
                Annexure B tariff, as the engine reads it
              </span>
              <span className="text-xs text-slate-400">
                Read-only — a tariff row is what a debtor was charged on the day
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] list-table whitespace-nowrap">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-slate-400 text-slate-400">
                    <th className="px-4 py-2.5">Item</th>
                    <th className="px-4 py-2.5">What it covers</th>
                    <th className="px-4 py-2.5 text-right">Rate</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5 text-right">Cap</th>
                    <th className="px-4 py-2.5">In force</th>
                  </tr>
                </thead>
                <tbody>
                  {tariffs.map((t) => (
                    <tr key={t.id} className="border-b border-slate-50 text-sm">
                      <td className="px-4 py-2.5 font-medium">{t.item}</td>
                      <td className="px-4 py-2.5 text-slate-600">{t.description}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{t.rate === null ? '—' : ratePercent(Number(t.rate))}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{t.fixed_amount === null ? '—' : rand(Number(t.fixed_amount))}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{t.cap_excl_vat === null ? '—' : rand(Number(t.cap_excl_vat))}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-500">
                        {t.effective_from}{t.effective_to ? ` to ${t.effective_to}` : ' onwards'}
                      </td>
                    </tr>
                  ))}
                  {tariffs.length === 0 && (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-400">No tariff rows.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="px-4 py-3 text-xs text-slate-400">
              src/lib/annexureB.ts is the other copy and the one the app prices from; this table
              exists because the allocation engine runs in the database. A new period is a
              migration, because it is a fact about a gazette rather than a preference.
            </p>
          </Card>

          <Card padded={false}>
            <div className="border-b border-slate-100 px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-400">
              Commission, per client
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] list-table whitespace-nowrap">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-slate-400 text-slate-400">
                    <th className="px-4 py-2.5">Client</th>
                    <th className="px-4 py-2.5 text-right">Accounts</th>
                    <th className="px-4 py-2.5 text-right">Rate</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {rates.map((c) => (
                    <tr key={c.id} className="border-b border-slate-50 text-sm">
                      <td className="px-4 py-2.5">
                        <span className="font-medium text-slate-800">{c.name}</span>
                        {c.code && <span className="ml-2 text-xs text-slate-400">{c.code}</span>}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">{c.accounts.toLocaleString('en-ZA')}</td>
                      <td className="px-4 py-2.5 text-right">
                        <RuleCell c={c} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {/* A SCALE CAN BE CHANGED HERE TOO, and so can one the register shows with
                            no boundaries -- those are exactly the clients that need it. */}
                        <button type="button" onClick={() => setEditing(c)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[12.5px] font-medium text-slate-700 hover:bg-slate-100">
                          {ruleKind({ commissionRate: c.rate, commissionBands: c.bands, commissionTiers: c.tiers }) === 'none' ? 'Set' : 'Change'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="px-4 py-3 text-xs text-slate-400">
              A rate is a fraction everywhere in Raptor — 0.30 is thirty per cent. On a sliding
              scale each account gets ONE rate, from the band its capital handed over falls in,
              decided once at handover &mdash; an account at exactly a boundary takes the lower
              band&rsquo;s rate. An imported account keeps the rate Swordfish billed it.
            </p>
          </Card>

          <Card padded={false}>
            <div className="border-b border-slate-100 px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.07em] text-slate-400">
              Who changed what
            </div>
            <div className="divide-y divide-slate-50">
              {changes.map((c) => (
                <div key={c.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                  <span className="text-xs tabular-nums text-slate-400">
                    {new Date(c.changedAt).toLocaleString('en-ZA', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className="font-medium text-slate-800">{c.setting}</span>
                  <span className="text-slate-500">{c.oldValue ?? '—'} → {c.newValue ?? '—'}</span>
                  {c.scope && <span className="text-xs text-slate-400">{c.scope}</span>}
                  <span className="text-xs text-slate-400">{c.changedBy ?? 'unknown'}</span>
                  {c.reason && <span className="w-full text-xs text-slate-500">{c.reason}</span>}
                </div>
              ))}
              {changes.length === 0 && (
                <p className="px-4 py-8 text-center text-sm text-slate-400">Nothing has been changed yet.</p>
              )}
            </div>
          </Card>
        </>
      )}

      {vatModal && vatRate !== null && (
        <ChangeModal
          title="Change the VAT rate"
          label="VAT rate"
          current={vatRate}
          note="Applied to every fee and commission line raised from now on. Lines already raised keep the rate they were raised at — they are what a client was invoiced."
          onClose={() => setVatModal(false)}
          onSave={async (fraction, reason) => {
            const { error: e } = await supabase.from('firm_settings').update({ vat_rate: fraction }).eq('id', true)
            if (e) throw new Error(e.message)
            await logSettingChange({
              setting: 'vat_rate', oldValue: ratePercent(vatRate), newValue: ratePercent(fraction), reason,
            })
            setVatModal(false)
            await load()
          }}
        />
      )}

      {openingModal && (
        <OpeningModal current={opening} onClose={() => setOpeningModal(false)}
          onSave={async (amount, asAt, reason) => {
            await setTrustOpening(amount, asAt, reason)
            setOpeningModal(false)
            await load()
          }} />
      )}

      {swordfishModal && opening?.asAt && (
        <SwordfishModal current={swordfish} opening={opening} onClose={() => setSwordfishModal(false)}
          onSave={async (amount, reason) => {
            await setSwordfishHolding(amount, reason)
            setSwordfishModal(false)
            await load()
          }} />
      )}

      {editing && (
        <CommissionModal
          client={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => { setEditing(null); await load() }}
        />
      )}
    </div>
  )
}

interface RateRow extends CommissionModalClient {
  code: string | null
  accounts: number
}

/**
 * THE RULE, AS THE FIRM WOULD SAY IT. Four states, and the one that matters most is the amber one:
 * a client the register shows on a scale whose rand boundaries nobody has typed. "No rate" there
 * would be wrong twice -- the client HAS rates, four of them, and what is missing is where they
 * change. It is also the state that stops a handover, so it is the one somebody has to see.
 */
function RuleCell({ c }: { c: RateRow }) {
  const kind = ruleKind({ commissionRate: c.rate, commissionBands: c.bands, commissionTiers: c.tiers })
  if (kind === 'scale') {
    return (
      <div className="text-right">
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11.5px] font-medium text-slate-600">Sliding scale</span>
        <div className="mt-1 text-[11.5px] tabular-nums text-slate-500">
          {c.bands!.map((_, i) => <div key={i}>{bandWords(c.bands!, i)}</div>)}
        </div>
      </div>
    )
  }
  if (kind === 'scale_without_bands') {
    return (
      <div className="text-right">
        <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11.5px] font-semibold text-amber-800">Scale, boundaries missing</span>
        <div className="mt-1 text-[11.5px] text-slate-500">{tierWords(c.tiers!)}</div>
      </div>
    )
  }
  if (kind === 'flat') return <span className="tabular-nums">{ratePercent(c.rate!)}</span>
  return <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11.5px] font-semibold text-amber-800">No rate</span>
}

/** One number, a reason, and a note saying what it will do. Every change here writes an audit line. */
function ChangeModal({ title, label, current, note, onClose, onSave }: {
  title: string; label: string; current: number; note: string
  onClose: () => void
  onSave: (fraction: number, reason: string) => Promise<void>
}) {
  const [percent, setPercent] = useState(String(Math.round(current * 10000) / 100))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fraction = Number(percent) / 100
  const valid = Number.isFinite(fraction) && fraction >= 0 && fraction < 1 && reason.trim().length > 0

  return (
    <Modal title={title} onClose={onClose} width={440}>
      <div className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">{label}</label>
          <div className="flex items-center gap-2">
            <input value={percent} onChange={(e) => setPercent(e.target.value)} inputMode="decimal"
              className={clsx(inputClass, 'w-24')} />
            <span className="text-sm text-slate-500">
              per cent{Number.isFinite(fraction) ? ` · stored as ${fraction}` : ''}
            </span>
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">Why</label>
          <input value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass}
            placeholder="A new mandate, a gazette, a correction…" />
          <p className="mt-1 text-xs text-slate-400">
            Required. Only you know why, and in a month nobody will.
          </p>
        </div>
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">{note}</p>
        {error && <p className="rounded-lg bg-negative-50 px-3 py-2 text-[13px] text-negative-700">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <button type="button" onClick={onClose} className="rounded-lg px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
          <button type="button" disabled={!valid || busy}
            onClick={() => {
              setBusy(true); setError(null)
              void onSave(fraction, reason.trim())
                .catch((e: unknown) => setError(e instanceof Error ? e.message : 'That did not save.'))
                .finally(() => setBusy(false))
            }}
            className="rounded-lg bg-navy-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-navy-800 disabled:opacity-50">
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * THE LAG IN THE FIRM'S WORDS, NOT IN MONTHS.
 *
 * "1" on its own is meaningless on a settings card: a month after WHAT. Both halves of the
 * sentence are drawn, here and in the note under it, because the only way somebody can tell this
 * box is set wrongly is by reading the date it produces.
 */
function payoverLagLabel(months: number): string {
  if (months === 0) return 'The day after it closes'
  if (months === 1) return 'A month later'
  return `${months} months later`
}

/** The same rule as a date somebody can check against their own bank statement. */
function payoverLagExample(months: number): string {
  const month = ['Sep', 'Oct', 'Nov', 'Dec'][Math.min(Math.max(months, 0), 3)]
  return `11 ${month}`
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December']
/* Written out rather than through Intl: en-ZA abbreviates September to "Sept" (CLAUDE.md). */
function openingDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

/**
 * AN AMOUNT, THE DAY IT WAS THE BALANCE, AND WHERE IT CAME FROM. The database refuses a day that
 * has not ended and a reason shorter than a sentence; the screen asks for the same so the refusal
 * is never the first thing somebody sees.
 */
function OpeningModal({ current, onClose, onSave }: {
  current: TrustOpening | null
  onClose: () => void
  onSave: (amount: number, asAt: string, reason: string) => Promise<void>
}) {
  const today = clockToday()
  const [amount, setAmount] = useState(current?.amount !== null && current?.amount !== undefined ? current.amount.toFixed(2) : '')
  const [asAt, setAsAt] = useState(current?.asAt ?? '')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /* A space groups thousands; a comma before one or two last digits is the cents (readRand). */
  const value = readRand(amount) ?? NaN
  const valid = amount.trim() !== '' && Number.isFinite(value) && /^\d{4}-\d{2}-\d{2}$/.test(asAt)
    && asAt <= today && reason.trim().length >= 10

  return (
    <Modal title="Trust account opening balance" onClose={onClose} width={460}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Balance (R)</label>
            <AmountInput value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal"
              className={inputClass} placeholder="0.00" data-testid="opening-amount" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">At the end of</label>
            <input type="date" value={asAt} max={today} onChange={(e) => setAsAt(e.target.value)}
              className={inputClass} data-testid="opening-date" />
          </div>
        </div>
        {/*
          SAID, NOT JUST GREYED OUT. The iPad's date wheel ignores `max`, so a day after today can be
          picked -- and on staging "today" is the staging clock's, which can be months behind the real
          date. The firm picked 10 Oct with the clock on 10 Jun and Save simply stayed grey (10 Oct).
        */}
        {/^\d{4}-\d{2}-\d{2}$/.test(asAt) && asAt > today && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="opening-future">
            That day is after today ({today}{firmClockState()?.staging ? ', the staging date' : ''}). The
            opening balance has to be a day that has already ended -- pick {today} or earlier.
          </p>
        )}
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">Where it comes from</label>
          <input value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass}
            placeholder="e.g. FNB trust statement, closing balance 30 September" data-testid="opening-reason" />
          <p className="mt-1 text-xs text-slate-400">Required, at least ten characters. It is kept with the change.</p>
        </div>
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
          Use the closing balance on the bank&rsquo;s own statement for that day. Statement lines
          dated on or before it are already inside this figure and are not added again; lines after
          it are.
        </p>
        {error && <p className="rounded-lg bg-negative-50 px-3 py-2 text-[13px] text-negative-700">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <button type="button" onClick={onClose} className="rounded-lg px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
          <button type="button" disabled={!valid || busy}
            onClick={() => {
              setBusy(true); setError(null)
              void onSave(value, asAt, reason.trim())
                .catch((e: unknown) => setError(e instanceof Error ? e.message : 'That did not save.'))
                .finally(() => setBusy(false))
            }}
            className="rounded-lg bg-navy-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-navy-800 disabled:opacity-50">
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * WHAT IS HELD FOR SWORDFISH, AND WHERE THE FIGURE COMES FROM (S10). The database refuses more than the
 * opening balance, less than has already been paid out of it, and a reason shorter than a sentence; the
 * screen asks for the same so the refusal is never the first thing somebody sees.
 */
function SwordfishModal({ current, opening, onClose, onSave }: {
  current: SwordfishHolding | null
  opening: TrustOpening
  onClose: () => void
  onSave: (amount: number, reason: string) => Promise<void>
}) {
  const [amount, setAmount] = useState(current ? current.amount.toFixed(2) : '')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const value = readRand(amount) ?? NaN
  const ceiling = opening.amount ?? 0
  const floor = current?.paidOut ?? 0
  const valid = amount.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= ceiling && value >= floor
    && reason.trim().length >= 10

  return (
    <Modal title="Held for Swordfish payovers" onClose={onClose} width={460}>
      <div className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">Amount (R)</label>
          <AmountInput value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal"
            className={inputClass} placeholder="0.00" data-testid="swordfish-amount" />
          <p className="mt-1 text-xs text-slate-400">
            Part of the opening of {rand(ceiling)} at the end of {opening.asAt ? openingDay(opening.asAt) : '—'}
            {floor > 0 ? `; ${rand(floor)} has already been paid out of it, so not less than that` : ''}.
          </p>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">Where it comes from</label>
          <input value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass}
            placeholder="e.g. opening balance less Raptor's receipts after the cut-over" data-testid="swordfish-reason" />
          <p className="mt-1 text-xs text-slate-400">Required, at least ten characters. It is kept with the change.</p>
        </div>
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
          The money in the trust account at the cut-over that Swordfish will still pay out, on 11 December and
          11 January. Swordfish cannot say what it owes each client, so it is held as one figure; its payouts
          and drawings come off it under To sort. What is left after the last Swordfish run is the firm&rsquo;s
          to decide &mdash; firm fees can be written off, client money cannot.
        </p>
        {error && <p className="rounded-lg bg-negative-50 px-3 py-2 text-[13px] text-negative-700">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <button type="button" onClick={onClose} className="rounded-lg px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
          <button type="button" disabled={!valid || busy} data-testid="swordfish-save"
            onClick={() => {
              setBusy(true); setError(null)
              void onSave(value, reason.trim())
                .catch((e: unknown) => setError(e instanceof Error ? e.message : 'That did not save.'))
                .finally(() => setBusy(false))
            }}
            className="rounded-lg bg-navy-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-navy-800 disabled:opacity-50">
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
