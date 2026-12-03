/**
 * A QUOTE THAT BECOMES AN INVOICE (Raptor · Handover 22, Stephan, 3 Dec).
 *
 * "a client wants to create a quote and turn the quote into an invoice ... you could just issue an
 * invoice or a quotation for them to accept. If they paid, you turn it into an invoice." Asked what is
 * best, he approved ONE DOCUMENT THAT CHANGES STATUS: quote -> accepted -> invoice -> paid. So there is
 * one row, one set of lines and one page; what it is called at the top depends on how far it has got.
 *
 * THE DATABASE DOES THE ARITHMETIC THAT IS KEPT. save_client_quote totals the lines and applies the
 * firm's VAT rate, and issue_client_invoice raises the charge from those stored figures. `totals` here
 * is the same sum, for the form while somebody is typing -- held to the database's rounding (each line
 * rounded, then the VAT on the sum) by check-client-quotes, because a form that shows R690.00 and an
 * invoice that says R690.01 is a query from a client.
 *
 * NO RUNTIME IMPORT OF THE SUPABASE CLIENT, so a check can import this file as it stands; the calls are
 * in clientQuotesApi.ts.
 */
import type { LetterDocument, TableBlock, TableCell } from './letterDocument.js'
import { facts, formatted, para, referenceLine, title } from './letterFormat.js'

export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'declined' | 'invoiced' | 'cancelled'

/** 'letter_of_demand': each one on a PAID invoice lets one letter of demand go out (claim_demand_letter). */
export type LineKind = 'service' | 'letter_of_demand'

export interface QuoteLine {
  servicePriceId: string | null
  kind?: LineKind
  description: string
  quantity: number
  unitPrice: number
}

export interface ClientQuote {
  id: string
  quoteNumber: string
  status: QuoteStatus
  quotedOn: string
  validUntil: string | null
  notes: string | null
  /** A fraction: 0.15 is fifteen percent. */
  vatRate: number
  subtotal: number
  vat: number
  invoiceNumber: string | null
  invoicedOn: string | null
  cancelledReason: string | null
  /** What has come in on the invoice, through the client's payments to the business account. */
  paid: number
  paidAt: string | null
  lines: QuoteLine[]
}

const cents = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100

export const lineTotal = (l: Pick<QuoteLine, 'quantity' | 'unitPrice'>): number => cents(l.quantity * l.unitPrice)

/** Each line rounded, then VAT on the sum -- save_client_quote's order, so the form and the invoice agree. */
export function totals(lines: Pick<QuoteLine, 'quantity' | 'unitPrice'>[], vatRate: number): { subtotal: number; vat: number; total: number } {
  const subtotal = cents(lines.reduce((t, l) => t + lineTotal(l), 0))
  const vat = cents(subtotal * vatRate)
  return { subtotal, vat, total: cents(subtotal + vat) }
}

/** Why the form cannot be saved yet, in the words save_client_quote would refuse it with. Empty when it can. */
export function lineProblems(lines: QuoteLine[]): string[] {
  const out: string[] = []
  if (lines.length === 0) out.push('A quote needs at least one line.')
  lines.forEach((l, i) => {
    if (!l.description.trim()) out.push(`Line ${i + 1} says nothing. Say what it is for.`)
    if (!(l.quantity > 0)) out.push(`Line ${i + 1} needs a quantity.`)
    if (!Number.isFinite(l.unitPrice) || l.unitPrice < 0) out.push(`Line ${i + 1} needs a price.`)
    if (l.kind === 'letter_of_demand' && l.quantity > 0 && !Number.isInteger(l.quantity)) {
      out.push(`Line ${i + 1} is for letters of demand, so its quantity is a whole number of letters.`)
    }
  })
  if (out.length === 0 && totals(lines, 0).subtotal <= 0) out.push('A quote for nothing is not a quote. Put a price on a line.')
  return out
}

export const isInvoice = (q: Pick<ClientQuote, 'invoiceNumber'>): boolean => !!q.invoiceNumber

/**
 * WHERE IT STANDS, in one word a person would use. An invoice is "Paid", "Part paid" or "Unpaid" off the
 * money that has actually come in -- never off a tick somebody set on the quote.
 */
export function standing(q: Pick<ClientQuote, 'status' | 'invoiceNumber' | 'paid' | 'paidAt' | 'subtotal' | 'vat'>): string {
  if (q.status === 'cancelled') return isInvoice(q) ? 'Invoice cancelled' : 'Cancelled'
  if (isInvoice(q)) {
    if (q.paidAt || q.paid >= cents(q.subtotal + q.vat)) return 'Paid'
    return q.paid > 0 ? 'Part paid' : 'Unpaid'
  }
  return ({ draft: 'Draft', sent: 'Sent', accepted: 'Accepted', declined: 'Declined' } as Record<string, string>)[q.status] ?? q.status
}

/** What may be done next, so the screen offers nothing the database would refuse. */
export function nextSteps(q: Pick<ClientQuote, 'status' | 'invoiceNumber' | 'paid' | 'paidAt'>): {
  edit: boolean; send: boolean; accept: boolean; decline: boolean; reopen: boolean; invoice: boolean; cancelInvoice: boolean
} {
  const inv = isInvoice(q)
  const open = !inv && (q.status === 'draft' || q.status === 'sent' || q.status === 'accepted')
  return {
    edit: open,
    send: !inv && q.status === 'draft',
    accept: !inv && (q.status === 'draft' || q.status === 'sent'),
    decline: open,
    reopen: !inv && (q.status === 'declined' || q.status === 'cancelled'),
    invoice: open,
    cancelInvoice: inv && q.status === 'invoiced' && !q.paidAt && !(q.paid > 0),
  }
}

/* ------------------------------------------------------------------ the page */

export interface QuoteFirm {
  firmName?: string | null
  registrationNumber?: string | null
  vatNumber?: string | null
  email?: string | null
  phone?: string | null
  businessBank?: string | null
  businessBranchCode?: string | null
  businessAccountName?: string | null
  businessAccountNumber?: string | null
}

export interface QuoteClient { name: string; vatNumber?: string | null; registrationNumber?: string | null; address?: string | null }

/** R 1 234.50, with an ordinary space: the PDF's faces have no glyph to spare and this is not an SMS. */
export function money(n: number): string {
  const [whole, dec] = Math.abs(n).toFixed(2).split('.')
  return `${n < 0 ? '-' : ''}R ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}.${dec}`
}

export function longDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  return `${d} ${months[m - 1]} ${y}`
}

const cell = (text: string, over: Partial<TableCell> = {}, bold = false): TableCell =>
  ({ spans: [{ text, ...(bold ? { bold: true } : {}) }], ...over })

/**
 * THE QUOTATION, OR THE TAX INVOICE: the same page in the firm's letter format (letterFormat.ts), with a
 * different title and number once it has been issued. A tax invoice says "Tax Invoice", carries both VAT
 * numbers where they are on record, and shows the VAT apart -- the lines are prices before VAT.
 *
 * THE BUSINESS ACCOUNT, NEVER THE TRUST ACCOUNT: this is the client paying the firm for a service, which
 * is the firm's own money (CLAUDE.md, "three directions of money").
 */
export function quoteDocument(q: ClientQuote, client: QuoteClient, firm: QuoteFirm = {}): LetterDocument {
  const inv = isInvoice(q)
  const number = inv ? q.invoiceNumber! : q.quoteNumber
  const t = { subtotal: q.subtotal, vat: q.vat, total: cents(q.subtotal + q.vat) }
  const pct = `${Math.round(q.vatRate * 10000) / 100}%`

  const lines: TableBlock = {
    kind: 'table', borders: 'rows', headerRow: true, widths: [52, 12, 18, 18],
    rows: [
      [cell('Description', {}, true), cell('Qty', { align: 'right' }, true), cell('Unit price', { align: 'right' }, true), cell('Amount', { align: 'right' }, true)],
      ...q.lines.map((l) => [
        cell(l.description), cell(String(l.quantity), { align: 'right' }),
        cell(money(l.unitPrice), { align: 'right' }), cell(money(lineTotal(l)), { align: 'right' }),
      ]),
    ],
  }
  const sums: TableBlock = {
    kind: 'table', borders: 'none', widths: [64, 18, 18], keepTogether: true,
    rows: [
      [cell(''), cell('Subtotal', { align: 'right' }), cell(money(t.subtotal), { align: 'right' })],
      [cell(''), cell(`VAT at ${pct}`, { align: 'right' }), cell(money(t.vat), { align: 'right' })],
      [cell(''), cell('Total', { align: 'right' }, true), cell(money(t.total), { align: 'right' }, true)],
    ],
  }

  const firmFacts = [
    firm.vatNumber ? { label: 'Our VAT number', value: firm.vatNumber } : null,
    firm.registrationNumber ? { label: 'Our registration number', value: firm.registrationNumber } : null,
    client.vatNumber ? { label: 'Client VAT number', value: client.vatNumber } : null,
    client.registrationNumber ? { label: 'Client registration number', value: client.registrationNumber } : null,
  ].filter((x): x is { label: string; value: string } => !!x)

  const bank = [
    firm.businessAccountName ? { label: 'Account name', value: firm.businessAccountName } : null,
    firm.businessBank ? { label: 'Bank', value: [firm.businessBank, firm.businessBranchCode ? `branch code ${firm.businessBranchCode}` : ''].filter(Boolean).join(', ') } : null,
    firm.businessAccountNumber ? { label: 'Account number', value: firm.businessAccountNumber } : null,
    { label: 'Payment reference', value: number, strong: true },
  ].filter((x): x is { label: string; value: string; strong?: boolean } => !!x)

  const cancelled = q.status === 'cancelled'
  return formatted([
    referenceLine([
      longDate(inv ? q.invoicedOn : q.quotedOn),
      `${inv ? 'Invoice' : 'Quotation'} number: ${number}`,
      inv ? `Quotation: ${q.quoteNumber}` : (q.validUntil ? `Valid until ${longDate(q.validUntil)}` : ''),
    ]),
    para([client.name, client.address ?? ''].filter((x) => x.trim()).join('\n'), { spacing: { after: 4 } }),
    ...title(inv ? 'TAX INVOICE' : 'QUOTATION', cancelled ? `Cancelled${q.cancelledReason ? `: ${q.cancelledReason}` : ''}` : undefined),
    ...(firmFacts.length ? [facts(firmFacts, [42, 58])] : []),
    lines,
    sums,
    ...(q.notes ? [para(q.notes)] : []),
    ...(cancelled ? [] : [
      para([{ text: inv ? 'Payment' : 'To accept', bold: true }]),
      para(inv
        ? 'Please pay the total into our business account and use the invoice number as the payment reference.'
        : 'Reply to this quotation to accept it. We will then issue a tax invoice for the amount above.'),
      ...(inv ? [facts(bank)] : []),
    ]),
    para([{ text: [firm.firmName, firm.phone, firm.email].filter(Boolean).join(' | '), size: 9 }]),
  ], `${number} | Page {{page}}`)
}

export const quoteFileName = (q: Pick<ClientQuote, 'invoiceNumber' | 'quoteNumber'>, clientName: string): string =>
  `${q.invoiceNumber ?? q.quoteNumber} ${clientName.replace(/[^A-Za-z0-9 &-]+/g, ' ').replace(/\s+/g, ' ').trim()}.pdf`

/** A line whose words say it is for letters of demand starts marked as one; the person can untick it. */
export const looksLikeLetters = (description: string): boolean => /letters? of demand/i.test(description)

/* ------------------------------------------------------------------ paid letters, in the builder */

/**
 * MAY THIS LETTER GO OUT WITHOUT A PAID INVOICE? Stephan, 3 Dec: "a letter of demand can only be sent once it's
 * been paid." That is the letter written AS A SERVICE for a client. A letter about an account on the firm's own
 * book is collection work the client pays for in commission, so it is not held back.
 */
export const needsPaidLetter = (s: { accountId: string | null }): boolean => !s.accountId
