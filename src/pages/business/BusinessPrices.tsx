import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Card } from '../../components/ui/Card'
import { controlClass, inputClass } from '../../components/ui/Modal'
import { useAuth } from '../../store/AuthContext'
import { money } from '../../lib/clientQuotes'
import { addServicePrice, fetchServicePrices, updateServicePrice, type ServicePrice } from '../../lib/clientQuotesApi'

/**
 * THE FIRM'S PRICE LIST (Raptor · Handover 22): what a quote's lines are picked from.
 *
 * FIXED PRICES, BEFORE VAT, AND NONE ARE SHIPPED. The firm sets them here; a price this screen arrived
 * with would be a price somebody quotes a client. A service that is no longer sold is switched off, not
 * deleted -- quotes already written point at it.
 *
 * CHANGING A PRICE CHANGES NOTHING ALREADY QUOTED: a quote's line carries its own price from the day it
 * was written, which is the point of a quote.
 */
const num = (t: string): number => { const v = Number(t.replace(/[\sR,]/g, '')); return t.trim() === '' || !Number.isFinite(v) ? NaN : v }

export function BusinessPrices() {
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

  return (
    <div className="space-y-5">
      <div className="flex items-baseline gap-3 flex-wrap">
        <h1 className="text-xl font-semibold tracking-tight text-slate-800">Price list</h1>
        <span className="text-xs text-slate-400">Fixed prices before VAT, picked from when a client is quoted</span>
      </div>

      {error && <Card className="p-4 text-sm text-negative-700 bg-negative-50 border-negative-100">{error}</Card>}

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
            Add to the list
          </button>
        </div>
      </Card>

      {rows === null ? (
        <div className="flex items-center gap-2 text-slate-400 text-sm py-6"><Loader2 size={16} className="animate-spin" /> Reading the list</div>
      ) : rows.length === 0 ? (
        <Card className="p-6 text-sm text-slate-500 text-center">
          No prices yet. Until there are, each line of a quote is typed by hand.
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
