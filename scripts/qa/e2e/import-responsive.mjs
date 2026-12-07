/**
 * The Swordfish import keeps the page alive, and nothing reloads it away (S24 · Raptor H22).
 *
 * THE FIRM, 4 Dec, importing the first real clients on staging: "Why do i keep getting page unresponsive with
 * import", then "The web threw me out now everything is gone". Two faults, both measured here in a real browser:
 *
 *   1. READING AND PLANNING FROZE THE PAGE. Parsing a large actions export and building the plan were one long run
 *      on the page's thread, so Chrome offered "Page Unresponsive". They now run in a worker (importPlan.worker.ts).
 *      Measured with a timer in the page: the longest gap between its ticks while the exports are read.
 *   2. A DEPLOY RELOADED THE PAGE MID-READ. NewVersionWatcher reloads a page that looks idle, and a page reading a
 *      book looked idle. While the import works, <html> carries data-hold-reload (holdPage.ts), which the watcher
 *      treats like an open modal; and the tab asks before it closes.
 *
 * The export is MADE UP: one account and 200 000 actions. No firm data, ever (CLAUDE.md: the repo is public).
 *
 * Run: node scripts/qa/e2e/import-responsive.mjs
 */
import { PORT, chromium, makeRunner, signedInPage, startServer, stopServer } from './harness.mjs'
import { PROFILE } from './fixtures.mjs'

const t = makeRunner('import-responsive')
const ADMIN = { ...PROFILE, name: 'Stephan', role: 'Administrator' }

const REF = 'TST1/0001'
const ACCOUNTS = [
  'Client,Client Prefix,Swordfish Reference,Capital on Default,Surname,Load Date,Current Interest Rate',
  `Probe Trading (Pty) Ltd,TST1,${REF},10000,Mokoena,2025-02-03,24`,
].join('\n')
const PAYMENTS = `Swordfish Reference,Payment Date,Payment Amount,Payment Type,Payment Unique ID\n${REF},2026-06-15,400,EFT,PU-1`
const INTEREST = `Swordfish Reference,Date From,Date To,Days,Interest Added\n${REF},2026-06-01,2026-06-30,30,25`
/* 45 MB: past this, Playwright refuses an in-memory file; at this size the old code froze for 2.2 s on a fast machine. */
const ACTION_ROWS = Number(process.env.ROWS ?? 450_000)
const ACTIONS = (() => {
  const lines = ['Swordfish Reference,Action Date,Action,Amount']
  for (let i = 0; i < ACTION_ROWS; i += 1) {
    const d = new Date(Date.UTC(2020, 0, 1) + (i % 2000) * 86_400_000).toISOString().slice(0, 10)
    lines.push(`${REF},${d},Telephone call to debtor - a note long enough to look like a real export line ${i},0`)
  }
  return lines.join('\n')
})()

const handlers = [
  [(u) => u.includes('/auth/v1/user'), () => ({ body: { id: ADMIN.id, email: ADMIN.email } })],
  [(u) => u.includes('/rest/v1/profiles'), () => ({ body: [ADMIN] })],
  [(u) => /\/rest\/v1\//.test(u), () => ({ body: [] })],
  [(u) => /\/rpc\//.test(u), () => ({ body: [] })],
]

const server = await startServer()
const browser = await chromium.launch()
try {
  const { page } = await signedInPage(browser, ADMIN, handlers, [])
  await page.goto(`http://127.0.0.1:${PORT}/settings?tab=Data%20Import`, { waitUntil: 'domcontentloaded' })
  await page.getByText('Client Account Summary').first().waitFor({ timeout: 20000 })
  const pick = async (label, name, text) => page.locator('label', { hasText: label }).first()
    .locator('input[type=file]').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) })
  await pick('Client Account Summary', 'accounts.csv', ACCOUNTS)
  await pick('Payments', 'payments.csv', PAYMENTS)
  await pick('Actions performed per Client', 'actions.csv', ACTIONS)
  await pick('Interest per Period', 'interest.csv', INTEREST)
  t.ok(`the made-up actions export is large (${Math.round(ACTIONS.length / 1e6)} MB)`, ACTIONS.length > 40e6)

  t.check('before reading, nothing holds the page', await page.evaluate(() => document.documentElement.hasAttribute('data-hold-reload')), false)

  /* A TICK EVERY 50 ms, and the longest gap between two: what Chrome's "Page Unresponsive" is a long version of. */
  await page.evaluate(() => {
    const w = window
    w.__gap = 0; w.__held = false
    let last = performance.now()
    w.__tick = setInterval(() => {
      const now = performance.now()
      w.__gap = Math.max(w.__gap, now - last)
      last = now
      if (document.documentElement.hasAttribute('data-hold-reload')) w.__held = true
    }, 50)
  })
  const started = Date.now()
  await page.getByRole('button', { name: 'Read the exports' }).click()
  await page.getByRole('button', { name: /^Import 1 accounts?$/ }).waitFor({ timeout: 120000 })
  const took = Date.now() - started
  const { gap, held } = await page.evaluate(() => { clearInterval(window.__tick); return { gap: window.__gap, held: window.__held } })
  console.log(`  longest gap ${Math.round(gap)} ms, read took ${took} ms`)

  /* The old code froze for the whole read (seconds on this file); a worker leaves only the file hand-over. */
  t.ok(`the page never froze for more than a second while reading (longest gap ${Math.round(gap)} ms, read took ${took} ms)`, gap < 1000)
  t.ok('while it read, the page was held against a reload (data-hold-reload)', held)
  t.check('...and released once the plan was ready', await page.evaluate(() => document.documentElement.hasAttribute('data-hold-reload')), false)
  t.ok('the plan still found the account', await page.getByRole('button', { name: /^Import 1 accounts?$/ }).isVisible())
  await t.shot(page, 'import-responsive-plan')
} finally {
  await browser.close()
  stopServer(server)
}
t.finish('Reading a large Swordfish export keeps the page responsive, and a deploy cannot reload it away mid-read.')
