import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Card } from '../../components/ui/Card'
import { controlClass, inputClass } from '../../components/ui/Modal'
import { useAuth } from '../../store/AuthContext'
import { money } from '../../lib/clientQuotes'
import {
  addServicePrice, fetchDocumentSeries, fetchServicePrices, previewNumber, setDocumentSeries, updateServicePrice,
  type DocumentSeries, type ServicePrice,
} from '../../lib/clientQuotesApi'

/**
 * INVOICING, ON THE BUSINESS WORKSPACE (Raptor H22): how quotes and invoices are numbered, and the lines the firm
 * quotes often. The quotes themselves are on each client.
 *
 * THE NUMBERING CONTINUES THE FIRM'S OWN SERIES. Stephan: "invoice numbers ... should continue in existing series",
 * with the leading zeros. So the prefix, the next number and the digits are set here, and set_document_series
 * refuses to go back over a number already issued.
 *
 * SAVED LINES ARE OPTIONAL. "We don't have fixed prices for each service": a quote's lines are typed, and this list
 * only saves typing for the ones that come up often. Nothing is shipped in it. Changing one changes nothing already
 * quoted -- a quote's line carries its own price from the day it was written.
 */
const num = (t: string): number => { const v = Number(t.replace(/[\sR,]/g, '')); return t.trim() === '' || !Number.isFinite(v) ? NaN : v }

export function BusinessInvoicing() {
  const { currentUser } = useAuth()
  const [rows, setRows] = useState<ServicePrice[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [edit, setEdit] = useState<{ id: string; name: string; price: string } | null>(null)
  const uid = currentUser?.id ?? null

  const load = useCallback(async () => {
    try { setRows(await fetchServicePrices()) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); setRows([]) }
  }, [])
  useEffect(() => { void load() }, [load])

  async function run(job: () => Promise<void>) {
    setError(null)
    try { await job(); await load() } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }
  const canAdd = name.trim() !== '' && num(price) >= 0
  const [series, setSeries] = useState<DocumentSeries[]>([])
  const [seriesNote, setSeriesNote] = useState<string | null>(null)
  const loadSeries = useCallback(async () => {
    try { setSeries(await fetchDocumentSeries()) } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }, [])
  useEffect(() => { void loadSeries() }, [loadSeries])
  const editSeries = (k: DocumentSeries['series'], p: Partial<DocumentSeries>) =>
    setSeries((all) => all.map((x) => (x.series === k ? { ...x, ...p } : x)))
  async function saveSeries(x: DocumentSeries) {
    setError(null); setSeriesNote(null)
    try { await setDocumentSeries(x); await loadSeries(); setSeriesNote(`The next ${x.series === 'INV' ? 'invoice' : 'quote'} will be ${previewNumber(x)}.`) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-baseline gap-3 flex-wrap">
        <h1 className="text-xl font-semibold tracking-tight text-slate-800">Invoicing</h1>
        <span className="text-xs text-slate-400">How quotes and invoices are numbered, and lines you quote often</span>
      </div>

      {error && <Card className="p-4 text-sm text-negative-700 bg-negative-50 border-negative-100">{error}</Card>}

      <Card className="p-4" data-testid="invoice-numbering">
        <h2 className="text-sm font-semibold text-slate-800 mb-1">Numbering</h2>
        <p className="text-xs text-slate-400 mb-3">Continue the firm’s own series: set the next number once. A number already issued is never used again.</p>
        <div className="space-y-2">
          {series.map((x) => (
            <div key={x.series} className="flex flex-wrap items-end gap-2" data-testid={`series-${x.series}`}>
              <div className="w-20 text-sm font-medium text-slate-700 pb-2">{x.series === 'INV' ? 'Invoices' : 'Quotes'}</div>
              <label className="text-xs font-medium text-slate-500 w-28">Prefix
                <input className={`${inputClass} mt-1`} value={x.prefix} onChange={(e) => editSeries(x.series, { prefix: e.target.value })} />
              </label>
              <label className="text-xs font-medium text-slate-500 w-32">Next number
                <input className={`${inputClass} mt-1`} inputMode="numeric" value={String(x.next)}
                  onChange={(e) => editSeries(x.series, { next: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
              </label>
              <label className="text-xs font-medium text-slate-500 w-24">Digits
                <input className={`${inputClass} mt-1`} inputMode="numeric" value={String(x.width)}
                  onChange={(e) => editSeries(x.series, { width: Number(e.target.value.replace(/\D/g, '')) || 0 })} />
              </label>
              <div className="text-sm text-slate-600 pb-2 min-w-[8rem]">Next: <span className="font-semibold tabular-nums">{previewNumber(x)}</span></div>
              <button type="button" className={controlClass} onClick={() => void saveSeries(x)}>Save</button>
            </div>
          ))}
        </div>
        {seriesNote && <p className="text-xs text-positive-700 mt-2">{seriesNote}</p>}
      </Card>

      <div>
        <h2 className="text-sm font-semibold text-slate-800">Saved lines</h2>
        <p className="text-xs text-slate-400">Optional. A quote’s lines are typed; save the ones that come up often, with their usual price before VAT.</p>
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-medium text-slate-500 flex-1 min-w-[14rem]">Service
            <input className={`${inputClass} mt-1`} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Letter of demand" data-testid="price-name" />
          </label>
          <label className="text-xs font-medium text-slate-500 w-40">Price excl. VAT
            <input className={`${inputClass} mt-1`} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} data-testid="price-amount" />
          </label>
          <button type="button" disabled={!canAdd} data-testid="price-add"
            onClick={() => void run(async () => { await addServicePrice(name, num(price), uid); setName(''); setPrice('') })}
            className="rounded-lg bg-navy-950 px-3.5 py-2 text-[13px] font-semibold text-white disabled:opacity-50">
            Save the line
          </button>
        </div>
      </Card>

      {rows === null ? (
        <div className="flex items-center gap-2 text-slate-400 text-sm py-6"><Loader2 size={16} className="animate-spin" /> Reading the list</div>
      ) : rows.length === 0 ? (
        <Card className="p-6 text-sm text-slate-500 text-center">
          Nothing saved. Each line of a quote is typed by hand, which is how most will be.
        </Card>
      ) : (
        <Card className="overflow-hidden p-0">
          <table className="w-full list-table">
            <thead>
              <tr><th className="text-left">Service</th><th className="text-right">Price excl. VAT</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.active ? '' : 'text-slate-400'}>
                  {edit?.id === r.id ? (
                    <>
                      <td><input className={inputClass} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></td>
                      <td className="text-right"><input className={`${inputClass} text-right`} inputMode="decimal" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} /></td>
                      <td className="text-right whitespace-nowrap">
                        <button type="button" className={controlClass} disabled={!edit.name.trim() || !(num(edit.price) >= 0)}
                          onClick={() => void run(async () => { await updateServicePrice(r.id, { name: edit.name, unitPrice: num(edit.price) }, uid); setEdit(null) })}>Save</button>{' '}
                        <button type="button" className={controlClass} onClick={() => setEdit(null)}>Cancel</button>
                      </td>
                    </>
                  ) : (
                    <>
                      <td>{r.name}{!r.active && ' (no longer offered)'}</td>
                      <td className="text-right tabular-nums">{money(r.unitPrice)}</td>
                      <td className="text-right whitespace-nowrap">
                        <button type="button" className={controlClass} onClick={() => setEdit({ id: r.id, name: r.name, price: r.unitPrice.toFixed(2) })}>Change</button>{' '}
                        <button type="button" className={controlClass} onClick={() => void run(() => updateServicePrice(r.id, { active: !r.active }, uid))}>
                          {r.active ? 'Stop offering' : 'Offer again'}
                        </button>
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}
