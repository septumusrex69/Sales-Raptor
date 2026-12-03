/**
 * The Swordfish import, driven in a real browser: the cut-off, and all-or-nothing (prompt 8).
 *
 * WHAT HAPPENED. Re-importing the test book on staging with "Swordfish has paid clients over up to
 * and including 10 Sep 2026", every receipt -- all dated before it -- was split by the database
 * anyway, and the import then died part-way and left 7 clients, 20 accounts, 90 payments and 2 202
 * fees behind.
 *
 * TWO LAYERS, AND THIS IS THE BROWSER'S. What the DATABASE does with a remitted receipt is proved
 * against staging by scripts/qa/live/swordfish-cutoff-probe.sql -- a stub cannot run triggers. What
 * this proves is the half only a browser sees: what the import actually SENDS at each cut-off, and
 * that a failure part-way takes the whole run back out and says so.
 *
 *   1. cut-off after every receipt  -> all five sent as remitted and approved; nothing for the queue
 *   2. cut-off before the last three -> exactly those three sent unapproved and not remitted
 *   3. every client, batch and account carries ONE id for the run
 *   4. the interest insert refused  -> discard_import_batch is called with that same id, and the
 *      screen says the run was taken back out rather than leaving half a book
 *   5. Stop pressed part-way        -> the next chunk is never sent, the run is taken back out by
 *      the same id, and the screen says the person stopped it (not that something failed)
 *   6. a clean break with the default cut-over (S10) -> 10 Dec 2026 offered; every receipt is
 *      Swordfish's; the run is RECORDED (swordfish_import_runs) under the batch id, before the first
 *      row, with the cut-over, the choice and the receipts each way, and marked finished at the end
 *
 * Run: node scripts/qa/e2e/swordfish-import.mjs
 */
import {
  OUT, PORT, chromium, makeRunner, signedInPage, startServer, stopServer,
} from './harness.mjs'
import { PROFILE } from './fixtures.mjs'

const t = makeRunner('swordfish-import')
const ADMIN = { ...PROFILE, name: 'Stephan', role: 'Administrator' }

/* ---------- the exports: one account, five receipts, four interest periods ---------- */

const csv = (rows) => {
  const cols = Object.keys(rows[0])
  const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c] ?? '')).join(','))].join('\n')
}
const REF = 'TST1/0001'
const ACCOUNTS = csv([{
  'Client': 'Probe Trading (Pty) Ltd', 'Client Prefix': 'TST1', 'Swordfish Reference': REF,
  'Capital on Default': '10000', 'Surname': 'Mokoena', 'Load Date': '2025-02-03',
  'Current Interest Rate': '24',
}])
const RECEIPTS = ['2026-06-15', '2026-07-15', '2026-08-15', '2026-09-15', '2026-10-01']
const PAYMENTS = csv(RECEIPTS.map((d, i) => ({
  'Swordfish Reference': REF, 'Payment Date': d, 'Payment Amount': '400', 'Payment Type': 'EFT',
  'Payment Unique ID': `PU-${i + 1}`,
})))
/* A HEADER WITH NO ROWS is an export with nothing in it, which the import must accept. */
const ACTIONS = 'Swordfish Reference,Action Date,Action,Amount\n'
const INTEREST = csv(['2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01'].map((d) => ({
  'Swordfish Reference': REF, 'Date From': d,
  'Date To': d.replace(/-01$/, '-30'), 'Days': '30', 'Interest Added': '25',
})))

/* ---------- the database, as the import sees it ---------- */

let sent = {}          // table -> rows POSTed, for the run in progress
let discards = []      // p_batch of every discard_import_batch call
let refuseInterest = false
let holdPayments = null // a promise the payments insert waits on, so Stop can be pressed mid-run
let shotTaken = false
let runsPosted = []     // swordfish_import_runs rows POSTed
let runsPatched = []    // { url, body } of every PATCH to swordfish_import_runs
let order = []          // tables in the order they were first POSTed to

let openingAsked = null
let openingSent = null
/* The Payover Details Report for the same account, when a section sets it: five payments of R400, half interest. */
let PAYOVER = null
const handlers = [
  [(u) => u.includes('/auth/v1/user'), () => ({ body: { id: ADMIN.id, email: ADMIN.email } })],
  [(u) => u.includes('/rest/v1/profiles'), () => ({ body: [ADMIN] })],
  /* THE OPENING POSITIONS (Raptor H22, 3 Dec): what Raptor holds for the reference, and the sums it is sent. */
  [(u) => u.includes('/rpc/swordfish_opening_candidates'), (u, req) => {
    openingAsked = req.postDataJSON()
    return { body: (openingAsked?.p_refs ?? []).map((reference) => ({ reference, account_id: 'acc-1', matches: 1, swordfish_payments: 5,
      swordfish_paid: 2000, has_split: false, opening_on: null, capital_handed_over: 10000 })) }
  }],
  [(u) => u.includes('/rpc/set_swordfish_openings'), (u, req) => {
    openingSent = req.postDataJSON()
    if (!order.includes('set_swordfish_openings')) order.push('set_swordfish_openings')
    return { body: (openingSent?.p_rows ?? []).map((r) => ({ reference: r.reference, outcome: 'opened', detail: null })) }
  }],
  [(u) => u.includes('/rpc/discard_import_batch'), (u, req) => {
    discards.push(req.postDataJSON()?.p_batch ?? null)
    return { body: { accounts: 1, batches: 1, clients: 1 } }
  }],
  [(u, req) => /\/rest\/v1\/swordfish_import_runs/.test(u) && req.method() !== 'GET', (u, req) => {
    if (req.method() === 'POST') {
      const rows = req.postDataJSON()
      runsPosted.push(...(Array.isArray(rows) ? rows : [rows]))
      if (!order.includes('swordfish_import_runs')) order.push('swordfish_import_runs')
    } else runsPatched.push({ url: u, body: req.postDataJSON() })
    return { status: 201, body: [] }
  }],
  [(u, req) => req.method() === 'POST' && /\/rest\/v1\/(companies|handovers|debtor_accounts|account_payments|account_fees|account_interest_accruals|account_contacts|promises_to_pay|account_notes|diary_entries)\b/.test(u),
    async (u, req) => {
      const table = /\/rest\/v1\/(\w+)/.exec(u)[1]
      /* THE FAILURE THAT STOPPED THE REAL IMPORT, on the same table and the same index. */
      if (table === 'account_interest_accruals' && refuseInterest) {
        return {
          status: 409,
          body: { code: '23505', message: 'duplicate key value violates unique constraint "account_interest_accruals_period_idx"' },
        }
      }
      if (table === 'account_payments' && holdPayments) await holdPayments
      const rows = req.postDataJSON()
      if (!order.includes(table)) order.push(table)
      sent[table] = [...(sent[table] ?? []), ...(Array.isArray(rows) ? rows : [rows])]
      return { status: 201, body: [] }
    }],
  [(u) => /\/rest\/v1\//.test(u), () => ({ body: [] })],
  [(u) => /\/rpc\//.test(u), () => ({ body: [] })],
]

async function importWith(page, cutoff, whileRunning = null) {
  sent = {}; discards = []; runsPosted = []; runsPatched = []; order = []; openingAsked = null; openingSent = null
  await page.goto(`http://127.0.0.1:${PORT}/settings?tab=Data%20Import`, { waitUntil: 'domcontentloaded' })
  await page.getByText('Client Account Summary').first().waitFor({ timeout: 20000 })
  const pick = async (label, name, text) => page.locator('label', { hasText: label }).first()
    .locator('input[type=file]').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) })
  await pick('Client Account Summary', 'accounts.csv', ACCOUNTS)
  await pick('Payments', 'payments.csv', PAYMENTS)
  await pick('Actions performed per Client', 'actions.csv', ACTIONS)
  await pick('Interest per Period', 'interest.csv', INTEREST)
  if (PAYOVER) await pick('Payover Details Report', 'payover.csv', PAYOVER)
  /* The lagged mode, by name: since S8 the screen opens on "Clean break", and this file is about the
     line drawn at what Swordfish has PAID. */
  if (cutoff === 'clean') {
    /* THE DEFAULT, untouched: what somebody gets who reads nothing and presses Read. */
    cleanDefault = await page.getByLabel('Cut-over date').inputValue()
    choicesText = await page.getByTestId('cutover-choices').innerText()
  } else {
    await page.getByRole('radio', { name: 'Swordfish has paid up to' }).click()
    await page.getByLabel('Swordfish has paid clients over up to and including').fill(cutoff)
  }
  await page.getByRole('button', { name: 'Read the exports' }).click()
  const go = page.getByRole('button', { name: /^Import 1 accounts?$/ })
  await go.waitFor({ timeout: 20000 })
  /* THE BUTTON IS A BUTTON. It drew as plain text for want of a CSS class that did not exist, and
     the firm circled it: "Make the import more prominent." Measured, not assumed. */
  if (!shotTaken) {
    shotTaken = true
    await go.scrollIntoViewIfNeeded()
    const look = await go.evaluate((el) => {
      const cs = getComputedStyle(el)
      return { bg: cs.backgroundColor, h: el.getBoundingClientRect().height }
    })
    t.ok(`the import button is filled, not plain text (${look.bg})`,
      look.bg !== 'rgba(0, 0, 0, 0)' && look.bg !== 'transparent')
    t.ok(`...and big enough to find (${Math.round(look.h)}px tall)`, look.h >= 44)
    const link = await page.getByRole('button', { name: 'Start over instead' }).boundingBox()
    const btn = await go.boundingBox()
    t.ok('...with Start over below it, not beside it', !!link && !!btn && link.y >= btn.y + btn.height)
    await t.shot(page, 'swordfish-import-button')
  }
  await go.click()
  if (whileRunning) await whileRunning()
  /* Wait for the run to END, either way, before reading what it sent. */
  await page.getByText(/Imported [\d  ]+ rows\.|has been taken back out|ALSO failed|Nothing was written|Nothing was changed/).first()
    .waitFor({ timeout: 30000 })
}

let cleanDefault = null
let choicesText = ''

const server = await startServer()
const browser = await chromium.launch()
try {
  const { context, page } = await signedInPage(browser, ADMIN, handlers, [])

  /* ---------- 1. cut-off after every receipt ---------- */
  await importWith(page, '2026-10-05')
  const all = sent.account_payments ?? []
  t.check('cut-off after every receipt: all five receipts are written', all.length, 5)
  t.check('...every one marked as already paid over in Swordfish',
    all.filter((p) => p.paid_over_in_swordfish === true).length, 5)
  t.check('...and approved, so none waits in the queue', all.filter((p) => !p.approved_at).length, 0)
  t.check('...and the Swordfish interest is written', (sent.account_interest_accruals ?? []).length, 4)
  t.ok('...and the import says it finished', await page.getByText(/Imported [\d  ]+ rows\./).first().isVisible())
  t.check('...with nothing taken back out', discards.length, 0)

  /* ---------- 3. one id for the whole run ---------- */
  const ids = new Set(['companies', 'handovers', 'debtor_accounts']
    .flatMap((tb) => (sent[tb] ?? []).map((r) => r.import_batch_id)))
  t.check('every client, batch and account carries one id for the run', ids.size, 1)
  t.ok('...and it is a real id, not a missing one', [...ids].every((v) => typeof v === 'string' && v.length === 36))
  t.ok('...on the client and on the account alike',
    (sent.companies ?? []).length > 0 && (sent.debtor_accounts ?? []).length > 0)
  const firstRun = [...ids][0]

  /* ---------- 2. cut-off before the last three ---------- */
  await importWith(page, '2026-07-31')
  const pay = sent.account_payments ?? []
  const queued = pay.filter((p) => !p.approved_at)
  t.check('cut-off before the last three: exactly three wait for approval', queued.length, 3)
  /* AS JSON: this runner compares with Object.is, which is false for any two arrays (HANDOFF §6). */
  t.check('...and they are the last three',
    JSON.stringify(queued.map((p) => p.received_at?.slice(0, 10)).sort()),
    JSON.stringify(['2026-08-15', '2026-09-15', '2026-10-01']))
  t.check('...none of them marked as paid over in Swordfish',
    queued.filter((p) => p.paid_over_in_swordfish).length, 0)
  t.check('...while the first two are history',
    pay.filter((p) => p.paid_over_in_swordfish && p.approved_at).length, 2)
  const secondRun = (sent.debtor_accounts ?? [])[0]?.import_batch_id
  t.ok('a second run gets an id of its own', !!secondRun && secondRun !== firstRun)

  /* ---------- 4. a failure part-way takes the run back out ---------- */
  refuseInterest = true
  await importWith(page, '2026-10-05')
  const stamped = (sent.debtor_accounts ?? [])[0]?.import_batch_id
  t.ok('the run wrote accounts and payments before the interest was refused',
    (sent.debtor_accounts ?? []).length === 1 && (sent.account_payments ?? []).length === 5)
  t.check('...so it asked for the run to be taken back out, once', discards.length, 1)
  t.check('...naming exactly the id it had stamped', discards[0], stamped)
  t.ok('...and the screen says so, rather than leaving half a book',
    await page.getByText(/has been taken back out \(1 accounts, 1 clients\)/).first().isVisible())
  t.ok('...and names what failed', await page.getByText(/account_interest_accruals_period_idx|interest/i).first().isVisible())
  t.check('...and does not claim the import finished',
    await page.getByText(/Imported [\d  ]+ rows\./).count(), 0)
  await t.shot(page, 'swordfish-import-taken-back-out')
  refuseInterest = false

  /* ---------- 5. Stop pressed part-way ---------- */
  let release
  holdPayments = new Promise((r) => { release = r })
  let stopShown = false
  let stoppingShown = false
  await importWith(page, '2026-10-05', async () => {
    const stop = page.getByRole('button', { name: 'Stop', exact: true })
    /* PRESSED MID-WRITE, not during the readiness check: the accounts are in and the payments
       insert is being held open, so there is something written for the stop to take back out. */
    await page.getByText(/Writing debtor accounts/).first().waitFor({ timeout: 20000 })
    await stop.waitFor({ timeout: 20000 })
    stopShown = true
    await stop.click()
    await page.getByRole('button', { name: 'Stopping…' }).waitFor({ timeout: 5000 })
    stoppingShown = await page.getByText(/will be taken back out/).first().isVisible()
    await t.shot(page, 'swordfish-import-stopping')
    release()
  })
  holdPayments = null
  const stoppedRun = (sent.debtor_accounts ?? [])[0]?.import_batch_id
  t.ok('while the import writes, a Stop button is offered', stopShown)
  t.ok('...pressing it says the run is stopping and will be taken back out', stoppingShown)
  t.check('...the chunk after the stop is never sent (no interest written)',
    (sent.account_interest_accruals ?? []).length, 0)
  t.check('...the run is taken back out, once', discards.length, 1)
  t.check('...by the id it had stamped', discards[0], stoppedRun)
  t.ok('...and the screen says the person stopped it',
    await page.getByText(/You stopped the import\..*has been taken back out/).first().isVisible())
  t.check('...rather than claiming it finished', await page.getByText(/Imported [\d  ]+ rows\./).count(), 0)
  t.check('...and the Stop button is gone once the run has ended',
    await page.getByRole('button', { name: /^Stop/ }).count(), 0)
  await t.shot(page, 'swordfish-import-stopped')

  /* ---------- 6. a clean break, on the default cut-over, recorded with its batch ---------- */
  await importWith(page, 'clean')
  t.check('the screen opens on the agreed cut-over, 10 December 2026', cleanDefault, '2026-12-10')
  t.ok('...and says what each choice means', /Clean break[\s\S]*never\s+splits it into trust/.test(choicesText)
    && /Swordfish has paid up to[\s\S]*comes into Raptor to approve/.test(choicesText))
  const cleanPay = sent.account_payments ?? []
  t.check('every receipt up to the cut-over is written as Swordfish\'s',
    cleanPay.filter((p) => p.paid_over_in_swordfish === true).length, 5)
  t.check('...as imported: the amounts are not touched', cleanPay.map((p) => p.amount).join(','), '400,400,400,400,400')
  t.check('the run is recorded once', runsPosted.length, 1)
  const run = runsPosted[0] ?? {}
  const cleanBatch = (sent.debtor_accounts ?? [])[0]?.import_batch_id
  t.ok('...under the batch id its accounts carry', !!cleanBatch && run.id === cleanBatch)
  t.check('...as a clean break at 10 Dec', `${run.clean_break} ${run.cutover_on}`, 'true 2026-12-10')
  t.check('...with the receipts each way',
    `${run.swordfish_receipts} ${run.swordfish_amount} ${run.raptor_receipts} ${run.raptor_amount}`, '5 2000 0 0')
  t.check('...BEFORE the first row of the book', order[0], 'swordfish_import_runs')
  t.ok('...and marked finished at the end',
    runsPatched.length === 1 && runsPatched[0].url.includes(`id=eq.${cleanBatch}`) && !!runsPatched[0].body?.completed_at)
  t.ok('the screen says the split when it is done',
    await page.getByText(/Clean break at the end of 2026-12-10: 5 receipts \(R2000\.00\) are Swordfish's to pay over/).first().isVisible())
  await t.shot(page, 'swordfish-import-clean-break')

  /* ---------- 7. the Payover Details Report comes in WITH the rest, and the account is opened as it arrives ----------
     Stephan, 3 Dec: "Shouldn't this be imported with all of the rest of the files at the same time? ... when we
     import an account, that it's already there." */
  t.check('without the report, no opening is asked for or set', JSON.stringify([openingAsked, openingSent]), '[null,null]')
  PAYOVER = csv(RECEIPTS.map((d, i) => ({
    'Payover Payment ID': `PP-${i + 1}`, 'Swordfish Reference': REF, 'Payment Amount': '400', 'Legal Fee Retained': '0',
    'Interest Retained': '200', 'Cost Retained': '200', 'Payment To Client After Cost Retained': '200',
    'Payment To Client (Trust Direct)': '200', 'Payment To Client (Client Direct)': '', 'Refund To Debtor': '0',
    'Debtor Name': 'Thandeka Secret',
  })))
  await importWith(page, '2026-10-05')
  t.check('with the report, Raptor is asked what it holds for the account being imported', JSON.stringify(openingAsked?.p_refs), JSON.stringify([REF]))
  t.check('...and the account is opened on the report\'s sums',
    JSON.stringify(openingSent?.p_rows), JSON.stringify([{ reference: REF, received: 2000, interest_taken: 1000, fees_taken: 0, capital_paid: 1000 }]))
  t.ok('...as at a day that has happened, no later than the cut-off', /^\d{4}-\d{2}-\d{2}$/.test(openingSent?.p_as_at ?? '') && openingSent.p_as_at <= '2026-10-05')
  t.ok('...AFTER the book is written, never before', order.indexOf('set_swordfish_openings') > order.indexOf('account_payments') && order.indexOf('account_payments') >= 0)
  t.ok('...and no debtor\'s name goes with it', !/Thandeka|Secret/.test(JSON.stringify([openingAsked, openingSent])))
  t.ok('...and the import says so', await page.getByText(/Opening positions set on 1 account/).first().isVisible())
  PAYOVER = 'Client,Amount\nAcme,5\n'
  sent = {}; openingSent = null
  await page.goto(`http://127.0.0.1:${PORT}/settings?tab=Data%20Import`, { waitUntil: 'domcontentloaded' })
  await page.getByText('Client Account Summary').first().waitFor({ timeout: 20000 })
  {
    const pick = async (label, name, text) => page.locator('label', { hasText: label }).first()
      .locator('input[type=file]').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) })
    await pick('Client Account Summary', 'accounts.csv', ACCOUNTS)
    await pick('Payments', 'payments.csv', PAYMENTS)
    await pick('Actions performed per Client', 'actions.csv', ACTIONS)
    await pick('Interest per Period', 'interest.csv', INTEREST)
    await pick('Payover Details Report', 'wrong.csv', PAYOVER)
    await page.getByRole('button', { name: /Read the exports/ }).first().click()
    t.ok('a different file in that box is refused before anything is planned',
      await page.getByText(/chosen as the Payover Details Report is not that report/).first().waitFor({ timeout: 15000 }).then(() => true, () => false))
  }
  PAYOVER = null
  await context.close()
} catch (e) {
  t.ok(`the run finished without throwing (${String(e).split('\n')[0].slice(0, 160)})`, false)
  try {
    const pages = browser.contexts().flatMap((c) => c.pages())
    if (pages[0]) await t.shot(pages[0], 'swordfish-import-where-it-stopped')
  } catch { /* nothing more to learn */ }
} finally {
  await browser.close()
  stopServer(server)
}


const good = t.finish(`The import sends remitted receipts as history and the rest for approval, stamps one
id on the whole run, and takes the run back out when it fails part-way or is stopped. Screenshots in ${OUT}.`)
process.exit(good ? 0 : 1)
