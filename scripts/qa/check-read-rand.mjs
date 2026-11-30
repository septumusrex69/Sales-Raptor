/**
 * A typed rand amount is read ONE way, and a decimal comma is the cents (Raptor H22, finance review 30 Nov).
 *
 * The firm types "1 500,00" (findPaymentAmount.ts says so; an iPad set to South Africa puts a comma on
 * the decimal keypad). Nine boxes deleted every comma as a thousands separator, so "1500,50" was
 * R150 050.00 -- on the payment capture box, where the row cannot be deleted afterwards.
 *
 * Held here: the rule itself, and that each box that records money asks it.
 *
 *   node --experimental-strip-types --import ./scripts/qa/tsresolve.mjs scripts/qa/check-read-rand.mjs
 */
import fs from 'node:fs'
import { readRand } from '../../src/lib/money.ts'
import { outcomeReady } from '../../src/lib/callOutcome.ts'

let failed = 0
let passed = 0
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) passed++; else { failed++; console.log(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`) }
}

/* The rule. */
check('a decimal comma is the cents', readRand('1500,50'), 1500.5)
check('the firm\'s own writing', readRand('R 1 500,00'), 1500)
check('...with the non-breaking space rand() prints', readRand('R 1 500.00'), 1500)
check('a bank app', readRand('1,500.00'), 1500)
check('points grouping, comma cents', readRand('1.500,00'), 1500)
check('plain', readRand('1500'), 1500)
check('one decimal', readRand('1500.5'), 1500.5)
check('a comma before three digits groups', readRand('12,345'), 12345)
check('millions', readRand('1,500,000.75'), 1500000.75)
check('nought is an amount', readRand('0'), 0)
check('a negative, as rand() prints it', readRand('-R 289.84'), -289.84)
check('a lone point before three digits is NOT guessed', readRand('1.500'), null)
check('badly grouped is refused', readRand('1,5000'), null)
check('letters are refused', readRand('100k'), null)
check('empty is not nought', readRand(''), null)
check('nothing at all', readRand(null), null)

/* Each box that records money asks it, and none strips commas for itself. */
const boxes = [
  'src/pages/finance/RecordPaymentModal.tsx',
  'src/components/accounts/SettlementPanel.tsx',
  'src/pages/business/BusinessExpenses.tsx',
  'src/pages/business/BusinessDrawings.tsx',
  'src/pages/finance/FinanceSettings.tsx',
  'src/pages/people/CarriedOver.tsx',
  'src/pages/people/PersonPay.tsx',
  'src/components/leads/SendMandateModal.tsx',
  'src/lib/commissionTiers.ts',
  'src/components/diary/DiaryWorkBar.tsx',
  'src/components/diary/CompleteDiaryModal.tsx',
  'src/pages/accounts/CallButton.tsx',
  'src/components/collections/RepaymentCalculator.tsx',
  'src/pages/finance/SplitReceiptModal.tsx',
]
const strips = /Number\([a-zA-Z.]+\.replace\(\/\[[^\]]*\]\/g, ''\)\)/
for (const f of boxes) {
  const src = fs.readFileSync(f, 'utf8')
  check(`${f} reads its amount with readRand`, /readRand\(/.test(src), true)
  check(`...and does not strip separators itself`, strips.test(src), false)
}

/* A promise needs an amount that can be read, not merely something typed. */
const promised = { outcome: 'promised', dueOn: '2026-12-15', words: '', category: '' }
check('a promise of 1500,50 can be saved', outcomeReady({ ...promised, amount: '1500,50' }), true)
check('a promise of "abc" cannot', outcomeReady({ ...promised, amount: 'abc' }), false)
check('nor a promise of nought', outcomeReady({ ...promised, amount: '0' }), false)

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
