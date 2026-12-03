/**
 * A tier's upper limit is read the way the firm writes money, and one that is not an amount is refused
 * (Raptor H22, finance review 30 Nov).
 *
 * The label beside the box prints a decimal comma ("From R 100 000,01"), so a boundary is typed back
 * that way. Every comma used to be stripped as grouping: "25 000,00" became R2 500 000 and the scale
 * still saved. And a boundary that was not a number at all ("100k") became NaN, passed every
 * comparison in scheduleProblems, and was written to JSON as null -- "and above", mid-scale.
 *
 *   node --experimental-strip-types --import ./scripts/qa/tsresolve.mjs scripts/qa/check-commission-tiers.mjs
 */
import { amount, tiersToBands } from '../../src/lib/commissionTiers.ts'
import { scheduleProblems } from '../../src/lib/commission.ts'

let failed = 0
let passed = 0
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) passed++; else { failed++; console.log(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`) }
}

check('plain digits', amount('100000'), 100000)
check('spaces as grouping', amount('100 000'), 100000)
check('the non-breaking space the label prints', amount('100 000,01'), 100000.01)
check('a decimal comma is the cents, not grouping', amount('25 000,00'), 25000)
check('commas as grouping', amount('100,000'), 100000)
check('grouping commas with a decimal point', amount('1,000.50'), 1000.5)
check('grouping points with a decimal comma', amount('1.000,50'), 1000.5)
check('a leading R', amount('R 25 000'), 25000)
check('three decimals is not money', Number.isNaN(amount('25.000')), true)
check('letters are not an amount', Number.isNaN(amount('100k')), true)

const typed = [{ upTo: '25 000,00', rate: '25' }, { upTo: '', rate: '22.5' }]
check('the scale holds what was typed', tiersToBands(typed), [{ upTo: 25000, rate: 0.25 }, { upTo: null, rate: 0.225 }])
check('...and has nothing wrong with it', scheduleProblems(tiersToBands(typed)), [])

const junk = tiersToBands([{ upTo: '100k', rate: '25' }, { upTo: '', rate: '20' }])
check('a boundary that is not an amount is refused',
  scheduleProblems(junk).some((p) => p.includes('not an amount')), true)
/* What it would have been saved as: null, which the engine reads as "and above". */
check('...because JSON would write it as "and above"', JSON.parse(JSON.stringify(junk))[0].upTo, null)

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
