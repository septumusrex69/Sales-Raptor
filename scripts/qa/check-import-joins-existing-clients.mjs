/**
 * A CLIENT SET UP IN RAPTOR FIRST GETS ITS SWORDFISH ACCOUNTS; THE IMPORT DOES NOT MAKE A COPY OF IT.
 *
 * THE FIRM, 2 Dec (Raptor H22): "Can we please add the clients on raptor first and then import the accounts" -- the
 * order the work happens in: the mandate is signed and the client is set up, and the book follows. The import used to
 * create every client it met, so a client added by hand came out twice, the accounts on the copy and the mandate on
 * the original.
 *
 * WHAT THIS HOLDS:
 *   1. A planned client whose name matches one already in Raptor (case, spacing and the kind of dash ignored) is not
 *      written; its accounts and batches go onto the existing client's id.
 *   2. The existing client's mandate commission is what each account's expected rate is checked against.
 *   3. A client with no code is given the Swordfish prefix; a code somebody set is never replaced.
 *   4. A client not already in Raptor is still created, exactly as before.
 *   5. The import screen reads the clients first, sets the codes before any account, and refuses a "start over"
 *      that would delete the clients the import is joining.
 *
 * Seen failing with the swap in buildImportPlan taken out (the copy is written and the accounts land on it).
 *
 * Run: node --import ./scripts/qa/tsresolve.mjs scripts/qa/check-import-joins-existing-clients.mjs
 */
import { readFileSync } from 'node:fs'
import { buildImportPlan, clientKey } from '../../src/lib/swordfishImport.ts'

let pass = 0
const failures = []
const check = (name, actual, expected) => {
  const a = JSON.stringify(actual); const b = JSON.stringify(expected)
  if (a === b) { pass += 1; return }
  failures.push(`${name}\n    expected ${b}\n    got      ${a}`)
}
const ok = (name, actual) => check(name, actual, true)
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')

const EXISTING = '00000000-0000-0000-0000-0000000000e1'
const acct = (client, prefix, ref) => ({
  'Client': client, 'Client Prefix': prefix, 'Swordfish Reference': ref,
  'Capital on Default': '1000', 'Surname': 'Debtor', 'Load Date': '2024-05-06',
  'Current Interest Rate': '0', 'Commission Rate': '30',
})
const plan = buildImportPlan(
  {
    accounts: [
      acct('Joined  CLIENT', 'JCL', 'JCL1001'),
      acct('Joined  CLIENT', 'JCL', 'JCL1002'),
      acct('Brand New Client', 'BNC', 'BNC1001'),
    ],
    payments: [], actions: [], interest: [],
  },
  {
    ownerId: '00000000-0000-0000-0000-000000000001', now: new Date('2026-12-02T08:00:00Z'),
    existingClients: [{
      id: EXISTING, name: 'Joined Client', code: null, parent_company_id: null,
      commission_bands: [{ upTo: null, rate: 0.25 }], commission_bands_source: 'Signed mandate', commission_rate: 0.25,
    }],
  },
)

/* 1 and 4 */
check('the client already in Raptor is not written again', plan.companies.some((c) => c.id === EXISTING), false)
check('...and the one that is not is still created', plan.companies.map((c) => c.name), ['Brand New Client'])
check('the joined client is listed', plan.joinedClients, [{ id: EXISTING, name: 'Joined Client' }])
const joined = plan.debtorAccounts.filter((a) => a.company_id === EXISTING)
check('its accounts go onto the existing client', joined.length, 2)
ok('...and its batch too', plan.handovers.some((h) => h.company_id === EXISTING))
ok('no account points at a client nobody writes',
  plan.debtorAccounts.every((a) => a.company_id === EXISTING || plan.companies.some((c) => c.id === a.company_id)))

/* 2 */
ok('each account is checked against the existing client\'s mandate',
  joined.every((a) => Number(a.commission_rate_expected) === 0.25))

/* 3 */
check('a client with no code is given the Swordfish prefix', plan.clientCodes, [{ id: EXISTING, code: 'JCL' }])
const kept = buildImportPlan(
  { accounts: [acct('Joined Client', 'JCL', 'JCL1001')], payments: [], actions: [], interest: [] },
  {
    ownerId: '00000000-0000-0000-0000-000000000001', now: new Date('2026-12-02T08:00:00Z'),
    existingClients: [{ id: EXISTING, name: 'Joined Client', code: 'OWN', parent_company_id: null,
      commission_bands: null, commission_bands_source: null, commission_rate: null }],
  },
)
check('...and a code somebody set is never replaced', kept.clientCodes, [])

check('the name is compared without case, spacing or the kind of dash',
  clientKey('Prime Medical Casualty Group — Springs'), clientKey('prime medical  casualty group - springs'))

/* 5 */
const tab = read('src/components/settings/DataImportTab.tsx')
ok('the screen reads the clients already in Raptor', /existingClients: \(existing \?\? \[\]\)/.test(tab))
ok('...sets the codes before any account is written',
  tab.indexOf('for (const c of plan.clientCodes)') > 0
  && tab.indexOf('for (const c of plan.clientCodes)') < tab.indexOf("const STAMPED = new Set<string>(['companies'"))
ok('...and refuses a start over under joined clients', /if \(wipe && plan\.joinedClients\.length > 0\)/.test(tab))

if (failures.length) {
  console.log(failures.map((f) => `  ✗ ${f}`).join('\n'))
}
console.log(`\ncheck-import-joins-existing-clients: ${pass} passed, ${failures.length} failed`)
process.exit(failures.length ? 1 : 0)
