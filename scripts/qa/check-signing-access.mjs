/**
 * A SIGNING REQUEST IS ITS SENDER'S, NOT EVERY LOGIN'S (11 Dec audit).
 *
 * The link is the signer's identity. While every login could read every request, every login could
 * sign anybody's document; and while every login could insert one, anybody could write a mandate and
 * sign it themselves, which rewrote a client's commission. Stephan: the person who sent it, their
 * team leader, and Administrators.
 *
 * schema.sql is append-only, so each policy is read at its LAST definition.
 *
 * Run: node scripts/qa/check-signing-access.mjs
 */
import fs from 'node:fs'

const schema = fs.readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8')
let pass = 0
const failures = []
const ok = (name, cond) => { if (cond) pass += 1; else failures.push(name) }

function lastPolicy(name) {
  const at = schema.lastIndexOf(`create policy ${name} on public.signing_requests`)
  if (at < 0) return ''
  return schema.slice(at, schema.indexOf(';', at)).replace(/\s+/g, ' ')
}
const read = lastPolicy('signing_requests_read')
const insert = lastPolicy('signing_requests_insert')
const update = lastPolicy('signing_requests_update')

for (const [name, p] of [['read', read], ['insert', insert], ['update', update]]) {
  ok(`${name}: the policy exists`, p.length > 0)
  ok(`${name}: it is not simply true`, p.length > 0 && !/using \(true\)|with check \(true\)/.test(p))
  ok(`${name}: it turns on who sent it`, /created_by = auth\.uid\(\)/.test(p))
}
ok('read: a liaison sees an answered mandate, never a live link', /mandate is not null and state <> 'sent' and current_user_role\(\) = 'Liaison'/.test(read))
ok('read: the desk the account is on', /a\.assigned_to = auth\.uid\(\)/.test(read))
ok('insert: Read Only sends nothing', /<> 'Read Only'/.test(insert))

const stamp = schema.lastIndexOf('create or replace function public.signing_request_stamp()')
ok('the sender is stamped by the database, not named by the browser',
  stamp >= 0 && /new\.created_by := auth\.uid\(\)/.test(schema.slice(stamp, stamp + 400))
  && schema.lastIndexOf('create trigger signing_request_stamp before insert on public.signing_requests') > stamp)

const revoke = schema.lastIndexOf('revoke execute on function public.signing_sign(text, text, text, text, text) from public, anon, authenticated')
const regrant = Math.max(
  schema.lastIndexOf('grant execute on function public.signing_sign(text, text, text, text, text)'),
  schema.lastIndexOf('grant execute on function public.signing_sign(text,text,text,text,text)'))
ok('the five-argument signing_sign is out of reach', revoke >= 0)
ok('...and nothing grants it back afterwards', revoke >= 0 && regrant < revoke)

/* Any of the sales team may send a mandate on any deal ("another rep should be able to assist"); only an
   Administrator re-mandates a client that has already signed one. */
const rules = schema.lastIndexOf('create or replace function public.signing_mandate_rules()')
const body = rules >= 0 ? schema.slice(rules, schema.indexOf('$$;', rules)) : ''
ok('a mandate to a client that has signed one is the Administrator\'s', /mandate_signed_at is not null/.test(body) && /only an Administrator sends it/.test(body))
ok('...checked before anything else lets the row through for a non-Administrator', body.indexOf("v_role = 'Administrator'") >= 0 && body.indexOf("v_role = 'Administrator'") < body.indexOf('mandate_signed_at'))
ok('...and the rule is on the table', schema.lastIndexOf('create trigger signing_mandate_rules before insert or update on public.signing_requests') > rules && rules >= 0)

if (failures.length) {
  console.log(`\n${failures.length} FAILED:\n`)
  for (const f of failures) console.log('  ✗ ' + f)
  process.exit(1)
}
console.log(`${pass} passed, 0 failed`)
console.log(`
A signing request is read by its sender, their team leader, an Administrator and the desk the
account is on; the database stamps the sender; and the old signing function nobody should reach
is out of reach.`)
