/**
 * Raptor H23 -- THE LEADS PAGE HAS EVERYBODY, AND DEBT COLLECTION AS ITS OWN LIST (Stephan, 10 Dec):
 * "Leads is just everybody that's coming in ... then we need to have leads that are distinguished to be
 * for debt collection services, and then the deals area is purely for ... the other services."
 *
 * Run: node scripts/qa/e2e/lead-lists.mjs
 */
import { PORT, chromium, makeRunner, signedInPage, startServer, stopServer } from './harness.mjs'
import { PROFILE } from './fixtures.mjs'

const t = makeRunner('lead-lists')
const ADMIN = { ...PROFILE, role: 'Administrator' }
const now = new Date().toISOString()
const lead = (n, company, services) => ({
  id: `00000000-0000-4000-9100-${String(n).padStart(12, '0')}`, lead_number: n, first_name: 'Test', last_name: `Person ${n}`,
  company_name: company, source: 'Website', status: 'No Contact Yet', score: 10, estimated_value: 0, owner_id: ADMIN.id,
  services, created_at: now, updated_at: now,
})
const LEADS = [
  lead(1, 'Book Only Ltd', ['Debt Collection']),
  lead(2, 'Both Ltd', ['Tracing', 'Debt Collection']),
  lead(3, 'Demand Ltd', ['Litigation']),
  lead(4, 'Listing Ltd', ['Executive Listing']),
  lead(5, 'Nothing Said Ltd', []),
]

const server = await startServer()
const browser = await chromium.launch()
try {
  const { page } = await signedInPage(browser, ADMIN, [
    [(u) => /\/rest\/v1\/profiles/.test(u), () => ({ body: [ADMIN] })],
    [(u) => /\/rest\/v1\/leads/.test(u), () => ({ body: LEADS })],
  ], [])
  for (let i = 0; i < 60; i += 1) {
    try { await page.goto(`http://localhost:${PORT}/leads`, { timeout: 2000 }); break }
    catch { await new Promise((r) => setTimeout(r, 500)) }
  }
  const tab = (name) => page.getByRole('tab', { name: new RegExp(`^${name}`) })
  await tab('All leads').waitFor({ timeout: 20000 })
  const names = async () => (await page.locator('tbody td:nth-child(2) a[href^="/leads/"]').allTextContents()).map((x) => x.trim()).sort()
  const count = async (name) => (await tab(name).innerText()).replace(name, '').trim()
  t.check('everybody is on All leads', (await names()).length, 5)
  t.check('the tabs count each list', [await count('All leads'), await count('Debt collection'), await count('Other services'), await count('No service yet')].join(' '), '5 2 2 1')
  await tab('Debt collection').click()
  await page.waitForTimeout(300)
  t.check('Debt collection: its leads, and one asking for both', JSON.stringify(await names()), JSON.stringify(['Book Only Ltd', 'Both Ltd']))
  await t.shot(page, 'lead-lists-debt-collection')
  await tab('Other services').click()
  await page.waitForTimeout(300)
  t.check('Other services: the ones a deal is opened for', JSON.stringify(await names()), JSON.stringify(['Demand Ltd', 'Listing Ltd']))
  await tab('No service yet').click()
  await page.waitForTimeout(300)
  t.check('No service yet: nobody has said', JSON.stringify(await names()), JSON.stringify(['Nothing Said Ltd']))
  await page.goto(`http://localhost:${PORT}/leads?kind=debt-collection`)
  await tab('Debt collection').waitFor({ timeout: 20000 })
  await page.waitForTimeout(500)
  t.check('a link can open on one list', await tab('Debt collection').getAttribute('aria-selected'), 'true')
} finally {
  await browser.close()
  await stopServer(server)
}
const good = t.finish('Leads has everybody, with debt collection, other services and no service yet as their own lists.')
process.exit(good ? 0 : 1)
