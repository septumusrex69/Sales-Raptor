/**
 * An imported account's opening position is its rows of Swordfish's Payover Details Report added up -- and an
 * account is opened only where the rows are sound and Raptor holds the same payments (Raptor H22, 2 Dec).
 *
 * Stephan, of the report: Legal Fee Retained is the Annexure B fees and the receipt fees, VAT included; Interest
 * Retained is the interest; Cost Retained is the two added. Invented rows only: the report is real client data and
 * this repository is public.
 *
 *   node --experimental-strip-types --import ./scripts/qa/tsresolve.mjs scripts/qa/check-swordfish-opening.mjs
 */
import fs from 'node:fs'
import {
  missingHeadings, openingPayload, openingPreviewLine, openingResultLine, openingSums, openingVerdict, openingsForImport,
  planOpenings, planSummary,
} from '../../src/lib/swordfishOpening.ts'

let failed = 0
let passed = 0
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) passed++; else { failed++; console.log(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`) }
}

const row = (o) => ({
  'Swordfish Reference': 'ABC0001', 'Payover Payment ID': '1', 'Payment Amount': '1000',
  'Legal Fee Retained': '0', 'Interest Retained': '500', 'Cost Retained': '500',
  'Payment To Client After Cost Retained': '500', 'Refund To Debtor': '0',
  'Payment To Client (Trust Direct)': '500', 'Payment To Client (Client Direct)': '', ...o,
})

check('the report\'s own headings are all it needs', missingHeadings(row({})), [])
check('...and a different report is refused whole', missingHeadings({ 'Swordfish Reference': 'X' }).length > 0, true)

const nine = openingSums(Array.from({ length: 9 }, (_, i) => row({ 'Payover Payment ID': String(i + 1) })))
const a = nine.accounts[0]
check('nine payments of R1 000, half interest and half to the client',
  [a.payments, a.received, a.interestTaken, a.feesTaken, a.capitalPaid, a.problems], [9, 9000, 4500, 0, 4500, []])
check('opened where Raptor holds the same nine', openingVerdict(a, { payments: 9, paid: 9000 }), { open: true })
const ten = openingVerdict(a, { payments: 10, paid: 10000 })
check('NOT opened where Raptor holds a tenth the report does not', ten.open, false)
check('...and it says which holds what', /9 payments \(R9000\.00\) and Raptor holds 10 from Swordfish \(R10000\.00\)/.test(ten.why), true)
check('not opened where Raptor has no such account', openingVerdict(a, null).open, false)

/* Fees and interest are kept apart: fees carry VAT and interest does not, and the engine tracks what is left of each. */
const mixed = openingSums([row({ 'Legal Fee Retained': '161.35', 'Interest Retained': '138.65', 'Cost Retained': '300', 'Payment To Client After Cost Retained': '700', 'Payment To Client (Trust Direct)': '700' })]).accounts[0]
check('fees and interest are summed apart', [mixed.feesTaken, mixed.interestTaken, mixed.capitalPaid], [161.35, 138.65, 700])

/* A REFUND TO THE DEBTOR COMES OUT OF "After Cost Retained": R400 in, R194,99 retained, R205,01 after cost -- of which
   R10,02 went back to the debtor and R194,99 to the client. The capital is what the client got. */
const refund = openingSums([row({ 'Payment Amount': '400', 'Legal Fee Retained': '194.99', 'Interest Retained': '0', 'Cost Retained': '194.99',
  'Payment To Client After Cost Retained': '205.01', 'Refund To Debtor': '10.02', 'Payment To Client (Trust Direct)': '194.99' })]).accounts[0]
check('a row with a refund adds up, and the refund is not capital', [refund.problems, refund.refunded, refund.capitalPaid], [[], 10.02, 194.99])
const ptc = openingSums([row({ 'Payment To Client (Trust Direct)': '', 'Payment To Client (Client Direct)': '500' })]).accounts[0]
check('a payment made to the client directly is capital the same way', [ptc.problems, ptc.capitalPaid], [[], 500])

/* A reversal is a negative row and nets off. */
const reversed = openingSums([row({}), row({ 'Payover Payment ID': '2', 'Payment Amount': '-1000', 'Interest Retained': '-500', 'Cost Retained': '-500', 'Payment To Client After Cost Retained': '-500', 'Payment To Client (Trust Direct)': '-500' })]).accounts[0]
check('a reversal nets the payment off', [reversed.received, reversed.interestTaken, reversed.capitalPaid, reversed.problems], [0, 0, 0, []])

/* What holds an account back, each with its reason. */
const short = openingSums([row({ 'Cost Retained': '293.87', 'Interest Retained': '0.18', 'Legal Fee Retained': '161.35', 'Payment To Client After Cost Retained': '260.13', 'Payment To Client (Trust Direct)': '260.13', 'Payment Amount': '554' })]).accounts[0]
check('a row whose fees and interest do not come to what was retained holds the account back', short.problems.length > 0, true)
check('...so it is not opened, whatever Raptor holds', openingVerdict(short, { payments: 1, paid: 554 }).open, false)
const twice = openingSums([row({}), row({})]).accounts[0]
check('the same payment listed twice is counted once and said', [twice.payments, twice.problems], [1, ['The same payment is listed twice.']])
const blank = openingSums([row({ 'Cost Retained': 'x' })]).accounts[0]
check('a figure that is not a number holds the account back', blank.problems, ['A row has a figure that is not a number.'])
const none = openingSums([row({ 'Swordfish Reference': '' }), row({})])
check('a row with no account on it is counted, not placed', [none.unplaced, none.accounts.length], [1, 1])
check('references are one spelling', openingSums([row({ 'Swordfish Reference': ' abc0001 ' })]).accounts[0].reference, 'ABC0001')

/* THE MONEY IS HELD AGAINST THE REPORT, NOT THE COUNT. A reversed payment is two rows on the report and one payment
   marked reversed in Raptor, which counts it as none: two rows against none, and nothing is wrong. */
check('a different count with the same money is still the same account', openingVerdict(reversed, { payments: 0, paid: 0 }), { open: true })

/* ---------------- the plan the screen draws ---------------- */
const cand = (o) => ({ reference: 'ABC0001', accountId: 'a1', matches: 1, swordfishPayments: 9, swordfishPaid: 9000, hasSplit: false, openingOn: null, capitalHandedOver: 6493.37, ...o })
const one = (c) => planOpenings(nine, c)[0]
check('it reconciles: it will be opened', [one([cand({})]).state, one([cand({})]).why], ['open', null])
check('Raptor holds a tenth: held, and it says so', one([cand({ swordfishPayments: 10, swordfishPaid: 10000 })]).state, 'differs')
check('no such account in Raptor', one([]).state, 'no_account')
check('two accounts answer to the reference: nobody guesses', one([cand({ matches: 2 })]).state, 'ambiguous')
check('Raptor has split a payment on it: the opening is history', one([cand({ hasSplit: true })]).state, 'split')
check('more to the client than was handed over', one([cand({ capitalHandedOver: 4000 })]).state, 'capital')
check('opened before: set again, and said', one([cand({ openingOn: '2026-12-01' })]).state, 'again')
check('rows that do not add up come before anything Raptor says', planOpenings(openingSums([row({ 'Cost Retained': 'x' })]), [cand({})])[0].state, 'rows')
check('an account nothing was taken on is not "opened"', planOpenings(openingSums([row({}), row({ 'Payover Payment ID': '2', 'Payment Amount': '-1000', 'Interest Retained': '-500', 'Cost Retained': '-500', 'Payment To Client After Cost Retained': '-500', 'Payment To Client (Trust Direct)': '-500' })]), [cand({ swordfishPayments: 0, swordfishPaid: 0 })])[0].state, 'nothing')

const two = openingSums([
  ...Array.from({ length: 9 }, (_, i) => row({ 'Payover Payment ID': String(i + 1) })),
  row({ 'Swordfish Reference': 'XYZ0002', 'Payover Payment ID': '50' }),
])
const plan = planOpenings(two, [cand({}), cand({ reference: 'XYZ0002', accountId: 'a2', swordfishPayments: 2, swordfishPaid: 2000 })])
const sum = planSummary(plan)
check('the summary counts what will be opened and what is held', [sum.open, sum.held, sum.received, sum.interestTaken, sum.capitalPaid], [1, 1, 9000, 4500, 4500])
check('only the accounts that reconcile are sent, and only their sums',
  openingPayload(plan), [{ reference: 'ABC0001', received: 9000, interest_taken: 4500, fees_taken: 0, capital_paid: 4500 }])

/* ---------------- with the rest of the import (Stephan, 3 Dec: "when we import an account, that it's already there") ---------------- */
const forImport = openingsForImport(two, ['abc0001', 'NEW0009'])
check('the report is cut down to the accounts the import is bringing in', forImport.report.accounts.map((x) => x.reference), ['ABC0001'])
check('...and counts the ones the report says nothing about', forImport.without, 1)
check('the import says so before it writes',
  /1 of this import's accounts are on the Payover Details Report\. 1 are not on it: nothing was ever taken on them\./.test(openingPreviewLine(forImport)), true)
check('...and what it did afterwards', openingResultLine(3, 0), 'Opening positions set on 3 accounts.')
check('...naming where the held-back ones are listed', /2 held back\. Trust settings → Opening positions from Swordfish lists them/.test(openingResultLine(1, 2)), true)
const importer = fs.readFileSync('src/components/settings/DataImportTab.tsx', 'utf8')
check('the import takes the report as one of its files', /key: 'payover',\s+label: 'Payover Details Report'/.test(importer), true)
check('...sets the openings AFTER the book is written and recorded',
  importer.indexOf("step: 'Setting opening positions'") > importer.indexOf(".update({ completed_at: clockNow().toISOString() })"), true)
check('...and a failure there does not claim the accounts were not imported', /The opening positions were NOT set/.test(importer) && /The accounts are imported/.test(importer), true)

/* ---------------- "What is left to take" counts what Swordfish took (3 Dec) ---------------- */
{
  const all = fs.readFileSync('supabase/schema.sql', 'utf8')
  const from = all.lastIndexOf('create or replace view public.account_money_position as')
  const view = from < 0 ? '' : all.slice(from, all.indexOf('left join shut sh on sh.account_id = d.id;', from))
  check('the panel\'s view is there', view.length > 3000, true)
  check('...interest taken includes what Swordfish took, everywhere it is read',
    [(view.match(/coalesce\(al\.interest_taken, 0\)/g) ?? []).length,
     (view.match(/\(coalesce\(al\.interest_taken, 0\) \+ coalesce\(d\.swordfish_interest_taken, 0\)\)/g) ?? []).length], [4, 4])
  check('...fees taken include what Swordfish took', /coalesce\(p\.taken, 0\) \+ coalesce\(rm\.swordfish_costs, 0\) - o\.settled_before/.test(view), true)
  check('...and the receipt fees Swordfish charged are a charged item 9 line',
    /union all\s+select d\.id,[\s\S]*?false, '9',[\s\S]*?d\.swordfish_receipt_fees,[\s\S]*?where coalesce\(d\.swordfish_receipt_fees, 0\) > 0/.test(view), true)
}

/* ---------------- the database decides again ---------------- */
const sql = fs.readFileSync('supabase/schema.sql', 'utf8')
const lastFn = (name) => { const at = sql.lastIndexOf(`create or replace function public.${name}(`); return at < 0 ? '' : sql.slice(at, sql.indexOf('$$;', at)).replace(/\/\*[\s\S]*?\*\//g, '') }
const bulk = lastFn('set_swordfish_openings')
check('set_swordfish_openings is in the schema', bulk.length > 800, true)
check('...an Administrator with the trust account only', /current_user_role\(\) is distinct from 'Administrator' or not public\.has_capability\('finance\.view'\)/.test(bulk), true)
check('...it holds the report\'s total against what Raptor holds, before it opens',
  bulk.indexOf('if abs(v_paid - v_received) > 0.005 then') > 0 && bulk.indexOf('if abs(v_paid - v_received) > 0.005 then') < bulk.indexOf('perform public.set_swordfish_opening_taken('), true)
check('...and one account\'s refusal does not stop the rest', /exception when others then\s+outcome := 'held'; detail := sqlerrm;/.test(bulk), true)
const taken = lastFn('set_swordfish_opening_taken')
check('an account is refused where Swordfish took more interest than it has on it', /if p_interest_taken > v_interest_had \+ 0\.005 then\s+raise exception/.test(taken), true)
check('...or more fees, receipt fees included', /if p_fees_taken > v_fees_had \+ 0\.005 then\s+raise exception/.test(taken), true)
const cands = lastFn('swordfish_opening_candidates')
check('the preview is the Administrator\'s too', /where public\.current_user_role\(\) = 'Administrator' and public\.has_capability\('finance\.view'\)/.test(cands), true)

/* ---------------- the screen ---------------- */
const page = fs.readFileSync('src/pages/trust/SwordfishOpenings.tsx', 'utf8')
check('the screen refuses a different report by its headings', /missingHeadings\(rows\[0\]\)/.test(page), true)
check('...sends only what openingPayload gives it', /const rows = openingPayload\(plan\)/.test(page), true)
check('...and is an Administrator\'s', /currentUser\.role !== 'Administrator'/.test(page), true)

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
