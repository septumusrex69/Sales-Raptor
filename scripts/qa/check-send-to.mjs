/**
 * WHO AN ACCOUNT'S EMAIL GOES TO, CHOSEN OFF THE FILE (Raptor · Handover 22).
 *
 * Stephan, 3 Dec: "if you want to send a section 129 and there are multiple email addresses on the account ... can it
 * immediately ask you which email addresses you want to send this email, from all the stuff that's loaded on?" --
 * and, shown the design, "Put it in like this."
 *
 * What this holds:
 *  1. the rule (src/lib/sendTo.ts): live addresses only, the primary ticked and nobody else, an individual's named
 *     contact marked as not the debtor and never ticked by default, one warning worded once;
 *  2. the runner's half: a workflow email goes to the addresses chosen at the start that are STILL LIVE, else the
 *     primary -- and to all of them on ONE email, so one item 1(a) fee;
 *  3. the start endpoint keeps only live addresses on THIS account, and the runner reads the run's own row rather
 *     than trusting five selects to carry a new column;
 *  4. the email box offers the checklist to the DEBTOR only -- never on a forward or the settlement proposal to the
 *     client, where an empty client address would otherwise fall back to ticking the debtor.
 *
 * Run: node --import ./scripts/qa/tsresolve.mjs scripts/qa/check-send-to.mjs
 */
import { readFileSync } from 'node:fs'
import {
  defaultSendTo, emailRecipients, sendToOptions, thirdPartiesChosen, thirdPartyWarning, toLine,
} from '../../src/lib/sendTo.ts'

let pass = 0
const failures = []
const ok = (name, cond) => { if (cond) pass += 1; else failures.push(name) }
const eq = (name, got, want) => ok(`${name} (got ${JSON.stringify(got)})`, JSON.stringify(got) === JSON.stringify(want))
/* Comments out, so a sentence about a rule cannot pass for the rule. */
const stripped = (f) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

/* Invented addresses, like every fixture here: the repo is public. */
const c = (value, extra = {}) => ({ kind: 'email', value, isPrimary: false, retiredAt: null, ...extra })
const file = [
  c('alt@example.test', { label: 'the one he reads' }),
  { kind: 'mobile', value: '0820000000', isPrimary: true, retiredAt: null },
  c('primary@example.test', { isPrimary: true }),
  c('ALT@example.test'),
  c('old@example.test', { retiredAt: '2026-11-01' }),
  c('sister@example.test', { personName: 'Mary Smit', personRole: 'Sister' }),
]

/* ---------- 1. the rule ---------- */

const ind = sendToOptions(file, 'individual')
eq('every live email address once, the primary first', ind.map((o) => o.address),
  ['primary@example.test', 'alt@example.test', 'sister@example.test'])
ok('a retired address is never offered', !ind.some((o) => o.address === 'old@example.test'))
ok('a number is never offered as an email address', !ind.some((o) => o.address.startsWith('08')))
ok('the primary says it is the primary', ind[0].primary === true && ind.filter((o) => o.primary).length === 1)
ok('the caption somebody typed travels with the address', ind[1].label === 'the one he reads')
ok('on an individual, a named contact is NOT the debtor', ind[2].notDebtor === true && ind[2].role === 'Sister')
ok('...and the debtor\'s own addresses are', !ind[0].notDebtor && !ind[1].notDebtor)
const co = sendToOptions(file, 'company')
ok('on a company, the named people are the company\'s own -- not third parties', co.every((o) => !o.notDebtor))

eq('the primary is ticked and nobody else', defaultSendTo(ind), ['primary@example.test'])
eq('opened on a reply, the address replied to is ticked instead', defaultSendTo(ind, 'Alt@Example.test'), ['alt@example.test'])
const noPrimary = sendToOptions([c('sister@example.test', { personName: 'Mary' }), c('own@example.test')], 'individual')
eq('no primary on the file: the first of the DEBTOR\'s own, never somebody else\'s', defaultSendTo(noPrimary), ['own@example.test'])
ok('...and it is not called primary, because nobody said it was', noPrimary.every((o) => !o.primary))
eq('nothing on the file, nothing ticked', defaultSendTo([]), [])

eq('the warning is silent while only the debtor is ticked', thirdPartyWarning(ind, ['primary@example.test']), null)
ok('it names the third party and their role once ticked',
  /Mary Smit \(Sister\) is not the debtor/.test(thirdPartyWarning(ind, ['primary@example.test', 'SISTER@example.test']) ?? ''))
ok('...and says why', /POPIA/.test(thirdPartyWarning(ind, ['sister@example.test']) ?? ''))
eq('third parties are matched without regard to case', thirdPartiesChosen(ind, ['SISTER@EXAMPLE.TEST']).length, 1)

/* ---------- 2. the runner's half ---------- */

eq('nothing chosen: the primary alone, as every run before this', emailRecipients(file, null), ['primary@example.test'])
eq('...an empty choice is the same', emailRecipients(file, []), ['primary@example.test'])
eq('chosen: those addresses, in the file\'s order', emailRecipients(file, ['sister@example.test', 'primary@example.test']),
  ['primary@example.test', 'sister@example.test'])
eq('an address retired since the start is dropped, not written to again', emailRecipients(file, ['old@example.test', 'alt@example.test']),
  ['alt@example.test'])
eq('nothing chosen is still live: back to the primary', emailRecipients(file, ['old@example.test']), ['primary@example.test'])
eq('an address not on the file at all is never sent to', emailRecipients(file, ['stranger@example.test']), ['primary@example.test'])
eq('no email address on the account: nobody', emailRecipients([], ['a@example.test']), [])
eq('one To line for one email', toLine(['a@example.test', 'b@example.test']), 'a@example.test, b@example.test')

const step = stripped('api/_lib/workflow/step.ts')
ok('the runner sends to the chosen addresses, on one email', /to:\s*toLine\(emailTo\)/.test(step))
ok('...worked out by the shared rule, not a second copy of it', /emailRecipients\(/.test(step) && /from '\.\.\/\.\.\/\.\.\/src\/lib\/sendTo\.js'/.test(step))
ok('...read off the run\'s own row, not trusted to five selects', /from\('workflow_runs'\)\.select\('email_to'\)\.eq\('id', run\.id\)/.test(step))
ok('the note on the account names everybody it went to', /toLine\(emailTo\)\s*:\s*null/.test(step))
ok('the primary-only send is gone from the email path', !/to:\s*pickContact\(contacts, 'email'\)/.test(step))

/* ---------- 3. the start endpoint ---------- */

const start = stripped('api/_lib/workflow/start.ts')
ok('start takes the ticked addresses', /emailTo/.test(start))
ok('...checks them against the live addresses on THIS account', /from\('account_contacts'\)[\s\S]{0,120}\.eq\('account_id', accountId\)/.test(start)
  && /sendToOptions\(/.test(start))
ok('...refuses an address that is not one of them', /kept\.length !== wanted\.size/.test(start))
ok('...and stores what it kept on the run', /email_to:\s*chosenTo/.test(start))

const schema = readFileSync('supabase/schema.sql', 'utf8')
ok('the column is in the schema', /alter table public\.workflow_runs add column if not exists email_to text\[\]/.test(schema))

/* ---------- 4. the email box and the start press ---------- */

const detail = stripped('src/pages/accounts/AccountDetail.tsx')
ok('the account offers its addresses as a checklist', /sendTo=\{forwardOf \|\| composeToClient\s*\?\s*undefined\s*:\s*sendToOptions\(/.test(detail))
ok('...the settlement proposal to the client is marked as such', /setComposeToClient\(true\)\s*\n\s*setComposeTo\(client\?\.email/.test(detail))
ok('...and every new compose clears that mark', /function startCompose\(\) \{[\s\S]{0,120}setComposeToClient\(false\)/.test(detail))
ok('...and what is filed is who it went to, not who it opened to', /const to = sentTo \|\| composeTo/.test(detail))

const compose = stripped('src/components/ComposeEmailModal.tsx')
ok('opened to somebody not on the file, there is no list and the debtor is not ticked',
  /const listed = !!sendTo && sendTo\.length > 0 && toOnFile/.test(compose)
  && /useState<string\[\]>\(\(\) => \(listed && sendTo \? defaultSendTo\(sendTo, to\) : \[\]\)\)/.test(compose))
/* Stephan, 3 Dec: "there's already a CC function ... just keep one of them, just the CC is fine." */
ok('no second box under the list: anybody else goes on Cc', !/setExtra|Someone not on the file/.test(compose)
  && /setAddress\(toLine\(chosen\)\)/.test(compose))
ok('the To line is every address on it, checked each one', /const badTo = listed \? notAddresses\(address\) : \[\]/.test(compose))
ok('the Cc box no longer offers the file\'s addresses beside the checklist', /contextual=\{listed \? \[\] : recipients\}/.test(compose))

const emails = stripped('src/lib/accountEmails.ts')
ok('the filed copy keeps one address where the history reads one', /debtor_address: firstAddress\(input\.to\)/.test(emails))
ok('...and the note keeps them all', /sentEmailNote\(input\.to,/.test(emails))

const panel = stripped('src/components/collections/WorkflowRunPanel.tsx')
ok('the start press asks where there is a choice', /const asking = sendTo\.length > 1/.test(panel))
ok('...sends what was ticked', /startWorkflow\(session\.access_token, accountId, offer\.versionId, asking \? chosen : undefined\)/.test(panel))
ok('...and refuses to start with nobody ticked', /asking && chosen\.length === 0/.test(panel))

console.log(`\ncheck-send-to: ${pass} passed, ${failures.length} failed`)
for (const f of failures) console.log(`  ✗ ${f}`)
process.exit(failures.length ? 1 : 0)
