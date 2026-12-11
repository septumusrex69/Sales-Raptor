/**
 * AN ACCOUNT'S RECORDS ARE WRITTEN BY SOMEBODY WHO MAY WORK IT (11 Dec audit).
 *
 * Ten tables every login could write -- authorised contacts, judgments, directors, traces, contacts,
 * promises, disputes, documents -- now carry RESTRICTIVE policies for insert, update and delete that
 * ask may_write_account. Restrictive, so the older permissive policies cannot let a write round them.
 * schema.sql is append-only: the block is read at its LAST occurrence.
 *
 * Run: node scripts/qa/check-account-record-writers.mjs
 */
import fs from 'node:fs'
const schema = fs.readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8')
let pass = 0
const failures = []
const ok = (name, cond) => { if (cond) pass += 1; else failures.push(name) }

const fnAt = schema.lastIndexOf('create or replace function public.may_write_account(')
const fn = fnAt < 0 ? '' : schema.slice(fnAt, schema.indexOf('$$;', fnAt))
ok('may_write_account: may work it, or may load that client', /may_work_account\(p_account\)/.test(fn) && /may_load_accounts/.test(fn))

const at = schema.lastIndexOf("execute format('create policy %I on public.%I as restrictive for insert to authenticated with check (%s)'")
const block = at < 0 ? '' : schema.slice(schema.lastIndexOf('do $do$', at), schema.indexOf('$do$;', at))
ok('the policies are created restrictive, for insert, update and delete',
  /as restrictive for insert/.test(block) && /as restrictive for update/.test(block) && /as restrictive for delete/.test(block))
for (const t of ['account_authorised_contacts', 'account_judgments', 'account_directors', 'account_traces',
  'account_trace_items', 'account_contacts', 'promises_to_pay', 'account_queries', 'account_documents', 'account_director_companies']) {
  ok(`${t} is in the list`, new RegExp(`\\('${t}',\\s+'public\\.may_write_account\\(`).test(block))
  ok(`${t}: nothing drops its guard afterwards`,
    schema.indexOf(`drop policy if exists ${t}_worker_insert`, at) < 0 && schema.indexOf(`drop policy if exists "${t}_worker_insert"`, at) < 0)
}
const st = schema.lastIndexOf('create policy account_documents_not_sales on storage.objects as restrictive for select')
ok("a debtor's documents are not the sales team's to open", st >= 0 && /'Sales Representative', 'Sales Manager'/.test(schema.slice(st, st + 400)))

/* The SMS route: a login is not enough. Asserted on the order too -- the refusals come BEFORE the send. */
{
  const sms = fs.readFileSync(new URL('../../api/_lib/sms/send.ts', import.meta.url), 'utf8')
  const send = sms.indexOf('result = await sendSms(')
  const role = sms.indexOf("sender.role === 'Read Only'")
  const desk = sms.indexOf('if (!mayWork) {')
  const number = sms.indexOf('if (!onAccount) {')
  ok('sms: Read Only and Inactive send nothing', role >= 0 && send >= 0 && role < send && /sender\.status === 'Inactive'/.test(sms))
  ok('sms: an account SMS needs somebody who may work the account', desk >= 0 && desk < send)
  ok("sms: ...and a number that is one of the account's own contacts", number >= 0 && number < send && /toMsisdn\(String\(n\.value/.test(sms))
}

if (failures.length) { console.log(`\n${failures.length} FAILED:\n`); for (const f of failures) console.log('  ✗ ' + f); process.exit(1) }
console.log(`${pass} passed, 0 failed`)
console.log(`
Ten kinds of record on a debtor's account are written only by somebody who may work the account or
load its client; the sales team cannot open a debtor's documents.`)
