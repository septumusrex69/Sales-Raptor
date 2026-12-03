/**
 * A QUOTE BECOMES AN INVOICE, AND AN INVOICE CANNOT BE EDITED (Raptor · Handover 22, Stephan, 3 Dec).
 *
 * "a client wants to create a quote and turn the quote into an invoice ... If they paid, you turn it into
 * an invoice." He approved one document that changes status. What this holds:
 *   1. the form's arithmetic is the database's (each line rounded, then VAT on the sum);
 *   2. the screen offers only what the database allows at each stage, and "Paid" is read off the money;
 *   3. the page is a QUOTATION before issue and a TAX INVOICE after, and asks for the BUSINESS account;
 *   4. in the database every function asks business.view, the tables have no write policy, an issued
 *      invoice refuses an edit, and the invoice is a client charge settled by invoice -- the existing road;
 *   5. a client with no debt collection service is not told its mandate is missing, and still cannot
 *      have debtors loaded.
 * Proved on staging in a rolled-back transaction: QUO-0001 saved, edited, issued as INV-0001 (R600.00 +
 * R90.00), listed by client_owed_items at R690.00, an edit refused, cancelled, and owed nothing after.
 *
 * Run: node --import ./scripts/qa/tsresolve.mjs scripts/qa/check-client-quotes.mjs
 */
import { readFileSync } from 'node:fs'
import {
  totals, lineTotal, lineProblems, standing, nextSteps, quoteDocument, money, quoteFileName, needsPaidLetter,
} from '../../src/lib/clientQuotes.ts'
import { collects, needsMandate, workBlock } from '../../src/lib/mandateRule.ts'

let pass = 0
const failures = []
const check = (name, actual, expected) => {
  const a = JSON.stringify(actual); const b = JSON.stringify(expected)
  if (a === b) { pass += 1; return }
  failures.push(`${name}\n    expected ${b}\n    got      ${a}`)
}
const ok = (name, actual) => check(name, actual, true)
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')
const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '').replace(/^\s*\/\/.*$/gm, '')

/* ---------------- 1. the arithmetic ---------------- */
check('a line is quantity times price, to the cent', lineTotal({ quantity: 3, unitPrice: 33.335 }), 100.01)
check('VAT is on the SUM of the rounded lines, not line by line',
  totals([{ quantity: 1, unitPrice: 0.05 }, { quantity: 1, unitPrice: 0.05 }, { quantity: 1, unitPrice: 0.05 }], 0.15),
  { subtotal: 0.15, vat: 0.02, total: 0.17 })
check('the firm’s own example adds up', totals([{ quantity: 1, unitPrice: 500 }, { quantity: 2, unitPrice: 50 }], 0.15),
  { subtotal: 600, vat: 90, total: 690 })
check('no VAT rate is no VAT', totals([{ quantity: 1, unitPrice: 100 }], 0).vat, 0)
check('money is written with a plain space', money(12345.5), 'R 12 345.50')

const line = (over = {}) => ({ servicePriceId: null, description: 'Letter of demand', quantity: 1, unitPrice: 500, ...over })
check('a good line has nothing against it', lineProblems([line()]), [])
ok('no lines is refused', lineProblems([]).length > 0)
ok('a line with no words is refused', /says nothing/.test(lineProblems([line({ description: '  ' })])[0] ?? ''))
ok('a line with no quantity is refused', /quantity/.test(lineProblems([line({ quantity: 0 })])[0] ?? ''))
ok('a line with no price is refused', /price/.test(lineProblems([line({ unitPrice: NaN })])[0] ?? ''))
ok('a quote for nothing is refused', /for nothing/.test(lineProblems([line({ unitPrice: 0 })])[0] ?? ''))

/* ---------------- 2. where it stands, and what may be done ---------------- */
const quote = (over = {}) => ({
  id: 'q', quoteNumber: 'QUO-0007', status: 'draft', quotedOn: '2026-12-03', validUntil: null, notes: null,
  vatRate: 0.15, subtotal: 600, vat: 90, invoiceNumber: null, invoicedOn: null, cancelledReason: null,
  paid: 0, paidAt: null, lines: [line(), line({ description: 'Trace', quantity: 2, unitPrice: 50 })], ...over,
})
const invoice = (over = {}) => quote({ status: 'invoiced', invoiceNumber: 'INV-0003', invoicedOn: '2026-12-04', ...over })

check('a draft is a draft', standing(quote()), 'Draft')
check('an invoice with nothing in is unpaid', standing(invoice()), 'Unpaid')
check('...with some in, part paid', standing(invoice({ paid: 100 })), 'Part paid')
check('...with all of it in, paid', standing(invoice({ paid: 690 })), 'Paid')
check('...and paid where the charge says so', standing(invoice({ paidAt: '2026-12-05T10:00:00Z' })), 'Paid')
check('a cancelled invoice says it was an invoice', standing(invoice({ status: 'cancelled' })), 'Invoice cancelled')

check('a draft can be edited, sent, accepted, declined or invoiced', nextSteps(quote()),
  { edit: true, send: true, accept: true, decline: true, reopen: false, invoice: true, cancelInvoice: false })
check('AN INVOICE CANNOT BE EDITED, only cancelled', nextSteps(invoice()),
  { edit: false, send: false, accept: false, decline: false, reopen: false, invoice: false, cancelInvoice: true })
check('...and not cancelled once money has come in', nextSteps(invoice({ paid: 50 })).cancelInvoice, false)
check('a declined quote can only be reopened', nextSteps(quote({ status: 'declined' })),
  { edit: false, send: false, accept: false, decline: false, reopen: true, invoice: false, cancelInvoice: false })

/* ---------------- 3. the page ---------------- */
const firm = {
  firmName: 'Bredell Ferreira', vatNumber: '4000000000', businessBank: 'Test Bank', businessBranchCode: '123456',
  businessAccountName: 'BF Business', businessAccountNumber: '1111111111',
}
const textOf = (doc) => JSON.stringify(doc.blocks)
const asQuote = textOf(quoteDocument(quote(), { name: 'Lord Farquad Test' }, firm))
const asInvoice = textOf(quoteDocument(invoice(), { name: 'Lord Farquad Test', vatNumber: '4999999999' }, firm))
ok('before issue it is a QUOTATION', /"QUOTATION"/.test(asQuote) && !/TAX INVOICE/.test(asQuote))
ok('...quoting its own number', /Quotation number: QUO-0007/.test(asQuote))
ok('...and asks for no payment yet', !/1111111111/.test(asQuote))
ok('after issue it is a TAX INVOICE', /"TAX INVOICE"/.test(asInvoice))
ok('...numbered as the invoice, naming the quote it came from', /Invoice number: INV-0003/.test(asInvoice) && /Quotation: QUO-0007/.test(asInvoice))
ok('...with both VAT numbers', /4000000000/.test(asInvoice) && /4999999999/.test(asInvoice))
ok('...the VAT shown apart', /VAT at 15%/.test(asInvoice) && /R 90\.00/.test(asInvoice) && /R 690\.00/.test(asInvoice))
ok('...paid into the BUSINESS account, by invoice number', /BF Business/.test(asInvoice) && /1111111111/.test(asInvoice) && /business account/.test(asInvoice))
const libSrc = strip(read('src/lib/clientQuotes.ts'))
ok('...and the trust account is not offered to this page at all', !/trust/i.test(libSrc))
ok('a cancelled invoice asks for nothing', !/1111111111/.test(textOf(quoteDocument(invoice({ status: 'cancelled', cancelledReason: 'Raised twice' }), { name: 'X' }, firm))))
check('the file is named by its number', quoteFileName(invoice(), 'Smit & Seun (Pty) Ltd'), 'INV-0003 Smit & Seun Pty Ltd.pdf')
check('the foot of every page carries the number', quoteDocument(invoice(), { name: 'X' }, firm).runningFoot, 'INV-0003 | Page {{page}}')

/* ---------------- 4. the database ---------------- */
const schema = read('supabase/schema.sql')
/* THE LAST DEFINITION IS THE LIVE ONE (CLAUDE.md): read from the last `create or replace function public.<name>(`. */
const fn = (name) => {
  const at = schema.lastIndexOf(`create or replace function public.${name}(`)
  if (at < 0) return ''
  const end = schema.indexOf('end $$;', at)
  const sqlEnd = schema.indexOf('\n$$;', at)
  const stop = [end, sqlEnd].filter((x) => x > 0).sort((a, b) => a - b)[0] ?? schema.length
  return strip(schema.slice(at, stop))
}
/* WHO MAY QUOTE (Stephan: "Client liaison can make quotes, sales can make quotes, administrators can make quotes"):
   quotes.raise for the quote and the invoice; cancelling an invoice stays with business.view. */
for (const name of ['save_client_quote', 'set_client_quote_status', 'issue_client_invoice', 'client_quotes_list']) {
  const body = fn(name)
  ok(`${name} is there`, body.length > 0)
  ok(`...and answers nobody without quotes.raise`, /has_capability\('quotes\.raise'\)/.test(body) && !/business\.view/.test(body))
}
ok('cancelling an invoice still takes business.view', /has_capability\('business\.view'\)/.test(fn('cancel_client_invoice')))
const roles = fn('role_capabilities')
for (const role of ['Administrator', 'Sales Manager', 'Sales Representative', 'Liaison Manager', 'Liaison']) {
  ok(`${role} may quote`, new RegExp("when '" + role + "' then array\\[[^\\]]*'quotes\\.raise'").test(roles))
}
for (const role of ['Call Centre Manager', 'Pre-legal Team Leader', 'Pre-legal Agent', 'Read Only']) {
  ok(`${role} may not`, !new RegExp("when '" + role + "' then array\\[[^\\]]*'quotes\\.raise'").test(roles))
}
ok('an issued invoice refuses an edit', /if v_q\.invoice_number is not null then\s*raise exception '% has been invoiced as %\. An invoice is not edited/.test(fn('save_client_quote')))
ok('a quote is not invoiced twice', /already been invoiced/.test(fn('issue_client_invoice')))
ok('the invoice is a client charge the client pays by invoice',
  /insert into public\.client_charges[\s\S]{0,260}'service'[\s\S]{0,120}'invoice', v_number/.test(fn('issue_client_invoice')))
ok('...numbered from the invoice series', /next_document_number\('INV'\)/.test(fn('issue_client_invoice')))
ok('a paid invoice is not cancelled', /paid_at is not null[\s\S]{0,120}client_charge_paid\(v_q\.charge_id\) > 0[\s\S]{0,200}not a cancellation/.test(fn('cancel_client_invoice')))
ok('a number is taken under a row lock, so none is skipped or used twice',
  /update public\.document_numbers set last_number = last_number \+ 1[\s\S]{0,80}returning last_number/.test(fn('next_document_number')))
const tail = strip(schema.slice(schema.lastIndexOf('create table if not exists public.service_prices')))
ok('the quote tables have NO write policy', !/create policy [a-z_]+ on public\.(client_quotes|client_quote_lines|document_numbers) for (insert|update|delete|all)/.test(tail))
ok('...and can be read only with business.view',
  /create policy client_quotes_select on public\.client_quotes for select[\s\S]{0,80}business\.view/.test(tail)
  && /create policy client_quote_lines_select on public\.client_quote_lines for select[\s\S]{0,80}business\.view/.test(tail))
ok('nobody but the functions may take a number', /revoke all on function public\.next_document_number\(text\) from public, anon, authenticated/.test(tail))
ok('no price is seeded: the firm sets its own', !/insert into public\.service_prices/.test(tail))

/* ---------------- numbering: the firm's own series, continued ---------------- */
const nextNo = fn('next_document_number')
ok('a number is the series prefix and the number padded to its digits', /return v_prefix \|\| lpad\(v_n::text, greatest\(v_width, length\(v_n::text\)\), '0'\)/.test(nextNo))
const setSeries = fn('set_document_series')
ok('the series is set only with business.view', /has_capability\('business\.view'\)/.test(setSeries))
ok('...and never back over a number already issued', /p_next <= v_row\.last_number[\s\S]{0,120}already been issued/.test(setSeries))
ok('...nor onto one that exists', /already been used/.test(setSeries))

/* ---------------- a letter of demand goes out once it is paid ---------------- */
const paid = fn('demand_letters_paid')
ok('paid letters are letters-of-demand lines on invoices PAID IN FULL and not cancelled',
  /l\.kind = 'letter_of_demand'/.test(paid) && /c\.cancelled_at is null and c\.paid_at is not null/.test(paid))
const claim = fn('claim_demand_letter')
ok('a letter is refused with none left', /coalesce\(v_left, 0\) <= 0 then\s*raise exception/.test(claim))
ok('...the same letter claimed again takes none', /select id into v_id from public\.demand_letter_claims[\s\S]{0,200}if v_id is not null then return v_id/.test(claim))
ok('...and claims queue on the client, so two at once cannot both take the last one', /from public\.companies where id = p_company for update/.test(claim))
ok('a letters line must be a whole number of letters', /letter_of_demand' and v_qty <> trunc\(v_qty\)/.test(fn('save_client_quote')))
ok('Clear staging empties the quotes with the charges they point at',
  /execute replace\(v_def, 'public\.client_charges, ',\s*'public\.client_quote_lines, public\.client_quotes, public\.client_charges, '\)/.test(tail)
  && /public\.client_quote_lines, public\.client_quotes, public\.client_charges, /.test(read('supabase/current/functions/clear_staging.sql')))

/* ---------------- and the screen goes through them ---------------- */
const api = strip(read('src/lib/clientQuotesApi.ts'))
ok('the screen writes quotes only through the functions', !/from\('client_quotes'\)|from\('client_quote_lines'\)|from\('client_charges'\)/.test(api))
const panel = strip(read('src/components/companies/ClientQuotesPanel.tsx'))
ok('the panel is drawn only for whoever may quote', /const may = canRaiseQuotes\(currentUser\)/.test(panel) && /if \(!may\) return null/.test(panel))
ok('...and offers Cancel invoice only with business.view', /const mayCancel = canViewBusiness\(currentUser\)/.test(panel) && /can\.cancelInvoice && mayCancel &&/.test(panel))
ok('whoever may quote without a money tick gets a Quotes tab, not the Account tab',
  /canRaiseQuotes\(currentUser\) && !canViewTrust\(currentUser\) && !canViewBusiness\(currentUser\) \? \[\{ id: 'Quotes'/.test(strip(read('src/pages/companies/CompanyDetail.tsx')))
  && /canViewTrust\(currentUser\) \|\| canViewBusiness\(currentUser\) \? \[\{ id: 'Account'/.test(strip(read('src/pages/companies/CompanyDetail.tsx'))))
ok('turning a quote into an invoice is confirmed first', /window\.confirm\([\s\S]{0,260}issueInvoice\(q\.id\)/.test(panel))
ok('the panel has no second way to be paid', !/mark_client_charge_paid|recordClientPayment|Mark paid/i.test(panel))
const detail = strip(read('src/pages/companies/CompanyDetail.tsx'))
ok('it is on the client page', /<ClientQuotesPanel company=\{company\}/.test(detail))
ok('...and what the client owes is re-read when an invoice is issued', /onChanged=\{\(\) => setAccountVersion/.test(detail) && /<ClientAccountPanel key=\{accountVersion\}/.test(detail))
ok('Invoicing has a route and a rail item',
  /path="invoicing" element=\{<BusinessInvoicing \/>\}/.test(read('src/App.tsx')) && /to: '\/business\/invoicing'/.test(read('src/pages/business/BusinessLayout.tsx')))

/* ---------------- 5. services and the mandate ---------------- */
check('a debt collection client collects', collects({ services: ['Debt Collection', 'Tracing'] }), true)
check('a letter-of-demand-only client does not', collects({ services: ['Other'] }), false)
check('nobody having said is treated as collecting', [collects({}), collects({ services: [] }), collects(null)], [true, true, true])
const lod = { name: 'Aapcom', services: ['Tracing'], commissionRate: 0.3 }
check('DEBTORS STILL NEED THE MANDATE whatever the services say', needsMandate(lod), true)
ok('...and the refusal says they are not signed for debt collection', /^Aapcom is not signed for debt collection/.test(workBlock(lod) ?? ''))
ok('a debt collection client is still told the mandate is missing',
  /has no signed mandate on record/.test(workBlock({ ...lod, services: ['Debt Collection'] }) ?? ''))
const attention = strip(read('src/components/companies/ClientAttentionCard.tsx'))
ok('attention required leaves a non-collection client alone', /!signed && !fromSwordfish\(company\) && collects\(company\)/.test(attention))
const card = strip(read('src/components/companies/MandateCard.tsx'))
ok('the mandate card offers to add debt collection', /!collects\(company\) \?[\s\S]{0,900}onSave\(\{ services: \[\.\.\.\(company\.services \?\? \[\]\), 'Debt Collection'\] \}\)/.test(card))

const builder = strip(read('src/pages/letters/LetterOfDemandPage.tsx'))
ok('the builder claims a paid letter before it sends', /try \{ await claim\(\) \} catch[\s\S]{0,160}return \}[\s\S]{0,80}const letterPdf = await makePdf\(\)/.test(builder))
ok('...and before a complete letter downloads', /if \(missingFor\(s\)\.length === 0\) \{\s*try \{ await claimLetter\(\) \}/.test(builder))
check('only a letter not about an account on the book is held back', [needsPaidLetter({ accountId: null }), needsPaidLetter({ accountId: 'a' })], [true, false])

console.log(`\ncheck-client-quotes: ${pass} passed, ${failures.length} failed`)
for (const f of failures) console.log(`  ✗ ${f}`)
process.exit(failures.length ? 1 : 0)

