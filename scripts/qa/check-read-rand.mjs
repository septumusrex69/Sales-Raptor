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
import { readRand, sheetNumber } from '../../src/lib/money.ts'
import { readAmount } from '../../src/lib/broughtForward.ts'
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

/* ONE BOX: the screens that take money use AmountInput, which says what it read before anything is saved. */
const amountBox = fs.readFileSync('src/components/ui/AmountInput.tsx', 'utf8')
check('the amount box reads with readRand', /readRand\(value\)/.test(amountBox), true)
check('...and shows what it read', /= \{rand\(read\)\}/.test(amountBox), true)
check('...or says it is not an amount', /Not an amount\./.test(amountBox), true)
for (const f of [
  'src/pages/finance/RecordPaymentModal.tsx', 'src/components/accounts/SettlementPanel.tsx',
  'src/pages/finance/SplitReceiptModal.tsx', 'src/pages/business/BusinessDrawings.tsx',
  'src/pages/business/BusinessExpenses.tsx', 'src/pages/finance/FinanceSettings.tsx',
  'src/pages/people/CarriedOver.tsx', 'src/pages/people/PersonPay.tsx',
  'src/components/companies/ClientOwesPanel.tsx', 'src/pages/finance/RunDetail.tsx',
  'src/pages/trust/TrustPaymentsOut.tsx',
]) {
  const src = fs.readFileSync(f, 'utf8')
  check(`${f} takes its amount in the one box`, /<AmountInput /.test(src), true)
  check('...and never reads it with a bare Number()', /Number\((amount|instalment|total|basic)\)/.test(src), false)
}

/* A SHEET: only the decimal comma changes. Excel set to South Africa writes 1234,56, which arrived as 123 456. */
check('a decimal comma in a cell', sheetNumber('1234,56'), '1234.56')
check('...with points grouping', sheetNumber('R 1.234,56'), '1234.56')
check('a grouping comma is still grouping', sheetNumber('1,234'), '1234')
check('...beside a decimal point', sheetNumber('1,234.567'), '1234.567')
check('a negative keeps its sign', sheetNumber('-12,5'), '-12.5')
check('the brought-forward sheet reads it', readAmount('1 234,56'), 1234.56)
check('...and still reads what it always read', [readAmount('1,234.50'), readAmount('R 1 000'), readAmount('abc')], [1234.5, 1000, null])

/* A promise needs an amount that can be read, not merely something typed. */
const promised = { outcome: 'promised', dueOn: '2026-12-15', words: '', category: '' }
check('a promise of 1500,50 can be saved', outcomeReady({ ...promised, amount: '1500,50' }), true)
check('a promise of "abc" cannot', outcomeReady({ ...promised, amount: 'abc' }), false)
check('nor a promise of nought', outcomeReady({ ...promised, amount: '0' }), false)

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
