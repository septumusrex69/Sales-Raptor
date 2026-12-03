import { supabase } from './supabase'
import { clockNow } from './clock'
import type { ClientQuote, QuoteLine, QuoteStatus } from './clientQuotes'

/**
 * QUOTES AND INVOICES, READ AND WRITTEN (Raptor · Handover 22). Every write is a database function: the
 * tables have no write policy, which is what makes an issued invoice's lines unchangeable rather than
 * merely not offered for editing. clientQuotes.ts carries the reasoning and the arithmetic.
 */
const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v))
const s = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))

function toQuote(r: Record<string, unknown>): ClientQuote {
  const lines = Array.isArray(r.lines) ? (r.lines as Record<string, unknown>[]) : []
  return {
    id: String(r.id), quoteNumber: String(r.quote_number), status: r.status as QuoteStatus,
    quotedOn: String(r.quoted_on), validUntil: s(r.valid_until), notes: s(r.notes),
    vatRate: n(r.vat_rate), subtotal: n(r.subtotal), vat: n(r.vat),
    invoiceNumber: s(r.invoice_number), invoicedOn: s(r.invoiced_on), cancelledReason: s(r.cancelled_reason),
    paid: n(r.paid), paidAt: s(r.paid_at),
    lines: lines.map((l) => ({
      servicePriceId: s(l.service_price_id), kind: l.kind === 'letter_of_demand' ? 'letter_of_demand' as const : 'service' as const,
      description: String(l.description ?? ''),
      quantity: n(l.quantity), unitPrice: n(l.unit_price),
    })),
  }
}

export async function fetchClientQuotes(companyId: string): Promise<ClientQuote[]> {
  const { data, error } = await supabase.rpc('client_quotes_list', { p_company: companyId })
  if (error) throw new Error(error.message)
  return ((data ?? []) as Record<string, unknown>[]).map(toQuote)
}

export async function saveClientQuote(input: {
  id: string | null; companyId: string; validUntil: string | null; notes: string; lines: QuoteLine[]
}): Promise<string> {
  const { data, error } = await supabase.rpc('save_client_quote', {
    p_quote: input.id, p_company: input.companyId, p_valid_until: input.validUntil || null, p_notes: input.notes,
    p_lines: input.lines.map((l) => ({
      service_price_id: l.servicePriceId ?? '', description: l.description, quantity: l.quantity, unit_price: l.unitPrice,
      kind: l.kind ?? 'service',
    })),
  })
  if (error) throw new Error(error.message)
  return String(data)
}

export async function setQuoteStatus(id: string, status: Exclude<QuoteStatus, 'invoiced'>): Promise<void> {
  const { error } = await supabase.rpc('set_client_quote_status', { p_quote: id, p_status: status })
  if (error) throw new Error(error.message)
}

/** Returns the invoice number it was given. */
export async function issueInvoice(id: string): Promise<string> {
  const { data, error } = await supabase.rpc('issue_client_invoice', { p_quote: id })
  if (error) throw new Error(error.message)
  return String(data)
}

export async function cancelInvoice(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_client_invoice', { p_quote: id, p_reason: reason })
  if (error) throw new Error(error.message)
}

/* ------------------------------------------------------------------ the price list */

export interface ServicePrice { id: string; name: string; unitPrice: number; active: boolean }

export async function fetchServicePrices(): Promise<ServicePrice[]> {
  const { data, error } = await supabase.from('service_prices').select('id, name, unit_price, active').order('name')
  if (error) throw new Error(error.message)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id), name: String(r.name), unitPrice: n(r.unit_price), active: r.active !== false,
  }))
}

export async function addServicePrice(name: string, unitPrice: number, userId: string | null): Promise<void> {
  const { error } = await supabase.from('service_prices').insert({ name: name.trim(), unit_price: unitPrice, updated_by: userId })
  if (error) throw new Error(/service_prices_name_unique/.test(error.message) ? 'That service is already on the price list.' : error.message)
}

export async function updateServicePrice(id: string, patch: { name?: string; unitPrice?: number; active?: boolean }, userId: string | null): Promise<void> {
  const { error } = await supabase.from('service_prices').update({
    ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
    ...(patch.unitPrice !== undefined ? { unit_price: patch.unitPrice } : {}),
    ...(patch.active !== undefined ? { active: patch.active } : {}),
    updated_at: clockNow().toISOString(), updated_by: userId,
  }).eq('id', id)
  if (error) throw new Error(/service_prices_name_unique/.test(error.message) ? 'That service is already on the price list.' : error.message)
}

/* ------------------------------------------------------------------ numbering */

export interface DocumentSeries { series: 'QUO' | 'INV'; prefix: string; next: number; width: number }

export async function fetchDocumentSeries(): Promise<DocumentSeries[]> {
  const { data, error } = await supabase.from('document_numbers').select('series, prefix, last_number, width').order('series')
  if (error) throw new Error(error.message)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    series: r.series as DocumentSeries['series'], prefix: String(r.prefix ?? ''), next: n(r.last_number) + 1, width: n(r.width),
  }))
}

export async function setDocumentSeries(x: DocumentSeries): Promise<void> {
  const { error } = await supabase.rpc('set_document_series', { p_series: x.series, p_prefix: x.prefix, p_next: x.next, p_width: x.width })
  if (error) throw new Error(error.message)
}

/** What the next number will look like: the database's own padding (next_document_number). */
export const previewNumber = (x: Pick<DocumentSeries, 'prefix' | 'next' | 'width'>): string =>
  `${x.prefix}${String(x.next).padStart(x.width, '0')}`

/* ------------------------------------------------------------------ paid letters of demand */

export interface PaidLetters { paid: number; used: number; available: number }

export async function fetchPaidLetters(companyId: string): Promise<PaidLetters> {
  const { data, error } = await supabase.rpc('demand_letters_paid', { p_company: companyId })
  if (error) throw new Error(error.message)
  const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined
  return { paid: n(r?.paid), used: n(r?.used), available: n(r?.available) }
}

/** Uses one paid letter -- or none, where this same letter (client, debtor, reference) was claimed before. */
export async function claimDemandLetter(companyId: string, debtor: string, reference: string): Promise<void> {
  const { error } = await supabase.rpc('claim_demand_letter', { p_company: companyId, p_debtor: debtor, p_reference: reference })
  if (error) throw new Error(error.message)
}
