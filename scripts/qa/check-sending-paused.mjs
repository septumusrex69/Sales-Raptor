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
 *   4. the database: set only through set_sending_paused, Administrator only, guarded by a trigger.
 *
 * Source is read with comments stripped, because every one of these files explains the pause in prose
 * that names the very calls being looked for.
 */
import { readFileSync } from 'node:fs'
import { onlyToOwnDomain, sendingPaused, PAUSED_MESSAGE } from '../../api/_lib/sendingPaused.ts'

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

if (failures.length) {
  console.error(failures.join('\n'))
  console.error(`check-sending-paused: ${pass} passed, ${failures.length} failed`)
  process.exit(1)
}
console.log(`check-sending-paused: ${pass} passed, 0 failed`)
