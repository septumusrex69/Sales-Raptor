import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileDown, Loader2, Plus, Trash2 } from 'lucide-react'
import { Card } from '../ui/Card'
import { Modal, controlClass, inputClass } from '../ui/Modal'
import { useAuth } from '../../store/AuthContext'
import { canRaiseQuotes, canViewBusiness } from '../../lib/permissions'
import { fetchFirmSettings } from '../../lib/firmSettings'
import { defaultOf, fetchLetterheads, type Letterhead } from '../../lib/letterheads'
import { letterPdfBytes } from '../../lib/letterAttachment'
import { downloadBlob } from '../../lib/fileSave'
import type { Company } from '../../types'
import {
  lineProblems, lineTotal, longDate, looksLikeLetters, money, nextSteps, quoteDocument, quoteFileName, standing, totals,
  type ClientQuote, type QuoteFirm, type QuoteLine,
} from '../../lib/clientQuotes'
import {
  cancelInvoice, fetchClientQuotes, fetchServicePrices, issueInvoice, saveClientQuote, setQuoteStatus,
  type ServicePrice,
} from '../../lib/clientQuotesApi'

/**
 * QUOTES AND INVOICES, ON THE CLIENT (Raptor · Handover 22, Stephan, 3 Dec).
 *
 * "This can happen in the client section ... you could just issue an invoice or a quotation for them to
 * accept." One list, because it is one document: a quote, then the same row as a tax invoice once it is
 * issued. Paying it is NOT done here -- an issued invoice is a charge the client owes the business
 * account, and "What this client owes" directly above takes the payment, in part or in full, the way it
 * does for every other invoice. A second "mark paid" button here would be a second way to be paid.
 *
 * For whoever may quote (quotes.raise: liaisons, sales, administrators), and drawn for nobody else: the database
 * answers nobody else either. Cancelling an invoice takes business.view on top, as the database does.
 */
const BUNDLED: Letterhead = {
  id: 'bundled', name: 'Bredell Ferreira', storagePath: '', url: '/letters/demand/letterhead.jpg',
} as Letterhead

/* `touched`: the letters box was set by hand, so the words no longer decide it. */
type Draft = { key: number; servicePriceId: string | null; description: string; quantity: string; unitPrice: string; letters: boolean; touched: boolean }
const blank = (key: number): Draft => ({ key, servicePriceId: null, description: '', quantity: '1', unitPrice: '', letters: false, touched: false })
const num = (t: string): number => { const v = Number(t.replace(/[\sR,]/g, '')); return t.trim() === '' || !Number.isFinite(v) ? NaN : v }
const asLines = (rows: Draft[]): QuoteLine[] => rows.map((r) => ({
  servicePriceId: r.servicePriceId, kind: r.letters ? 'letter_of_demand' as const : 'service' as const, description: r.description, quantity: num(r.quantity), unitPrice: num(r.unitPrice),
}))

export function ClientQuotesPanel({ company, onChanged }: { company: Company; onChanged?: () => void }) {
  const { currentUser } = useAuth()
  const may = canRaiseQuotes(currentUser)
  const mayCancel = canViewBusiness(currentUser)
  const [quotes, setQuotes] = useState<ClientQuote[] | null>(null)
  const [prices, setPrices] = useState<ServicePrice[]>([])
  const [vatRate, setVatRate] = useState(0)
  const [firm, setFirm] = useState<QuoteFirm>({})
  const [letterhead, setLetterhead] = useState<Letterhead>(BUNDLED)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string | null; number: string | null } | null>(null)
  const [rows, setRows] = useState<Draft[]>([blank(1)])
  const [validUntil, setValidUntil] = useState('')
  const [notes, setNotes] = useState('')
  const [cancelling, setCancelling] = useState<ClientQuote | null>(null)
  const [reason, setReason] = useState('')

  const load = useCallback(async () => {
    try { setQuotes(await fetchClientQuotes(company.id)) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); setQuotes([]) }
  }, [company.id])
  useEffect(() => {
    if (!may) return
    void load()
    void fetchServicePrices().then(setPrices).catch(() => setPrices([]))
    void fetchFirmSettings().then((f) => { setFirm(f); setVatRate(f.vatRate ?? 0) }).catch(() => {})
    void fetchLetterheads().then((all) => { const d = defaultOf(all); if (d) setLetterhead(d) }).catch(() => {})
  }, [may, load])

  const lines = useMemo(() => asLines(rows), [rows])
  const problems = useMemo(() => lineProblems(lines), [lines])
  const sum = useMemo(() => totals(lines.filter((l) => Number.isFinite(l.quantity) && Number.isFinite(l.unitPrice)), vatRate), [lines, vatRate])

  if (!may) return null

  function open(q: ClientQuote | null) {
    setError(null)
    setEditing({ id: q?.id ?? null, number: q?.quoteNumber ?? null })
    setRows(q ? q.lines.map((l, i) => ({
      key: i + 1, servicePriceId: l.servicePriceId, description: l.description,
      quantity: String(l.quantity), unitPrice: l.unitPrice.toFixed(2), letters: l.kind === 'letter_of_demand', touched: true,
    })) : [blank(1)])
    setValidUntil(q?.validUntil ?? ''); setNotes(q?.notes ?? '')
  }
  const patch = (key: number, p: Partial<Draft>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...p } : r)))

  async function run(label: string, job: () => Promise<unknown>) {
    setBusy(label); setError(null)
    try { await job(); await load(); onChanged?.() }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(null) }
  }

  async function save() {
    if (!editing || problems.length) return
    await run('save', async () => {
      await saveClientQuote({ id: editing.id, companyId: company.id, validUntil: validUntil || null, notes, lines })
      setEditing(null)
    })
  }

  async function pdf(q: ClientQuote) {
    await run(`pdf-${q.id}`, async () => {
      const doc = quoteDocument(q, {
        name: company.name, vatNumber: company.vatNumber, registrationNumber: company.registrationNumber, address: company.address,
      }, firm)
      const bytes = await letterPdfBytes({ doc, scope: 'collections', values: {}, filled: false, letterhead })
      downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), quoteFileName(q, company.name))
    })
  }

  const small = 'text-[12px] font-medium px-2 py-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50'

  return (
    <div data-testid="client-quotes"><Card className="p-5">
      <div className="flex items-baseline justify-between gap-3 flex-wrap mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">Quotes and invoices</h3>
          <p className="text-xs text-slate-400">
            A quote the client accepts becomes a tax invoice. Its payment is recorded on the client’s Account tab, under what they owe.
          </p>
        </div>
        <button type="button" onClick={() => open(null)} data-testid="quote-new"
          className="flex items-center gap-1.5 rounded-lg bg-navy-950 px-3 py-1.5 text-[13px] font-semibold text-white">
          <Plus size={14} /> New quote
        </button>
      </div>

      {error && !editing && !cancelling && <p className="text-[13px] text-negative-700 mb-2">{error}</p>}

      {quotes === null ? (
        <div className="flex items-center gap-2 text-slate-400 text-sm py-3"><Loader2 size={15} className="animate-spin" /> Reading</div>
      ) : quotes.length === 0 ? (
        <p className="text-sm text-slate-500">Nothing quoted or invoiced for {company.name} yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-xs text-slate-400">
                <th className="py-1.5 pr-3 font-medium">Number</th>
                <th className="py-1.5 pr-3 font-medium">Date</th>
                <th className="py-1.5 pr-3 font-medium">For</th>
                <th className="py-1.5 pr-3 font-medium text-right">Total incl. VAT</th>
                <th className="py-1.5 pr-3 font-medium">Status</th>
                <th className="py-1.5 font-medium" />
              </tr>
            </thead>
            <tbody>
              {quotes.map((q) => {
                const can = nextSteps(q)
                const st = standing(q)
                return (
                  <tr key={q.id} className="border-t border-slate-100 align-top" data-testid={`quote-row-${q.quoteNumber}`}>
                    <td className="py-2 pr-3 font-medium text-slate-800 whitespace-nowrap">
                      {q.invoiceNumber ?? q.quoteNumber}
                      {q.invoiceNumber && <div className="text-[11px] font-normal text-slate-400">from {q.quoteNumber}</div>}
                    </td>
                    <td className="py-2 pr-3 text-slate-600 whitespace-nowrap">{longDate(q.invoicedOn ?? q.quotedOn)}</td>
                    <td className="py-2 pr-3 text-slate-600">{q.lines.map((l) => l.description).join('; ')}</td>
                    <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{money(q.subtotal + q.vat)}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      <span className={st === 'Paid' ? 'text-positive-700 font-medium' : st === 'Unpaid' || st === 'Part paid' ? 'text-amber-700 font-medium' : 'text-slate-600'}>
                        {st}
                      </span>
                      {st === 'Part paid' && <div className="text-[11px] text-slate-400">{money(q.paid)} in</div>}
                    </td>
                    <td className="py-2">
                      <div className="flex flex-wrap gap-1.5 justify-end">
                        <button type="button" className={small} disabled={!!busy} onClick={() => void pdf(q)}>
                          <FileDown size={12} className="inline -mt-0.5 mr-1" />PDF
                        </button>
                        {can.edit && <button type="button" className={small} disabled={!!busy} onClick={() => open(q)}>Edit</button>}
                        {can.send && <button type="button" className={small} disabled={!!busy} onClick={() => void run('s', () => setQuoteStatus(q.id, 'sent'))}>Mark sent</button>}
                        {can.accept && <button type="button" className={small} disabled={!!busy} onClick={() => void run('a', () => setQuoteStatus(q.id, 'accepted'))}>Accepted</button>}
                        {can.decline && <button type="button" className={small} disabled={!!busy} onClick={() => void run('d', () => setQuoteStatus(q.id, 'declined'))}>Declined</button>}
                        {can.reopen && <button type="button" className={small} disabled={!!busy} onClick={() => void run('r', () => setQuoteStatus(q.id, 'draft'))}>Reopen</button>}
                        {can.invoice && (
                          <button type="button" disabled={!!busy} data-testid={`quote-invoice-${q.quoteNumber}`}
                            onClick={() => {
                              /* SAID BEFORE IT IS DONE, because it cannot be undone into a quote: the number is spent
                                 and the client owes the amount from this press. */
                              if (window.confirm(`Turn ${q.quoteNumber} into a tax invoice for ${money(q.subtotal + q.vat)}? ${company.name} will owe this from now, and the invoice cannot be edited afterwards.`)) {
                                void run('i', () => issueInvoice(q.id))
                              }
                            }}
                            className="text-[12px] font-semibold px-2 py-1 rounded-md bg-brand-600 text-white disabled:opacity-50">
                            Turn into invoice
                          </button>
                        )}
                        {can.cancelInvoice && mayCancel && <button type="button" className={small} disabled={!!busy} onClick={() => { setReason(''); setError(null); setCancelling(q) }}>Cancel invoice</button>}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal title={editing.number ? `Edit ${editing.number}` : `New quote for ${company.name}`} width={760} onClose={() => setEditing(null)}
          footer={(
            <div className="flex items-center justify-between gap-3 w-full">
              <div className="text-[13px] text-slate-600 tabular-nums">
                Subtotal {money(sum.subtotal)} · VAT {money(sum.vat)} · <span className="font-semibold text-slate-800" data-testid="quote-total">Total {money(sum.total)}</span>
              </div>
              <button type="button" onClick={() => void save()} disabled={problems.length > 0 || busy === 'save'} data-testid="quote-save"
                className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {busy === 'save' ? 'Saving' : 'Save quote'}
              </button>
            </div>
          )}>
          <div className="space-y-3">
            {rows.map((r, i) => (
              <div key={r.key} className="grid grid-cols-[1fr_4.5rem_7.5rem_6.5rem_2rem] gap-2 items-start" data-testid={`quote-line-${i + 1}`}>
                <div>
                  {prices.some((p) => p.active) && (
                    <select className={`${inputClass} mb-1.5`} value={r.servicePriceId ?? ''} aria-label={`Line ${i + 1} from the price list`}
                      onChange={(e) => {
                        const p = prices.find((x) => x.id === e.target.value)
                        patch(r.key, p
                          ? { servicePriceId: p.id, description: p.name, unitPrice: p.unitPrice.toFixed(2), ...(r.touched ? {} : { letters: looksLikeLetters(p.name) }) }
                          : { servicePriceId: null })
                      }}>
                      <option value="">Not on the price list</option>
                      {prices.filter((p) => p.active || p.id === r.servicePriceId).map((p) => (
                        <option key={p.id} value={p.id}>{p.name} · {money(p.unitPrice)}</option>
                      ))}
                    </select>
                  )}
                  <input className={inputClass} placeholder="What it is for" value={r.description} aria-label={`Line ${i + 1} description`}
                    onChange={(e) => patch(r.key, { description: e.target.value, ...(r.touched ? {} : { letters: looksLikeLetters(e.target.value) }) })} />
                  {/* LETTERS OF DEMAND, MARKED ON THE LINE: each one on a paid invoice lets one letter go out from the
                      letter builder (Stephan: "a letter of demand can only be sent once it's been paid"). */}
                  <label className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                    <input type="checkbox" checked={r.letters} data-testid={`quote-line-${i + 1}-letters`}
                      onChange={(e) => patch(r.key, { letters: e.target.checked, touched: true })} />
                    Letters of demand: each one paid lets one letter go out
                  </label>
                </div>
                <input className={inputClass} inputMode="decimal" value={r.quantity} aria-label={`Line ${i + 1} quantity`}
                  onChange={(e) => patch(r.key, { quantity: e.target.value })} />
                <input className={inputClass} inputMode="decimal" placeholder="Price excl. VAT" value={r.unitPrice} aria-label={`Line ${i + 1} unit price`}
                  onChange={(e) => patch(r.key, { unitPrice: e.target.value })} />
                <div className="text-sm text-right tabular-nums pt-2 text-slate-600">
                  {Number.isFinite(lines[i].quantity) && Number.isFinite(lines[i].unitPrice) ? money(lineTotal(lines[i])) : ''}
                </div>
                <button type="button" aria-label={`Remove line ${i + 1}`} disabled={rows.length === 1}
                  onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}
                  className="pt-2 text-slate-400 hover:text-negative-700 disabled:opacity-30"><Trash2 size={15} /></button>
              </div>
            ))}
            <button type="button" className={controlClass} data-testid="quote-add-line"
              onClick={() => setRows((all) => [...all, blank(Math.max(...all.map((x) => x.key)) + 1)])}>
              <Plus size={13} className="inline -mt-0.5 mr-1" />Add a line
            </button>
            {prices.length === 0 && mayCancel && (
              <p className="text-xs text-slate-400">
                Lines are typed. Lines you use often can be saved under <Link to="/business/invoicing" className="underline">Business, Invoicing</Link> and picked here.
              </p>
            )}
            <div className="grid grid-cols-[11rem_1fr] gap-3 pt-2">
              <label className="text-xs font-medium text-slate-500">Valid until
                <input type="date" className={`${inputClass} mt-1`} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
              </label>
              <label className="text-xs font-medium text-slate-500">Note on the quote
                <input className={`${inputClass} mt-1`} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
            </div>
            <p className="text-xs text-slate-400">Prices are before VAT. VAT at {Math.round(vatRate * 10000) / 100}% is added from Settings.</p>
            {problems.length > 0 && rows.some((r) => r.description || r.unitPrice) && (
              <p className="text-xs text-amber-700">{problems[0]}</p>
            )}
            {error && <p className="text-[13px] text-negative-700">{error}</p>}
          </div>
        </Modal>
      )}

      {cancelling && (
        <Modal title={`Cancel ${cancelling.invoiceNumber}`} onClose={() => setCancelling(null)}
          footer={(
            <button type="button" disabled={!reason.trim() || !!busy}
              onClick={() => void run('c', async () => { await cancelInvoice(cancelling.id, reason); setCancelling(null) })}
              className="rounded-lg bg-negative-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              Cancel the invoice
            </button>
          )}>
          <p className="text-sm text-slate-600 mb-3">
            {company.name} will no longer owe {money(cancelling.subtotal + cancelling.vat)}. The invoice keeps its number, marked cancelled, and the number is not used again.
          </p>
          <input className={inputClass} placeholder="Why it is being cancelled" value={reason} onChange={(e) => setReason(e.target.value)} />
          {error && <p className="text-[13px] text-negative-700 mt-2">{error}</p>}
        </Modal>
      )}
    </Card></div>
  )
}
