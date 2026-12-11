/**
 * WHO CHANGED WHAT ON AN ACCOUNT, IN WORDS (Stephan, 11 Dec).
 *
 * "you should just be on the record who made the specific changes" and "phone number changed from
 * 083 to this number". The database writes the record; recordChangeLine turns a row into the line
 * the account's timeline draws. Held here: the sentence itself, what is never a line (bookkeeping
 * columns, additions another entry already shows), and that the timeline and the page use it.
 *
 * Run: node --import ./scripts/qa/tsresolve.mjs scripts/qa/check-record-change-words.mjs
 */
import fs from 'node:fs'
import { recordChangeLine } from '../../src/lib/recordChangeWords.ts'

let pass = 0
const failures = []
function check(name, actual, expected) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected)
  if (a === b) { pass += 1; return }
  failures.push(`${name}\n    expected ${b}\n    got      ${a}`)
}
const row = (over) => ({ id: 7, at: '2026-12-11T09:00:00Z', by: 'Thandeka', tableName: 'account_contacts', op: 'update', changed: {}, ...over })

const number = recordChangeLine(row({ changed: { value: { from: '0831234567', to: '0829876543' }, updated_at: { from: 'a', to: 'b' } } }), 'mobile')
check('a changed number reads as the firm asked', number?.title, 'Mobile number changed from 0831234567 to 0829876543')
check('...with who', number?.by, 'Thandeka')
check('...and when, and an id the timeline can key on', [number?.at, number?.id], ['2026-12-11T09:00:00Z', 'change:7'])
check('an email address is called one', recordChangeLine(row({ changed: { value: { from: 'a@x.co.za', to: 'b@x.co.za' } } }), 'email')?.title,
  'Email address changed from a@x.co.za to b@x.co.za')
check('a kind nobody knows is still a contact detail', recordChangeLine(row({ changed: { value: { from: '1', to: '2' } } }), null)?.title,
  'Contact detail changed from 1 to 2')

check('bookkeeping alone is not a line', recordChangeLine(row({ changed: { updated_at: { from: 'a', to: 'b' }, verified_by_id: { from: null, to: 'x' } } })), null)
check('an emptied field says nothing, not null', recordChangeLine(row({ tableName: 'account_judgments', changed: { amount: { from: 5000, to: null } } }))?.title,
  'Amount changed from 5000 to nothing')
const several = recordChangeLine(row({ tableName: 'account_judgments', changed: { amount: { from: 1, to: 2 }, court: { from: 'A', to: 'B' } } }))
check('several fields sit under the record', [several?.title, several?.detail], ['Judgment changed', 'Amount changed from 1 to 2; Court changed from A to B'])

check('a removal is always a line', recordChangeLine(row({ op: 'delete', tableName: 'account_authorised_contacts', changed: { id: 'x', name: 'M Dlamini' } }))?.title,
  'Authorised contact removed — M Dlamini')
check('an authorised contact added is a line', recordChangeLine(row({ op: 'insert', tableName: 'account_authorised_contacts', changed: { name: 'M Dlamini' } }))?.title,
  'Authorised contact added — M Dlamini')
for (const t of ['promises_to_pay', 'account_queries', 'account_contacts', 'account_documents']) {
  check(`${t}: an addition is not said twice`, recordChangeLine(row({ op: 'insert', tableName: t, changed: { value: 'x' } })), null)
}
check('a table this does not know is not a line', recordChangeLine(row({ tableName: 'something_else', changed: { a: { from: 1, to: 2 } } })), null)

const timeline = fs.readFileSync(new URL('../../src/lib/accountTimeline.ts', import.meta.url), 'utf8')
const page = fs.readFileSync(new URL('../../src/pages/accounts/AccountDetail.tsx', import.meta.url), 'utf8')
check('the timeline draws them', /for \(const c of recordChanges\) \{\s*entries\.push\(/.test(timeline), true)
check('the account page reads them and hands them over', /fetchRecordChanges\(account\.id\)/.test(page) && /statusChanges, recordChanges\),/.test(page), true)

if (failures.length) {
  console.log(`\n${failures.length} FAILED:\n`)
  for (const f of failures) console.log('  ✗ ' + f + '\n')
  process.exit(1)
}
console.log(`${pass} passed, 0 failed`)
console.log(`
A change to an account's records reads as a sentence on its timeline -- "Mobile number changed from
0831234567 to 0829876543", with who and when. Removals are always shown; an addition only where no
other entry already says it; bookkeeping columns never.`)
