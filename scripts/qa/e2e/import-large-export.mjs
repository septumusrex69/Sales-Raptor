/**
 * A very large actions export, imported for a few clients, in a real browser (S24 · Raptor H22).
 *
 * THE FIRM, 4 Dec: the "Actions performed per Client" export is 386 MB, and the tab died reading it -- twice,
 * nothing saved. Read whole (file.text(), then parseCsv) it is several gigabytes in a tab; now the worker streams
 * it and keeps only the lines of the accounts being imported (csv.ts CsvRowStream, importPlan.worker.ts).
 *
 * What this proves, with a MADE-UP export written to disk (never firm data; the repo is public):
 *   1. the read finishes and the page is still alive -- no crashed tab;
 *   2. "Only these clients" with TWO names takes both clients' accounts and no others;
 *   3. the kept actions are exactly the included accounts' (counted on the plan's fees);
 *   4. one comment with a lone inch mark in it (`5" short`) does not swallow the rest of the file -- it did, on
 *      the firm's real export, and that was the last "Aw, Snap". STRAY=1 makes every comment unquoted, as most
 *      real ones are, which is the shape that crashed.
 *
 * SIZE: LARGE_MB, default 120 so the suite stays quick. Run it at the firm's size with
 *   LARGE_MB=400 node scripts/qa/e2e/import-large-export.mjs
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PORT, chromium, makeRunner, signedInPage, startServer, stopServer } from './harness.mjs'
import { PROFILE } from './fixtures.mjs'

const t = makeRunner('import-large-export')
const ADMIN = { ...PROFILE, name: 'Stephan', role: 'Administrator' }
const TARGET_MB = Number(process.env.LARGE_MB ?? 120)
/* One line in KEEP_EVERY is for an account being imported (default 100). KEEP_EVERY=2: the named clients own half. */
const KEEP_EVERY = Number(process.env.KEEP_EVERY ?? 100)
/* LINE_KB: pad each comment so a line is about this many kilobytes. The firm's real export: 386 MB, ~1 KB a line,
   and the two clients asked for owned 93% of it -- KEEP_EVERY=1 LINE_KB=1 LARGE_MB=386 is that file's shape. */
const PAD = process.env.LINE_KB ? ' '.padEnd(Number(process.env.LINE_KB) * 1000 - 110, 'x') : ''

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raptor-large-'))
const file = (name, text) => { const p = path.join(dir, name); fs.writeFileSync(p, text); return p }

/* Three clients in the book; the run asks for two of them ("Probe" and "Karoo"). */
const CLIENTS = [['Probe Trading (Pty) Ltd', 'TST1'], ['Karoo Fleet CC', 'KRF1'], ['Somebody Else Holdings', 'SEH1']]
const PER_CLIENT = 40
const refs = CLIENTS.flatMap(([, p]) => Array.from({ length: PER_CLIENT }, (_, i) => `${p}/${String(i + 1).padStart(4, '0')}`))
const ACCOUNTS = file('accounts.csv', [
  'Client,Client Prefix,Swordfish Reference,Capital on Default,Surname,Load Date,Current Interest Rate',
  ...CLIENTS.flatMap(([name, p]) => Array.from({ length: PER_CLIENT }, (_, i) =>
    `"${name}",${p},${p}/${String(i + 1).padStart(4, '0')},10000,Mokoena,2025-02-03,24`)),
].join('\n'))
const PAYMENTS = file('payments.csv', 'Swordfish Reference,Payment Date,Payment Amount,Payment Type,Payment Unique ID\n'
  + refs.map((r, i) => `${r},2026-06-15,400,EFT,PU-${i}`).join('\n'))
const INTEREST = file('interest.csv', 'Swordfish Reference,Date From,Date To,Days,Interest Added\n'
  + refs.map((r) => `${r},2026-06-01,2026-06-30,30,25`).join('\n'))

/* THE BIG ONE, written in pieces. Most lines belong to the client NOT asked for, as most of a real export would. */
const actionsPath = path.join(dir, 'actions.csv')
const included = new Set(refs.filter((r) => !r.startsWith('SEH1')))
let keptExpected = 0
{
  const fd = fs.openSync(actionsPath, 'w')
  fs.writeSync(fd, 'Swordfish Reference,Action Date,Action Name,Action Cost (excl VAT),Comment\n')
  let bytes = 0
  let i = 0
  const target = TARGET_MB * 1e6
  while (bytes < target) {
    const lines = []
    for (let k = 0; k < 20_000; k += 1, i += 1) {
      /* One line in a hundred is for an account being imported; a comment with a quoted comma and a newline in it. */
      const ref = i % KEEP_EVERY === 0 ? refs[i % 80] : refs[80 + (i % 40)]
      if (included.has(ref)) keptExpected += 1
      const d = new Date(Date.UTC(2020, 0, 1) + (i % 2000) * 86_400_000).toISOString().slice(0, 10)
      /* STRAY=1: comments unquoted, as most real ones are, and ONE with a lone inch mark in it, early on. */
      if (process.env.STRAY) lines.push(`${ref},${d},Telephone call to debtor,0,${i === 5 ? 'Debtor says pipe is 5" short' : `Spoke to debtor will call back ${i}`}`)
      /* Line 6 always carries a lone inch mark in an unquoted comment: on the real export that one character
         swallowed the rest of the file into a single cell and killed the tab (csv.ts, QUOTES ONLY OPEN A FIELD). */
      else if (i === 5) lines.push(`${ref},${d},Telephone call to debtor,0,Debtor says pipe is 5" short`)
      else lines.push(`${ref},${d},Telephone call to debtor,0,"Spoke to debtor, said ""next week""\nwill call back ${i}${PAD}"`)
    }
    const chunk = lines.join('\n') + '\n'
    fs.writeSync(fd, chunk)
    bytes += Buffer.byteLength(chunk)
  }
  fs.closeSync(fd)
}
const size = fs.statSync(actionsPath).size
t.ok(`the made-up actions export is ${Math.round(size / 1e6)} MB`, size >= TARGET_MB * 1e6)

let feesSeen = 0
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
  let crashed = false
  page.on('crash', () => { crashed = true })
  await page.goto(`http://127.0.0.1:${PORT}/settings?tab=Data%20Import`, { waitUntil: 'domcontentloaded' })
  await page.getByText('Client Account Summary').first().waitFor({ timeout: 20000 })
  const pick = async (label, p) => page.locator('label', { hasText: label }).first().locator('input[type=file]').setInputFiles(p)
  await pick('Client Account Summary', ACCOUNTS)
  await pick('Payments', PAYMENTS)
  await pick('Actions performed per Client', actionsPath)
  await pick('Interest per Period', INTEREST)
  await page.getByPlaceholder('e.g. Agri Saad, Rinda Roo').fill('Probe, karoo')

  /* WHAT A CRASH WOULD LEAVE BEHIND (importBreadcrumb.ts): sampled from localStorage while the read runs. */
  await page.evaluate(() => {
    window.__steps = new Set()
    window.__crumbTick = setInterval(() => {
      const raw = localStorage.getItem('raptor:import-last-step')
      if (raw) window.__steps.add(JSON.parse(raw).step)
    }, 100)
  })
  const started = Date.now()
  await page.getByRole('button', { name: 'Read the exports' }).click()
  const go = page.getByRole('button', { name: /^Import \d+ accounts?$/ })
  await go.waitFor({ timeout: 300_000 }).catch(() => {})
  const took = Math.round((Date.now() - started) / 1000)
  console.log(`  read ${Math.round(size / 1e6)} MB in ${took} s`)

  t.check('the tab did not crash', crashed, false)
  if (!crashed) {
    await page.waitForTimeout(300)
    const steps = await page.evaluate(() => { clearInterval(window.__crumbTick); return [...window.__steps] })
    t.ok(`while it read, the step and how far were recorded for a crash to leave behind (${steps.length} steps seen)`,
      steps.some((x) => /^Reading Actions performed per Client .*: [\d\s\u00a0]+ lines read, [\d\s\u00a0]+ kept$/.test(x)))
    t.check('...and cleared once the review had drawn', await page.evaluate(() => localStorage.getItem('raptor:import-last-step')), null)
  }
  t.ok(`the read finished and offered the import (${took} s)`, !crashed && await go.isVisible().catch(() => false))
  const label = crashed ? '' : await go.innerText().catch(() => '')
  t.check('two names took both clients\' accounts, and only theirs', label, `Import ${included.size} accounts`)
  /* The plan's fee count: one fee row per kept action. Read off the review the screen draws. */
  if (!crashed) {
    const review = await page.locator('body').innerText()
    /* The "Fees" tile: its label, then its figure on the next line (grouped with spaces, en-ZA). */
    feesSeen = Number((/^fees\s*\n\s*([\d \u00a0]+)$/im.exec(review)?.[1] ?? '').replace(/[\s\u00a0]/g, '')) || 0
    t.check('every action of the included accounts was kept, and none of the other client\'s', feesSeen, keptExpected)
    await t.shot(page, 'import-large-export')
  }
} finally {
  await browser.close()
  stopServer(server)
  fs.rmSync(dir, { recursive: true, force: true })
}
t.finish('A very large actions export reads for a few clients without the tab dying, keeping exactly their lines.')
