/**
 * SENDING PAUSED (Raptor H22, S24 -- Stephan, 4 Dec): "Can we make it for now that it doesn't send out
 * any emails and messages as we are testing bringing the book over starting with 3 clients."
 *
 * One switch, `firm_settings.sending_paused_at`, read by api/_lib/sendingPaused.ts. What this holds:
 *
 *   1. the switch itself -- it FAILS CLOSED (a row that cannot be read is paused), and the one email it
 *      lets through is one whose every recipient is at the sender's own domain;
 *   2. every door out of the building asks it, BEFORE the thing that sends: sendAsUser before nodemailer,
 *      sendSms before Connect Mobile, the workflow runner before it claims a step, the marketing drain
 *      before it claims a row;
 *   3. the one exemption is the login code, and nothing else passes it;
 *   4. the database: set only through set_sending_paused, Administrator only, guarded by a trigger;
 *   5. the letter to nobody on the book (7 Dec): only the mail screen asks, only for a message matched to no
 *      record, and the database's answer is what decides -- failing closed.
 *
 * Source is read with comments stripped, because every one of these files explains the pause in prose
 * that names the very calls being looked for.
 */
import { readFileSync } from 'node:fs'
import { onlyToOwnDomain, onTheBook, recipientsOf, sendingPaused, PAUSED_MESSAGE, PAUSED_ON_THE_BOOK_MESSAGE } from '../../api/_lib/sendingPaused.ts'

let pass = 0
const failures = []
const check = (label, actual, expected) => {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a === e) { pass += 1; return }
  failures.push(`${label}\n    expected ${e}\n    got      ${a}`)
}
const ok = (label, actual) => check(label, actual, true)
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/^\s*--.*$/gm, '')

/* ---------- 1. the switch ---------- */

const fake = (answer) => ({
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => answer }) }) }),
})
check('a time on the row is paused', await sendingPaused(fake({ data: { sending_paused_at: '2026-12-04T08:38:45Z' }, error: null })), true)
check('null on the row is sending', await sendingPaused(fake({ data: { sending_paused_at: null }, error: null })), false)
check('FAILS CLOSED: a read error is paused', await sendingPaused(fake({ data: null, error: { message: 'boom' } })), true)
check('FAILS CLOSED: no row at all is paused', await sendingPaused(fake({ data: null, error: null })), true)
ok('the refusal says how to resume', /Settings → Data Import/.test(PAUSED_MESSAGE))

const own = 'stephan@bredellferreira.co.za'
check('to a colleague goes', onlyToOwnDomain(own, 'nicole@bredellferreira.co.za'), true)
check('...named, in angle brackets, any case', onlyToOwnDomain(own, 'Nicole <Nicole@BredellFerreira.co.za>'), true)
check('to a debtor does not', onlyToOwnDomain(own, 'debtor@gmail.com'), false)
check('a debtor in the cc does not', onlyToOwnDomain(own, 'nicole@bredellferreira.co.za', 'debtor@gmail.com'), false)
check('one debtor among colleagues does not', onlyToOwnDomain(own, 'a@bredellferreira.co.za; debtor@gmail.com'), false)
check('a look-alike domain does not', onlyToOwnDomain(own, 'x@bredellferreira.co.za.evil.com'), false)
check('a subdomain does not', onlyToOwnDomain(own, 'x@mail.bredellferreira.co.za'), false)
check('no recipient we can read does not', onlyToOwnDomain(own, ' , '), false)
check('a sender with no domain lets nothing through', onlyToOwnDomain('nobody', 'nobody'), false)

/* ---------- 2. every door asks, before it sends ---------- */

/** Presence first, then order: indexOf's -1 would make an order-only assertion pass once the guard is gone. */
const before = (label, src, guard, door) => {
  const g = src.indexOf(guard)
  const d = src.indexOf(door)
  ok(`${label}: asks whether sending is paused`, g >= 0)
  ok(`${label}: still has the thing that sends`, d >= 0)
  ok(`${label}: asks BEFORE it sends`, g >= 0 && d >= 0 && g < d)
}

const sendAsUser = code(read('../../api/_lib/email/sendAsUser.ts'))
before('sendAsUser', sendAsUser, 'await sendingPaused(admin)', 'nodemailer.createTransport(')
ok('sendAsUser: a refusal returns the pause message', /return \{ ok: false, error: PAUSED_MESSAGE \}/.test(sendAsUser))
ok('sendAsUser: the own-domain exception covers the cc too', /onlyToOwnDomain\(conn\.email as string, message\.to, message\.cc\)/.test(sendAsUser))

const sms = code(read('../../api/_lib/sms/connectMobile.ts'))
const smsBody = sms.slice(sms.indexOf('export async function sendSms('))
before('sendSms', smsBody, 'await sendingPaused()', 'fetch(')
ok('sendSms: refuses with an SmsError, which every caller treats as not sent', /throw new SmsError\(423, PAUSED_MESSAGE\)/.test(smsBody))

const step = code(read('../../api/_lib/workflow/step.ts'))
before('workflow step', step, 'await sendingPaused(admin)', ".update({ claimed_at: claimedAt.toISOString() })")
ok('workflow step: asks only once the step would have gone (after the plan)',
  step.indexOf('if (!plan.can)') >= 0 && step.indexOf('if (!plan.can)') < step.indexOf('await sendingPaused(admin)'))
const pausedBlock = step.slice(step.indexOf('await sendingPaused(admin)'), step.indexOf('await sendingPaused(admin)') + 400)
ok("workflow step: a paused step is recorded 'skipped' (no message, no fee), not left pending",
  /update\(\{ state: 'skipped', note \}\)/.test(pausedBlock) && /result: 'skipped'/.test(pausedBlock))

const marketing = code(read('../../api/_lib/marketing.ts'))
const drain = marketing.slice(marketing.indexOf('export async function drainMarketing('))
before('marketing drain', drain, 'await sendingPaused(admin)', "admin.rpc('marketing_claim")

/* ---------- 3. the login code is the only exemption ---------- */

const apiFiles = [
  'campaign/send.ts', 'debtorPortal.ts', 'portal.ts', 'email/welcome.ts', 'email/signedCopy.ts',
  'email/loginCode.ts', 'email/send.ts', 'workflow/step.ts',
]
const exempt = apiFiles.filter((f) => /evenWhilePaused/.test(code(read(`../../api/_lib/${f}`))))
check('only the login code may send while paused', exempt, ['email/loginCode.ts'])
ok('...and it does pass the exemption', /evenWhilePaused: true/.test(code(read('../../api/_lib/email/loginCode.ts'))))

/* ---------- 4. the database ---------- */

const schema = read('../../supabase/schema.sql')
const lastFn = (name) => {
  const at = schema.lastIndexOf(`create or replace function public.${name}(`)
  return at < 0 ? '' : schema.slice(at, schema.indexOf('$$;', schema.indexOf('$$', at) + 2) + 3)
}
const setFn = lastFn('set_sending_paused')
ok('set_sending_paused is in schema.sql', setFn.length > 0)
/* `<>` against a null role is null, and `if null` is false: somebody with no profile walked straight past
   it on staging's probe and only the foreign key on sending_paused_by stopped them. */
ok("set_sending_paused refuses with IS DISTINCT FROM, so a caller with no role is refused too",
  /current_user_role\(\) is distinct from 'Administrator'/.test(setFn))
ok('set_sending_paused opens the guard only for its own write', /set_config\('raptor\.sending_paused', 'on', true\)/.test(setFn)
  && /set_config\('raptor\.sending_paused', 'off', true\)/.test(setFn))
const guard = lastFn('protect_sending_paused')
ok('the guard keeps the stored value on any other write',
  /new\.sending_paused_at := old\.sending_paused_at/.test(guard) && /new\.sending_paused_by := old\.sending_paused_by/.test(guard))
ok('the guard is a trigger on firm_settings', /create or replace trigger protect_sending_paused\s+before update on public\.firm_settings/.test(schema))

/* ---------- 5. a letter to nobody on the book ---------- */

check('recipients are read bare, lower-cased, from to and cc',
  recipientsOf('Ryno <Ryno@Example.org>, b@example.org; ', 'c@example.org'), ['ryno@example.org', 'b@example.org', 'c@example.org'])
const book = (answer) => { const seen = []; return { seen, rpc: async (fn, args) => { seen.push([fn, args]); return answer } } }
const off = book({ data: false, error: null })
check('nobody on the book: goes', await onTheBook(off, 'a@example.org', 'B <b@example.org>'), false)
check('...and every recipient was asked about, the cc too',
  off.seen, [['address_on_the_book', { p_addresses: ['a@example.org', 'b@example.org'] }]])
check('somebody on the book: held', await onTheBook(book({ data: true, error: null }), 'a@example.org'), true)
check('FAILS CLOSED: the database will not answer', await onTheBook(book({ data: null, error: { message: 'boom' } }), 'a@example.org'), true)
check('FAILS CLOSED: an answer that is not a plain false', await onTheBook(book({ data: null, error: null }), 'a@example.org'), true)
const never = book({ data: false, error: null })
check('FAILS CLOSED: no recipient we can read', await onTheBook(never, ' , '), true)
check('...without asking the database at all', never.seen.length, 0)
ok('the refusal says who is still held', /client, a debtor or a\s+prospect/.test(PAUSED_ON_THE_BOOK_MESSAGE.replace(/\s+/g, ' ')))

const pausedAt = sendAsUser.indexOf('await sendingPaused(admin)')
const pausedIf = sendAsUser.slice(pausedAt, sendAsUser.indexOf('const signatureText'))
ok('sendAsUser: without the mail screen asking, a paused send is refused outright',
  /if \(!options\.byHandOffTheRecord\) return \{ ok: false, error: PAUSED_MESSAGE \}/.test(pausedIf))
ok('sendAsUser: and with it, the book decides',
  /if \(await onTheBook\(admin, message\.to, message\.cc\)\) return \{ ok: false, error: PAUSED_ON_THE_BOOK_MESSAGE \}/.test(pausedIf))
ok('sendAsUser: the outright refusal comes first',
  pausedIf.indexOf('!options.byHandOffTheRecord') >= 0 && pausedIf.indexOf('!options.byHandOffTheRecord') < pausedIf.indexOf('onTheBook('))

/* Exactly one caller may ask, and only on the browser's explicit true. */
const { readdirSync, statSync } = await import('node:fs')
const walk = (d) => readdirSync(d).flatMap((f) => { const q = `${d}/${f}`; return statSync(q).isDirectory() ? walk(q) : [q] })
const apiRoot = new URL('../../api', import.meta.url).pathname
const askers = walk(apiRoot).filter((f) => f.endsWith('.ts') && !f.endsWith('sendAsUser.ts'))
  .filter((f) => code(readFileSync(f, 'utf8')).includes('byHandOffTheRecord')).map((f) => f.slice(apiRoot.length))
check('only the mail screen\'s handler asks for it', askers, ['/_lib/email/send.ts'])
ok('...and only on an explicit true from the browser',
  /\{ byHandOffTheRecord: offTheRecord === true \}/.test(code(read('../../api/_lib/email/send.ts'))))

const srcRoot = new URL('../../src', import.meta.url).pathname
const sayers = walk(srcRoot).filter((f) => f.endsWith('.tsx') && !f.endsWith('ComposeEmailModal.tsx'))
  .filter((f) => /\boffTheRecord\b/.test(code(readFileSync(f, 'utf8')))).map((f) => f.slice(srcRoot.length))
check('only the mail screen says a message is off the record', sayers, ['/pages/mail/MailPage.tsx'])
const mail = code(read('../../src/pages/mail/MailPage.tsx'))
ok('a reply says so only when the mail is matched to nothing',
  /offTheRecord=\{!replying\.linkedAccountId && !replying\.linkedTo\}/.test(mail))
ok('a draft carried on from the Drafts list says only what it said when it was kept',
  /offTheRecord=\{draftOpen\.offTheRecord === true\}/.test(mail))
/* Stephan, 7 Dec: "Refresh is not working" -- the reply he reopened after refreshing came back from the Drafts
   list, which did not carry the mark, so it was refused exactly as before. */
ok('the composer keeps the mark on the draft', /\.\.\.\(offTheRecord \? \{ offTheRecord: true \} : \{\}\) \}\)/.test(code(read('../../src/components/ComposeEmailModal.tsx'))))
check('and it is said in four places: new mail, a forward, that reply, and a draft of one of them',
  (mail.match(/\boffTheRecord\b/g) ?? []).length, 5)

const bookFn = (() => {
  const at = schema.lastIndexOf('create or replace function public.address_on_the_book(')
  return at < 0 ? '' : schema.slice(at, schema.indexOf('$fn$;', at))
})()
ok('address_on_the_book is in schema.sql', bookFn.length > 0)
for (const [what, re] of [
  ["a debtor's captured address", /account_contacts c on c\.kind = 'email'/],
  ['a client', /join companies k on/], ["a client's people", /join contacts p on/],
  ['a portal user', /join client_portal_users u on/], ['a prospect', /join leads l on/],
  ["a debtor's practitioner", /practitioner_email/], ['a signer', /signer_email/], ['a campaign address', /join marketing_sends m on/],
]) ok(`the book knows ${what}`, re.test(bookFn))
ok('an empty list is on the book', /not exists \(select 1 from a\)/.test(bookFn))
ok('anything that is not one address is on the book', /addr !~ '\^\[\^@/.test(bookFn))
ok('a login cannot ask it; the server can',
  /revoke execute on function public\.address_on_the_book\(text\[\]\) from public, anon, authenticated;/.test(schema)
  && /grant execute on function public\.address_on_the_book\(text\[\]\) to service_role;/.test(schema))

if (failures.length) {
  console.error(failures.join('\n'))
  console.error(`check-sending-paused: ${pass} passed, ${failures.length} failed`)
  process.exit(1)
}
console.log(`check-sending-paused: ${pass} passed, 0 failed`)
