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

const at = schema.lastIndexOf("('account_authorised_contacts', 'public.may_write_account(account_id)')")
const block = at < 0 ? '' : schema.slice(schema.lastIndexOf('do $do$', at), schema.indexOf('$do$;', at))
ok('the policies are created restrictive, for insert, update and delete',
  /as restrictive for insert/.test(block) && /as restrictive for update/.test(block) && /as restrictive for delete/.test(block))
const ASSIST = ['promises_to_pay', 'account_queries', 'account_contacts']
for (const t of ['account_authorised_contacts', 'account_judgments', 'account_directors', 'account_traces',
  'account_trace_items', 'account_documents', 'account_director_companies', ...ASSIST]) {
  ok(`${t} is in the list`, new RegExp(`\\('${t}',\\s+'public\\.may_write_account\\(`).test(block))
}
/* Three of them were loosened the same day: a collector may assist on any account (Stephan: "100% acceptable"). */
const as = schema.lastIndexOf("foreach t in array array['promises_to_pay', 'account_queries', 'account_contacts'] loop")
const assist = as < 0 ? '' : schema.slice(schema.lastIndexOf('do $do$', as), schema.indexOf('$do$;', as))
ok('promises, disputes and contacts ask the assist rule, still restrictive', as > at
  && /public\.may_assist_account\(account_id\) or public\.may_write_account\(account_id\)/.test(assist)
  && (assist.match(/as restrictive for (insert|update|delete)/g) ?? []).length === 3)
const af = schema.lastIndexOf('create or replace function public.may_assist_account(')
const afn = af < 0 ? '' : schema.slice(af, schema.indexOf('$$;', af))
ok('the assist rule is the collections side only: no sales, no Read Only, nobody Inactive',
  /'Pre-legal Agent'/.test(afn) && !/Sales|Read Only/.test(afn) && /is distinct from 'Inactive'/.test(afn))
const st = schema.lastIndexOf('create policy account_documents_not_sales on storage.objects as restrictive for select')
ok("a debtor's documents are not the sales team's to open", st >= 0 && /'Sales Representative', 'Sales Manager'/.test(schema.slice(st, st + 400)))

/* The SMS route: a login is not enough. Asserted on the order too -- the refusals come BEFORE the send. */
{
  const sms = fs.readFileSync(new URL('../../api/_lib/sms/send.ts', import.meta.url), 'utf8')
  const send = sms.indexOf('result = await sendSms(')
  const role = sms.indexOf("sender.role === 'Read Only'")
  const side = sms.indexOf('if (!collections.includes(sender.role)) {')
  ok('sms: Read Only and Inactive send nothing', role >= 0 && send >= 0 && role < send && /sender\.status === 'Inactive'/.test(sms))
  ok('sms: an account SMS is the collections side\'s -- any desk, any number (Stephan, 11 Dec)', side >= 0 && side < send && !/'Sales/.test(sms.slice(side - 300, side)))
}

if (failures.length) { console.log(`\n${failures.length} FAILED:\n`); for (const f of failures) console.log('  ✗ ' + f); process.exit(1) }
console.log(`${pass} passed, 0 failed`)
console.log(`
Ten kinds of record on a debtor's account are written only by somebody who may work the account or
load its client; the sales team cannot open a debtor's documents.`)
