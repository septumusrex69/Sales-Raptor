#!/usr/bin/env node
/**
 * AN IMPORTED PTC IS PLACED BY ITS IMPORT DATE (S25, 10 Dec · Raptor H23).
 *
 * THE FIRM: "The PTC needs to be on the correct remittance depending on their import date", and of the export:
 * "On the all payment including balances there is a column for import date." A payment made to the client is
 * remitted in the cycle the firm was told of it. The import read only "Payment Date", the database stamped the
 * day of the import into Raptor, and every imported PTC sat on one remittance; nine paid before the cut-off and
 * captured after it were on none.
 *
 *   - captured_on is the export's import date, whatever the heading is called;
 *   - a PTC is Swordfish's or Raptor's by that date, a trust receipt still by its payment date;
 *   - a PTC with no import date keeps the day of this import AND IS REPORTED -- never silently.
 */
import { buildImportPlan, importDateHeading } from '../../src/lib/swordfishImport.ts'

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
const pay = (heading, date, amount, id, type, imported) => ({
  'Swordfish Reference': 'TST1001', 'Payment Date': date, 'Payment Amount': String(amount), 'Payment Type': type,
  'Payment Unique ID': id, ...(heading ? { [heading]: imported ?? '' } : {}),
})
const build = (heading, rows) => buildImportPlan(
  { accounts: [acct('TST1001')], payments: rows.map((r) => pay(heading, ...r)), actions: [], interest: [] },
  { ownerId: '00000000-0000-0000-0000-000000000001', now: new Date('2026-12-04T08:00:00Z'), settledThrough: '2026-09-10' })
const by = (plan, id) => plan.payments.find((p) => p.swordfish_payment_id === id)

for (const h of ['Import Date', 'Payment Import Date', 'import date', 'Imported Date', 'Date Imported', 'Import  Date'])
  check(`the heading "${h}" is found`, importDateHeading({ 'Payment Date': '', [h]: '' }), h)
check('a payment date is not an import date', importDateHeading({ 'Payment Date': '', 'Reversal Date': '' }), null)

const plan = build('Import Date', [
  ['2026-07-08', 380, 'A', 'Client Direct', '2026-10-15'],   // paid before the cut-off, captured after it
  ['2026-09-22', 62, 'B', 'Client Direct', '2026-09-22'],
  ['2026-08-04', 693, 'C', 'Client Direct', '2026-09-01'],   // paid and captured before it: Swordfish's
  ['2026-09-09', 100, 'D', 'EFT', '2026-09-11'],             // a TRUST receipt banked before the cut-off, captured after it
  ['2026-09-08', 100, 'H', 'EFT', '2026-09-09'],
  ['2026-09-15', 100, 'E', 'EFT', '2026-09-15'],
  ['2026-10-02', 50, 'F', 'Client Direct', '2026-09-30'],    // captured "before" it was paid: the payment date stands
])
check('a PTC carries its import date as the capture day', by(plan, 'A').captured_on, '2026-10-15')
check('...and still its own payment date', by(plan, 'A').received_at.slice(0, 10), '2026-07-08')
check('a PTC paid before the cut-off and captured after it is Raptor\'s to remit', by(plan, 'A').paid_over_in_swordfish, false)
check('...and waits for approval', by(plan, 'A').approved_at, null)
check('a PTC captured before the cut-off is Swordfish\'s', by(plan, 'C').paid_over_in_swordfish, true)
check('a PTC captured after it is Raptor\'s', by(plan, 'B').paid_over_in_swordfish, false)
check('a trust receipt is judged on its import date too (Stephan, 10 Dec)', by(plan, 'D').paid_over_in_swordfish, false)
check('...and carries it', by(plan, 'D').captured_on, '2026-09-11')
check('...one captured before the cut-off is Swordfish\'s', by(plan, 'H').paid_over_in_swordfish, true)
check('...one banked and captured after it is Raptor\'s', by(plan, 'E').paid_over_in_swordfish, false)
check('a capture day before the payment does not pull a PTC back over the line', by(plan, 'F').paid_over_in_swordfish, false)
check('nothing is reported when every PTC has its date', plan.problems.some((m) => /import date|captured/i.test(m)), false)

const none = build(null, [['2026-09-22', 62, 'B', 'Client Direct']])
check('with no column a PTC keeps the day of this import', by(none, 'B').captured_on, '2026-12-04')
check('...and the plan says the column is missing', none.problems.some((m) => /no import date column/.test(m)), true)
const blank = build('Import Date', [['2026-09-22', 62, 'B', 'Client Direct', ''], ['2026-09-23', 10, 'G', 'EFT', '']])
check('a PTC with the column empty is reported, by the column\'s own name',
  blank.problems.some((m) => /1 payments to the client have nothing in "Import Date"/.test(m)), true)
const trustOnly = build(null, [['2026-09-23', 10, 'G', 'EFT']])
check('a file with no PTC and no column is not a problem', trustOnly.problems.some((m) => /import date/.test(m)), false)
check('...and its trust receipt keeps its own payment date as the cycle day', by(trustOnly, 'G').captured_on, '2026-09-23')

/* THE DATABASE READS IT THE SAME WAY: an imported trust receipt that is Raptor's to remit runs on captured_on. */
import { readFileSync } from 'node:fs'
const sql = readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8')
const at = sql.lastIndexOf('create or replace function public.payment_cycle_day(')
const day = at < 0 ? '' : sql.slice(at, sql.indexOf('$$;', at)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')
check('payment_cycle_day: an imported trust receipt Raptor remits runs on its import date',
  /case when p\.source = 'swordfish' and not coalesce\(p\.paid_to_client, false\) and not coalesce\(p\.paid_over_in_swordfish, false\) and p\.captured_on is not null then greatest\(p\.captured_on, \(p\.received_at at time zone 'Africa\/Johannesburg'\)::date\) end/.test(day), true)
check('...ahead of the bank-day rule, which still stands for a receipt captured in Raptor',
  day.indexOf("p.source = 'swordfish'") > 0 && day.indexOf("p.source = 'swordfish'") < day.indexOf('public.ptc_cycle_on_capture()'), true)

for (const f of failures) console.log(`  FAIL  ${f}`)
console.log(`check-ptc-import-date: ${pass} passed, ${failures.length} failed`)
process.exit(failures.length ? 1 : 0)
