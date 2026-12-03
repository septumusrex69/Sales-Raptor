/**
 * A QUOTE IS RAISED ON THE CLIENT AND TURNED INTO AN INVOICE, IN A REAL BROWSER (Raptor · Handover 22).
 *
 * Stephan, 3 Dec: "This can happen in the client section ... you could just issue an invoice or a
 * quotation for them to accept." check-client-quotes holds the rules; what only a browser can show is
 * that the panel DRAWS on the client's Account tab (the shape of bug this folder exists for), that the
 * form sends the database the lines as typed, and that an invoice offers no Edit.
 *
 * And the services half: a client with no debt collection service is not told a mandate is missing.
 *
 * Run: node scripts/qa/e2e/client-quotes.mjs
 */
import { PORT, chromium, makeRunner, signedInPage, startServer, stopServer } from './harness.mjs'
import { PROFILE, COMPANY_ID } from './fixtures.mjs'

const t = makeRunner('client-quotes')
const ADMIN = { ...PROFILE, role: 'Administrator', name: 'Stephan' }
const COMPANY = {
  id: COMPANY_ID, name: 'Rinda Roo Company', account_owner_id: ADMIN.id,
  created_at: '2026-10-01T07:27:05Z', industry: 'Kangaroo', services: ['Other'],
}
const row = (over = {}) => ({
  id: 'q1', quote_number: 'QUO-0001', status: 'draft', quoted_on: '2026-12-03', valid_until: null, notes: null,
  vat_rate: 0.15, subtotal: 600, vat: 90, invoice_number: null, invoiced_on: null, cancelled_reason: null,
  paid: 0, paid_at: null,
  lines: [{ service_price_id: null, description: 'Letter of demand', quantity: 1, unit_price: 600, line_total: 600 }],
  ...over,
})

async function open(browser, { quotes, calls = [], tab = 'Account' }) {
  const { context, page } = await signedInPage(browser, ADMIN, [
    [(u) => /\/rest\/v1\/profiles/.test(u), () => ({ body: [ADMIN] })],
    [(u) => /\/rpc\/client_quotes_list/.test(u), () => ({ body: quotes })],
    [(u) => /\/rpc\/(save_client_quote|issue_client_invoice|set_client_quote_status)/.test(u), (u, req) => {
      calls.push({ fn: u.match(/rpc\/([a-z_]+)/)[1], body: JSON.parse(req.postData() ?? '{}') })
      return { body: /issue/.test(u) ? 'INV-0001' : 'q1' }
    }],
    [(u) => /\/rest\/v1\/firm_settings/.test(u), () => ({ body: { firm_name: 'Bredell Ferreira', vat_rate: 0.15 } })],
    [(u) => /\/rest\/v1\/service_prices/.test(u), () => ({ body: [{ id: 'p1', name: 'Letter of demand', unit_price: 600, active: true }] })],
    [(u) => /\/rpc\//.test(u), () => ({ body: [] })],
    [(u) => /\/rest\/v1\/companies/.test(u), () => ({ body: [COMPANY] })],
  ], [])
  page.on('dialog', (d) => { calls.push({ dialog: d.message() }); void d.accept() })
  await page.setViewportSize({ width: 1280, height: 1200 })
  for (let i = 0; i < 60; i += 1) {
    try { await page.goto(`http://localhost:${PORT}/companies/${COMPANY_ID}${tab === 'Account' ? '?tab=Account' : ''}`, { timeout: 2000 }); break }
    catch { await new Promise((r) => setTimeout(r, 500)) }
  }
  await page.waitForTimeout(2500)
  return { context, page }
}
const text = (page, id) => page.getByTestId(id).innerText({ timeout: 15000 }).catch(() => '(not drawn)')

const server = await startServer()
const browser = await chromium.launch()
try {
  /* ---------- a new quote, from the price list ---------- */
  {
    const calls = []
    const { context, page } = await open(browser, { quotes: [], calls })
    const panel = await text(page, 'client-quotes')
    t.ok('the quotes panel is on the client’s Account tab', /Quotes and invoices/.test(panel))
    t.ok('...and says nothing has been quoted yet', /Nothing quoted or invoiced for Rinda Roo Company/.test(panel))

    await page.getByTestId('quote-new').click()
    await page.getByLabel('Line 1 from the price list').selectOption('p1')
    await page.getByLabel('Line 1 quantity').fill('2')
    const total = await text(page, 'quote-total')
    t.ok('the form totals with VAT as it is typed: 2 x R600 + 15%', /R 1 380\.00/.test(total))
    t.check('a line picked as a letter of demand is marked as letters', await page.getByTestId('quote-line-1-letters').isChecked(), true)
    await page.getByTestId('quote-save').click()
    await page.waitForTimeout(800)
    const save = calls.find((c) => c.fn === 'save_client_quote')
    t.ok('saving goes to save_client_quote', !!save)
    t.check('...for this client, as a new quote', JSON.stringify([save?.body?.p_company, save?.body?.p_quote]), JSON.stringify([COMPANY_ID, null]))
    /* The runner compares with Object.is, so objects are compared as text. */
    t.check('...with the line as picked and typed', JSON.stringify(save?.body?.p_lines),
      JSON.stringify([{ service_price_id: 'p1', description: 'Letter of demand', quantity: 2, unit_price: 600, kind: 'letter_of_demand' }]))
    await context.close()
  }
  /* ---------- a quote on file is turned into an invoice ---------- */
  {
    const calls = []
    const { context, page } = await open(browser, { quotes: [row()], calls })
    const r = await text(page, 'quote-row-QUO-0001')
    t.ok('a draft quote is listed with its total', /QUO-0001/.test(r) && /R 690\.00/.test(r) && /Draft/.test(r))
    t.ok('...and can be edited', /Edit/.test(r))
    await page.getByTestId('quote-invoice-QUO-0001').click()
    await page.waitForTimeout(800)
    t.ok('turning it into an invoice asks first, naming the amount', calls.some((c) => /Turn QUO-0001 into a tax invoice for R 690\.00/.test(c.dialog ?? '')))
    t.check('...then issues it', calls.find((c) => c.fn === 'issue_client_invoice')?.body?.p_quote, 'q1')
    await context.close()
  }
  /* ---------- an invoice: no Edit, and its standing off the money ---------- */
  {
    const { context, page } = await open(browser, { quotes: [row({ status: 'invoiced', invoice_number: 'INV-0001', invoiced_on: '2026-12-03', paid: 100 })] })
    const r = await text(page, 'quote-row-QUO-0001')
    t.ok('an invoice is listed by its invoice number', /INV-0001/.test(r) && /from QUO-0001/.test(r))
    t.ok('...as part paid, with what has come in', /Part paid/.test(r) && /R 100\.00 in/.test(r))
    t.ok('...with NO Edit and no Turn into invoice', !/Edit/.test(r) && !/Turn into invoice/.test(r))
    t.ok('...and not cancellable once money is in', !/Cancel invoice/.test(r))
    await context.close()
  }
  /* ---------- no debt collection, no mandate warning ---------- */
  {
    const { context, page } = await open(browser, { quotes: [], tab: 'Overview' })
    const card = await text(page, 'mandate-not-collecting')
    t.ok('a client with no debt collection service is told no mandate is needed', /Not signed for debt collection, so no mandate is needed/.test(card))
    t.ok('...and is offered debt collection', /Add debt collection/.test(card))
    const body = await page.locator('body').innerText()
    t.ok('...with no "No mandate on record" anywhere on the page', !/No mandate on record/.test(body))
    await context.close()
  }
} finally {
  await browser.close()
  await stopServer(server)
}

const good = t.finish('A quote is raised on the client from the price list, turned into a tax invoice after a\n'
  + 'confirmation, and an invoice cannot be edited. A client with no debt collection service is\n'
  + 'not told a mandate is missing.')
process.exit(good ? 0 : 1)
