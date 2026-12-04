/**
 * ONE SWORDFISH PAYMENT IS IMPORTED ONCE, AND TWO THAT SHARE AN ID ARE BOTH KEPT (S24 · Raptor H22).
 *
 * THE FIRM, 4 Dec, the first real payments file: "account payments, row 0: ... duplicate key value violates unique
 * constraint account_payments_swordfish_id_idx" -- and the whole run came back out on its first payment. The export
 * carried one "Payment Unique ID" on more than one line. The plan now settles it line by line and says what it did:
 *   1. the same payment written twice (same id, account, date, amount) is imported once;
 *   2. the same id on lines that DIFFER keeps every line as a payment -- money is never dropped on a guess -- and
 *      only the first keeps the id;
 *   3. no two planned payments share an id, so the database's unique index cannot refuse the run;
 *   4. an account with several payments (different ids, even the same day and amount) keeps them all;
 *   5. both cases are reported as problems, with the account, date and amount.
 *
 * Seen failing with the rule taken out (two rows with id P-1 are planned, which is the firm's error).
 *
 * Run: node --import ./scripts/qa/tsresolve.mjs scripts/qa/check-import-duplicate-payments.mjs
 */
import { buildImportPlan } from '../../src/lib/swordfishImport.ts'

let pass = 0
const failures = []
const check = (name, actual, expected) => {
  const a = JSON.stringify(actual); const b = JSON.stringify(expected)
  if (a === b) { pass += 1; return }
  failures.push(`${name}\n    expected ${b}\n    got      ${a}`)
}
const acct = (ref) => ({
  'Client': 'Probe Trading', 'Client Prefix': 'TST', 'Swordfish Reference': ref,
  'Capital on Default': '10000', 'Surname': 'Debtor', 'Load Date': '2024-05-06', 'Current Interest Rate': '0', 'Commission Rate': '25',
})
const pay = (ref, date, amount, id, extra = {}) => ({
  'Swordfish Reference': ref, 'Payment Date': date, 'Payment Amount': String(amount), 'Payment Type': 'EFT', 'Payment Unique ID': id, ...extra,
})
const plan = buildImportPlan({
  accounts: [acct('TST1001'), acct('TST1002')],
  payments: [
    pay('TST1001', '2026-03-02', 230.70, 'P-1'),
    pay('TST1001', '2026-03-02', 230.70, 'P-1'),          // the same payment, written twice
    pay('TST1001', '2026-04-02', 500, 'P-2'),
    pay('TST1001', '2026-04-02', 500, 'P-3'),             // a second payment, same day and amount, its own id
    pay('TST1002', '2026-05-05', 100, 'P-4'),
    pay('TST1002', '2026-06-05', 150, 'P-4'),             // the same id on a different payment
    pay('TST1001', '2026-07-01', 75, ''),                 // the older export: no id at all
    pay('TST1001', '2026-07-01', 75, ''),
  ],
  actions: [], interest: [],
}, { ownerId: '00000000-0000-0000-0000-000000000001', now: new Date('2026-12-04T08:00:00Z') })

const of = (ref) => {
  const id = plan.debtorAccounts.find((a) => a.swordfish_reference === ref)?.id
  return plan.payments.filter((p) => p.account_id === id)
}
check('the same payment written twice is imported once', of('TST1001').filter((p) => p.amount === 230.7).length, 1)
check('two payments on one account, same day and amount, with their own ids are both kept', of('TST1001').filter((p) => p.amount === 500).length, 2)
check('lines with no id are never taken for each other', of('TST1001').filter((p) => p.amount === 75).length, 2)
check('the same id on lines that differ keeps both payments', of('TST1002').map((p) => p.amount), [100, 150])
check('...and only the first keeps the id', of('TST1002').map((p) => p.swordfish_payment_id), ['P-4', null])
const ids = plan.payments.map((p) => p.swordfish_payment_id).filter(Boolean)
check('no two planned payments share an id (the unique index cannot refuse the run)', new Set(ids).size, ids.length)
check('every other line is planned', plan.payments.length, 7)
const said = plan.problems.join('\n')
check('the payment written twice is reported, with its account, date and amount',
  /1 payment lines are the same Swordfish payment written twice[\s\S]*TST1001 2026-03-02 R230\.70/.test(said), true)
check('...and so is the shared id', /1 payment lines carry a Payment Unique ID[\s\S]*TST1002 2026-06-05 R150\.00 \(id P-4\)/.test(said), true)
const clean = buildImportPlan({ accounts: [acct('TST1001')], payments: [pay('TST1001', '2026-03-02', 10, 'A'), pay('TST1001', '2026-03-03', 10, 'B')], actions: [], interest: [] },
  { ownerId: '00000000-0000-0000-0000-000000000001', now: new Date('2026-12-04T08:00:00Z') })
check('a clean file says nothing about duplicates', clean.problems.some((p) => /written twice|Payment Unique ID/.test(p)), false)

if (failures.length) {
  console.error(failures.join('\n'))
  console.error(`check-import-duplicate-payments: ${pass} passed, ${failures.length} failed`)
  process.exit(1)
}
console.log(`check-import-duplicate-payments: ${pass} passed, 0 failed`)
