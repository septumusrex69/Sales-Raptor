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
import { missingHeadings, openingSums, openingVerdict } from '../../src/lib/swordfishOpening.ts'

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

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
