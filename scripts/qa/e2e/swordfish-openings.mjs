/**
 * Opening positions from Swordfish: the screen that reads the Payover Details Report (Raptor H22, 3 Dec).
 *
 * A made-up report, read by the real xlsx.ts reader in a real browser: three accounts that reconcile, one where
 * Raptor holds a payment the report does not, one with a row that does not add up, one Raptor does not have, and a
 * row with no account on it. What is asked of the page:
 *
 *   1. Trust settings offers it, and it opens its own page;
 *   2. it says what it read, and that the report stays in the browser;
 *   3. the tiles count what will be opened and what is held back, with the money of the ones that will be opened;
 *   4. the table shows what is held back, each with its reason, and not the ones that reconcile until asked;
 *   5. Open sends only the accounts that reconcile, only their sums, and no debtor's name;
 *   6. an account the DATABASE refuses comes back with its reason, on the page.
 *
 * Invented rows only. The real report is client data and this repository is public.
 */
import { OUT, PORT, chromium, makeRunner, signedInPage, startServer, stopServer } from './harness.mjs'
import { PROFILE } from './fixtures.mjs'
import { buildXlsx } from '../../../src/lib/xlsxWrite.ts'

const t = makeRunner('swordfish-openings')
const ADMIN = { ...PROFILE, name: 'Stephan', role: 'Administrator' }
const NBSP = String.fromCharCode(0xa0)
const flat = (s) => s.split(NBSP).join(' ')

const HEAD = ['Payover Payment ID', 'Swordfish Reference', 'Payment Type', 'Payment Amount', 'Legal Fee Retained', 'Interest Retained',
  'Cost Retained', 'Payment To Client After Cost Retained', 'Payment To Client (Trust Direct)', 'Payment To Client (Client Direct)',
  'Refund To Debtor', 'Debtor Name']
const n = (v) => ({ n: v })
let id = 100
const pay = (ref, amount, legal, interest, client, o = {}) => [String(id += 1), ref, 'Direct', n(amount), n(legal), n(interest),
  n(o.cost ?? legal + interest), n(client + (o.refund ?? 0)), n(client), '', n(o.refund ?? 0), o.name ?? 'Thandeka Secret']
const SHEET = buildXlsx('Payover Details Report', [
  HEAD,
  pay('AAA0001', 1000, 0, 500, 500), pay('AAA0001', 1000, 0, 500, 500),           // reconciles: 2 000
  pay('AAA0002', 400, 194.99, 0, 194.99, { refund: 10.02 }),                      // reconciles, with a refund to the debtor
  pay('AAA0003', 1000, 115, 385, 500),                                            // reconciles here; the database refuses it
  pay('BBB0001', 1000, 0, 500, 500),                                              // Raptor holds two payments, the report one
  pay('CCC0001', 554, 161.35, 0.18, 260.13, { cost: 293.87 }),                    // a row that does not add up
  pay('DDD0001', 300, 0, 150, 150),                                               // not in Raptor
  pay('', 200, 0, 100, 100),                                                      // no account on it
])

const CANDIDATES = [
  { reference: 'AAA0001', account_id: 'a1', matches: 1, swordfish_payments: 2, swordfish_paid: 2000, has_split: false, opening_on: null, capital_handed_over: 5000 },
  { reference: 'AAA0002', account_id: 'a2', matches: 1, swordfish_payments: 1, swordfish_paid: 400, has_split: false, opening_on: null, capital_handed_over: 5000 },
  { reference: 'AAA0003', account_id: 'a3', matches: 1, swordfish_payments: 1, swordfish_paid: 1000, has_split: false, opening_on: null, capital_handed_over: 5000 },
  { reference: 'BBB0001', account_id: 'b1', matches: 1, swordfish_payments: 2, swordfish_paid: 2000, has_split: false, opening_on: null, capital_handed_over: 5000 },
  { reference: 'CCC0001', account_id: 'c1', matches: 1, swordfish_payments: 1, swordfish_paid: 554, has_split: false, opening_on: null, capital_handed_over: 5000 },
]

let asked = null
let sent = null
const handlers = [
  [(u) => /\/rest\/v1\/profiles/.test(u), () => ({ body: [ADMIN] })],
  [(u) => /\/rpc\/swordfish_opening_candidates/.test(u), (_u, req) => { asked = JSON.parse(req.postData() ?? '{}'); return { body: CANDIDATES } }],
  [(u) => /\/rpc\/set_swordfish_openings/.test(u), (_u, req) => {
    sent = JSON.parse(req.postData() ?? '{}')
    return { body: (sent.p_rows ?? []).map((r) => (r.reference === 'AAA0003'
      ? { reference: r.reference, outcome: 'held', detail: 'Swordfish took R 385.00 in interest and Raptor has R 120.00 of interest on this account up to 03 Dec 2026. Look at the interest before it is opened.' }
      : { reference: r.reference, outcome: 'opened', detail: null })) }
  }],
  [(u) => /\/rest\/v1\//.test(u), () => ({ body: [] })],
  [(u) => /\/rpc\//.test(u), () => ({ body: [] })],
]

const server = await startServer()
const browser = await chromium.launch()
try {
  const { context, page } = await signedInPage(browser, ADMIN, handlers, [])
  await page.goto(`http://127.0.0.1:${PORT}/trust/settings`, { waitUntil: 'domcontentloaded' })
  const open = page.getByTestId('swordfish-openings-open')
  await open.waitFor({ timeout: 20000 })
  t.ok('Trust settings offers it', await open.isVisible())
  await open.click()
  await page.waitForURL(/\/trust\/swordfish-openings$/, { timeout: 10000 })
  t.ok('it opens its own page in the trust workspace', /\/trust\/swordfish-openings$/.test(page.url()))

  await page.getByTestId('so-file').setInputFiles({
    name: 'Payover Details Report Test.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(SHEET),
  })
  const read = page.getByTestId('so-read')
  await read.waitFor({ timeout: 15000 })
  const said = flat(await read.innerText())
  t.ok('it says what it read: the payments, the accounts, and the row with no account', /8 payments on 6 accounts, and 1 with no account on them/.test(said))
  t.ok('...and that the report stays in the browser', /stays in this browser/.test(said))
  t.check('Raptor is asked about every account on the report', JSON.stringify([...(asked?.p_refs ?? [])].sort()),
    JSON.stringify(['AAA0001', 'AAA0002', 'AAA0003', 'BBB0001', 'CCC0001', 'DDD0001']))

  await page.getByTestId('so-summary').waitFor({ timeout: 10000 })
  const tile = async (id) => flat(await page.getByTestId(id).innerText())
  t.check('three accounts will be opened', await tile('so-open'), '3')
  t.check('three are held back', await tile('so-held'), '3')
  t.check('the money is that of the three that will be opened', await tile('so-received'), 'R 3 400.00')
  t.check('...their interest', await tile('so-interest'), 'R 1 385.00')
  t.check('...their fees', await tile('so-fees'), 'R 309.99')
  t.check('...and what went to the client, the refund to the debtor left out of it', await tile('so-capital'), 'R 1 694.99')

  const rows = page.getByTestId('so-row')
  t.check('the table shows the three held back, and not the ones that reconcile', await rows.count(), 3)
  const table = flat(await page.getByTestId('so-table').innerText())
  t.ok('the one a payment behind says what each side holds',
    /BBB0001[\s\S]*Report and Raptor differ[\s\S]*1 payment \(R1000\.00\) and Raptor holds 2 from Swordfish \(R2000\.00\)/.test(table))
  t.ok('the one that does not add up says so', /CCC0001[\s\S]*A row does not add up/.test(table))
  t.ok('the one Raptor does not have says so', /DDD0001[\s\S]*Not in Raptor/.test(table))
  await page.getByTestId('so-show-all').check()
  t.check('asked, it shows the ones that reconcile too', await rows.count(), 6)
  await page.getByTestId('so-show-all').uncheck()
  await t.shot(page, 'swordfish-openings-preview')

  const go = page.getByTestId('so-apply')
  t.ok('the button says how many it will open', /Open 3 accounts/.test(await go.innerText()))
  await go.click()
  const done = page.getByTestId('so-done')
  await done.waitFor({ timeout: 10000 })
  t.check('only the accounts that reconcile are sent', JSON.stringify((sent?.p_rows ?? []).map((r) => r.reference)), JSON.stringify(['AAA0001', 'AAA0002', 'AAA0003']))
  t.check('...with their sums, the refund not counted as capital',
    JSON.stringify(sent?.p_rows?.[1]), JSON.stringify({ reference: 'AAA0002', received: 400, interest_taken: 0, fees_taken: 194.99, capital_paid: 194.99 }))
  t.ok('...as at the day on the page', /^\d{4}-\d{2}-\d{2}$/.test(sent?.p_as_at ?? ''))
  t.ok('...and no debtor\'s name leaves the page', !/Thandeka|Secret/.test(JSON.stringify(sent ?? {})) && !/Thandeka|Secret/.test(JSON.stringify(asked ?? {})))
  t.ok('it says two were opened and one was refused', /Opened 2 accounts[\s\S]*1 was refused by the database/.test(flat(await done.innerText())))
  t.ok('...and the refused one is on the page with the database\'s reason',
    /AAA0003[\s\S]*Swordfish took R 385\.00 in interest and Raptor has R 120\.00/.test(flat(await page.getByTestId('so-refused').innerText())))
  t.ok('the button is spent once it has been pressed', await go.isDisabled() && /Done/.test(await go.innerText()))
  await t.shot(page, 'swordfish-openings-done')

  /* A different workbook is refused by its headings, in words. */
  await page.getByTestId('so-file').setInputFiles({
    name: 'Something else.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(buildXlsx('Sheet1', [['Client', 'Amount'], ['Acme', n(5)]])),
  })
  const err = page.getByTestId('so-error')
  await err.waitFor({ timeout: 10000 })
  t.ok('a different workbook is refused, saying which column it lacks', /This is not the Payover Details Report[\s\S]*Swordfish Reference/.test(await err.innerText()))
  await context.close()
} catch (e) {
  try { const pg = browser.contexts().flatMap((c) => c.pages())[0]; if (pg) { await t.shot(pg, 'swordfish-openings-where-it-stopped'); console.log('URL', pg.url()) } } catch { /* */ }
  t.ok(`the run finished without throwing (${e instanceof Error ? e.message.split('\n')[0] : e})`, false)
} finally {
  await browser.close()
  stopServer(server)
}
const good = t.finish(`Opening positions from Swordfish: read in the browser, matched to Raptor, the ones that reconcile sent.
Screenshots in ${OUT}.`)
process.exit(good ? 0 : 1)
