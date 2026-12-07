/**
 * After a crashed import, the screen says where it died (S24 · Raptor H22).
 *
 * THE FIRM, 4 Dec: four "Aw, Snap"s on the real exports, and nobody could say which file or step. importBreadcrumb.ts
 * writes each step to localStorage and clears it when the work ends normally; a crash cannot clear it. Here a crash
 * is staged by leaving a step behind, as a dead tab would, and the next visit must show it -- and Dismiss must
 * forget it. (The other half, that a normal read records and then clears, is in import-large-export.)
 */
import { PORT, chromium, makeRunner, signedInPage, startServer, stopServer } from './harness.mjs'
import { PROFILE } from './fixtures.mjs'

const t = makeRunner('import-last-crash')
const ADMIN = { ...PROFILE, name: 'Stephan', role: 'Administrator' }
const handlers = [
  [(u) => u.includes('/auth/v1/user'), () => ({ body: { id: ADMIN.id, email: ADMIN.email } })],
  [(u) => u.includes('/rest/v1/profiles'), () => ({ body: [ADMIN] })],
  [(u) => /\/rest\/v1\//.test(u), () => ({ body: [] })],
  [(u) => /\/rpc\//.test(u), () => ({ body: [] })],
]
const CRUMB = {
  step: 'Reading Actions performed per Client (only the 80 accounts being imported): 2 400 000 lines read, 9 000 kept',
  at: '2026-12-04T10:42:00.000Z',
  files: [{ box: 'Actions performed per Client', name: 'actions.csv', mb: 386.2 }],
  names: 'Probe, Karoo', deviceGb: 8, pageMb: 412,
}

const server = await startServer()
const browser = await chromium.launch()
try {
  const { page } = await signedInPage(browser, ADMIN, handlers, [])
  await page.goto(`http://127.0.0.1:${PORT}/settings?tab=Data%20Import`, { waitUntil: 'domcontentloaded' })
  await page.getByText('Client Account Summary').first().waitFor({ timeout: 20000 })
  t.check('with nothing left behind, no box', await page.getByTestId('import-last-crash').count(), 0)

  await page.evaluate((c) => localStorage.setItem('raptor:import-last-step', JSON.stringify(c)), CRUMB)
  await page.reload({ waitUntil: 'domcontentloaded' })
  const box = page.getByTestId('import-last-crash')
  await box.waitFor({ timeout: 20000 }).catch(() => {})
  const text = await box.innerText().catch(() => '')
  t.ok('after a crash, the box says the import did not finish', /did not finish/.test(text))
  t.ok('...names the step it died in, with how far', text.includes(CRUMB.step))
  t.ok('...the file and its size', /actions\.csv \(386[,.]2 MB\)/.test(text))
  t.ok('...and the clients named', text.includes('Probe, Karoo'))
  await t.shot(page, 'import-last-crash')
  await box.getByRole('button', { name: 'Dismiss' }).click()
  t.check('Dismiss forgets it', await page.evaluate(() => localStorage.getItem('raptor:import-last-step')), null)
  t.check('...and the box goes', await page.getByTestId('import-last-crash').count(), 0)
} finally {
  await browser.close()
  stopServer(server)
}
if (!t.finish('A crashed import leaves the step it died in on the screen for the next visit.')) process.exitCode = 1
