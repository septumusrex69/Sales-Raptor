/**
 * WHO MAY DO WHAT, THE PARTS THE CODE REVIEW FOUND OPEN (Raptor H22, 3 Dec).
 *
 *   1. The workflow's own levers -- exit, hold, resume, stop on close, the bureau task -- run with the owner's
 *      rights and check nobody. They were granted to signed-out callers. They are called by triggers and by other
 *      owner-rights functions only, so no login may execute them, and nothing in the app may come to rely on one.
 *   2. Deactivating a person locks them out: the sign-in is banned and the sessions ended by a trigger on the
 *      status, and current_user_role() / has_capability() answer nothing for a deactivated profile.
 *   3. Every router looks its route up with hasOwnProperty, so `?action=constructor` is a 404 and not a hang.
 *   4. Every directive of the content policy header ends in a semicolon (style-src had been swallowed by script-src).
 *
 * Run: node scripts/qa/check-access-locks.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'

let pass = 0
const failures = []
const ok = (name, cond, detail = '') => { if (cond) pass += 1; else failures.push(`${name}${detail ? `\n    ${detail}` : ''}`) }
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')
const bare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ')

const sql = read('supabase/schema.sql')
/* schema.sql is append-only: the LAST definition is the live one, and the bare name also appears in grants. */
const lastDef = (name) => {
  const re = new RegExp(`create or replace function public\\.${name}\\(`, 'gi')
  let at = -1; let m
  while ((m = re.exec(sql))) at = m.index
  if (at < 0) return ''
  const open = sql.slice(at).match(/as\s+(\$[a-z_]*\$)/i)
  if (!open) return ''
  const from = at + sql.slice(at).indexOf(open[1]) + open[1].length
  return bare(sql.slice(at, from + sql.slice(from).indexOf(open[1])))
}

/* ---------- 1 ---------- */
const INTERNAL = {
  workflow_exit_account: 'uuid, text, text',
  workflow_hold_account: 'uuid, text, text, uuid',
  workflow_resume_account: 'uuid, text, text',
  stop_workflows_on_close: 'uuid, text',
  bureau_removal_task: 'uuid, text, text',
}
const walk = (dir) => readdirSync(new URL(`../../${dir}`, import.meta.url)).flatMap((f) => {
  const p = `${dir}/${f}`
  return statSync(new URL(`../../${p}`, import.meta.url)).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : []
})
const app = [...walk('src'), ...walk('api')].map((p) => [p, read(p)])
for (const [name, args] of Object.entries(INTERNAL)) {
  const revoke = `revoke execute on function public.${name}(${args}) from public, anon, authenticated;`
  const at = sql.lastIndexOf(revoke)
  ok(`${name} is revoked from every login`, at >= 0)
  /* ...and nothing later hands it back. */
  ok(`${name} is not granted again afterwards`,
    at >= 0 && !new RegExp(`grant[^;]*function public\\.${name}\\(`, 'i').test(sql.slice(at)))
  const callers = app.filter(([, t]) => new RegExp(`rpc\\(\\s*['"\`]${name}['"\`]`).test(t)).map(([p]) => p)
  ok(`nothing in the app calls ${name}`, callers.length === 0, callers.join(', '))
}

/* ---------- 2 ---------- */
const lock = lastDef('profile_status_locks_sign_in')
ok('there is a lock on the status', lock.length > 0)
ok('...which bans the sign-in', /update auth\.users set banned_until = now\(\) \+ interval '100 years' where id = new\.id/.test(lock))
ok('...ends the sessions', /delete from auth\.sessions where user_id = new\.id/.test(lock))
ok('...and lifts the ban when the person is made active again', /new\.status = 'Active'[\s\S]*banned_until = null/.test(lock))
ok('...it runs with the owner\'s rights, or it could not reach the auth tables', /security definer/i.test(lock))
ok('the trigger is on the status', /create trigger profile_status_locks_sign_in\s+after update of status on public\.profiles\s+for each row execute function public\.profile_status_locks_sign_in\(\)/.test(sql))
const role = lastDef('current_user_role')
ok('a deactivated person has no role', /from public\.profiles where id = auth\.uid\(\) and status is distinct from 'Inactive'/.test(role), role.slice(-200))
const cap = lastDef('has_capability')
ok('a deactivated person holds no permission', /p\.id = auth\.uid\(\)\s+and p\.status is distinct from 'Inactive'/.test(cap))
ok('...and a revoke still beats everything', /and not \(p_capability = any\(coalesce\(p\.revokes/.test(cap))

/* ---------- 2b: an account is not deleted by whoever asks (the delete cascades to its whole record) ---------- */
const lastPolicy = (name, table) => {
  const re = new RegExp(`(create policy ${name} on public\\.${table}[^;]*;|drop policy if exists ${name} on public\\.${table};)`, 'gi')
  let last = ''; let m
  while ((m = re.exec(sql))) last = m[1]
  return last.replace(/\s+/g, ' ')
}
const del = lastPolicy('debtor_accounts_delete', 'debtor_accounts')
ok('deleting an account asks who and whether anything has happened',
  /for delete to authenticated using \(public\.may_load_accounts\(company_id\) and public\.account_nothing_happened\(id\)\)/.test(del), del)
const nothing = lastDef('account_nothing_happened')
for (const t of ['account_payments', 'promises_to_pay', 'account_documents', 'payover_run_lines', 'trust_creditor_entries']) {
  ok(`...and ${t} counts as something having happened`, new RegExp(`not exists \\(select 1 from public\\.${t} where account_id = p_account\\)`).test(nothing))
}
ok('...read with the owner\'s rights, or somebody without finance counts no payments', /security definer/i.test(nothing))
for (const [name, table] of [['promises_write', 'promises_to_pay'], ['account_queries_write', 'account_queries'], ['workflow_run_holds_write', 'workflow_run_holds']]) {
  ok(`${table} has no all-commands rule left`, lastPolicy(name, table).startsWith('drop policy'), lastPolicy(name, table))
}
/* ...except the import taking back what it brought: an Administrator, and only rows whose source is the import's. */
const after = sql.slice(sql.lastIndexOf('drop policy if exists promises_write'))
const dels = [...after.matchAll(/create policy ([a-z_]+) on public\.(promises_to_pay|account_queries|account_notes) for (delete|all)[^;]*;/gi)]
ok('the only deletes on promises, disputes and notes are the import\'s own rows',
  dels.length === 2 && dels.every((m) => /using \(source = 'swordfish' and public\.current_user_role\(\) = 'Administrator'\)/.test(m[0].replace(/\s+/g, ' '))),
  dels.map((m) => m[1]).join(', '))
ok('...and no dispute is deleted at all', !dels.some((m) => m[2] === 'account_queries'))
const discard = read('src/lib/handoverDiscard.ts')
ok('the discard counts what actually went', /\.delete\(\)\.in\('id', ids\)\.select\('id'\)/.test(discard) && /const left = ids\.length - \(gone\?\.length \?\? 0\)/.test(discard))

/* ---------- 2c: the figures on an account are not typed by a login ---------- */
const guard = lastDef('debtor_accounts_money_guard')
ok('there is a guard on an account\'s figures', guard.length > 0)
ok('...it stands aside only for the owner (the engine, the closing functions, the import)',
  /if current_user not in \('authenticated', 'anon'\) then\s+return new;/.test(guard))
for (const c of ['company_id', 'case_number', 'capital_handed_over', 'capital_outstanding', 'in_duplum_ceiling', 'commission_rate',
  'interest_rate_annual', 'interest_from', 'default_date', 'opening_capital', 'handover_balance', 'swordfish_interest_taken',
  'swordfish_costs_taken', 'swordfish_receipt_fees', 'ended_as', 'ended_on', 'is_test_account', 'source', 'import_batch_id']) {
  ok(`...and holds ${c}`, new RegExp(`new\\.${c} is distinct from old\\.${c}`).test(guard))
}
ok('...it raises rather than reverting, so a refused change never reads as saved', /raise exception[\s\S]*errcode = '42501'/.test(guard) && !/new\.[a-z_]+ := old\./.test(guard))
ok('...and it is on every update', /create trigger debtor_accounts_money_guard\s+before update on public\.debtor_accounts\s+for each row execute function public\.debtor_accounts_money_guard\(\)/.test(sql))
/* The guard assumes the browser never writes these. If a screen starts to, it must go through an owner-rights
   function instead -- found here, not by a collector on a Monday. */
const GUARDED = /\b(company_id|case_number|capital_handed_over|capital_outstanding|in_duplum_ceiling|commission_rate|interest_rate_annual|interest_from|default_date|ended_as|ended_on|ended_at|is_test_account|import_batch_id)\s*:/
const writers = []
for (const [p, t] of app) {
  if (!p.startsWith('src/')) continue
  const re = /from\('debtor_accounts'\)\s*\.update\(\{([\s\S]*?)\}\)/g
  let m
  while ((m = re.exec(t))) if (GUARDED.test(m[1].replace(/\/\*[\s\S]*?\*\//g, ''))) writers.push(p)
}
ok('no screen writes a guarded figure', writers.length === 0, writers.join(', '))

/* ---------- 2d: a run and its steps are written by the runner, not by a login ---------- */
for (const t of ['workflow_runs', 'workflow_run_steps']) {
  const at = sql.lastIndexOf(`drop policy if exists ${t}_write on public.${t};`)
  ok(`${t} has no write rule for a login`, at >= 0
    && !new RegExp(`create policy [a-z_]+ on public\\.${t}\\s+for (all|insert|update|delete)`, 'i').test(sql.slice(at)))
  const writes = app.filter(([p, t2]) => p.startsWith('src/')
    && new RegExp(`from\\('${t}'\\)[\\s\\S]{0,200}?\\.(insert|update|upsert|delete)\\(`).test(t2)).map(([p]) => p)
  ok(`...and no screen writes ${t}`, writes.length === 0, writes.join(', '))
}

/* ---------- 2e: one pass sends a step -- it is claimed, in one update, before anything leaves ---------- */
const step = read('api/_lib/workflow/step.ts').replace(/\/\*[\s\S]*?\*\//g, ' ')
const claimAt = step.indexOf(".update({ claimed_at: claimedAt.toISOString() })")
const smsAt = step.indexOf('await sendSms(')
const mailAt = step.indexOf('await sendAsUser(')
ok('the runner claims a step', claimAt >= 0)
ok('...and the runner still sends by SMS and by email', smsAt >= 0 && mailAt >= 0)
ok('...the claim comes before either send', claimAt >= 0 && smsAt > claimAt && mailAt > claimAt)
const claim = claimAt >= 0 ? step.slice(claimAt, claimAt + 900) : ''
ok('...only a step still waiting can be claimed', /\.eq\('id', step\.id\)\.in\('state', \['pending', 'held'\]\)/.test(claim))
ok('...and only where no live claim stands', /\.or\(`claimed_at\.is\.null,claimed_at\.lt\.\$\{stale\}`\)/.test(claim))
ok('...the database says who got it', /\.select\('id'\)/.test(claim))
ok('...and whoever did not stands down without sending',
  /if \(\(mine \?\? \[\]\)\.length === 0\) \{\s+return \{ result: 'stillHeld'/.test(claim))
ok('...a claim that errored sends nothing either', /if \(claimError\) \{[\s\S]*?return \{ result: 'stillHeld'/.test(claim))
const minutes = Number(step.match(/export const CLAIM_MINUTES = (\d+)/)?.[1] ?? 0)
const maxDuration = Object.values(JSON.parse(read('vercel.json')).functions)[0].maxDuration
ok('a claim outlasts the longest a function can live', minutes * 60 > maxDuration, `${minutes} min against ${maxDuration} s`)
ok('the column is in the schema', /alter table public\.workflow_run_steps add column if not exists claimed_at timestamptz;/.test(sql))

/* ---------- 2f: a frozen account's workflows are paused, whoever froze it ---------- */
/* The firm (3 Dec): "if an account is frozen, it's also on hold ... the workflows." Read off the
   LAST definition, since schema.sql is a log. */
const fzAt = sql.lastIndexOf('create or replace function public.freeze_pauses_workflows(')
const fz = fzAt >= 0 ? sql.slice(fzAt, sql.indexOf('end $$;', fzAt)) : ''
ok('a freeze pauses the workflows', fzAt >= 0)
ok('...with owner rights, since a collector may freeze and may not write a run', /security definer/.test(fz))
ok('...a hold is opened for each running sequence', /insert into public\.workflow_run_holds[\s\S]*?'frozen'[\s\S]*?r\.state = 'running'/.test(fz))
ok('...and the run is set held', /update public\.workflow_runs r set state = 'held'/.test(fz))
const endAt = fz.indexOf("ended_reason = coalesce(h.ended_reason, 'No longer frozen')")
const goAt = fz.indexOf("update public.workflow_runs r set state = 'running'")
ok('...an unfreeze closes the hold and then lets the run go', endAt >= 0 && goAt > endAt)
ok('...only where nothing else still holds it', /state = 'running'[\s\S]*?not exists \(select 1 from public\.workflow_run_holds h[\s\S]*?h\.ended_on is null\)/.test(fz.slice(Math.max(goAt, 0))))
ok('...and a hold the firm also placed keeps it paused', /if new\.hold_reason is not null then[\s\S]*?set cause = 'on_hold'/.test(fz))
ok('the trigger is on the status', /create trigger freeze_pauses_workflows\s+after update of status on public\.debtor_accounts/.test(sql.slice(Math.max(fzAt, 0))))
ok('the hold table allows the cause', /check \(cause in \('promise', 'dispute', 'on_hold', 'settlement', 'frozen'\)\);/.test(sql.slice(Math.max(fzAt - 3000, 0))))
ok('nobody can call it directly', /revoke execute on function public\.freeze_pauses_workflows\(\) from public, anon, authenticated;/.test(sql))
const startTs = read('api/_lib/workflow/start.ts').replace(/\/\*[\s\S]*?\*\//g, ' ')
const refuseAt = startTs.indexOf("book === 'on_hold'")
const createAt = startTs.indexOf("from('workflow_runs')")
ok('nothing is started on a frozen or on-hold account', refuseAt >= 0 && /select\('id, status, book'\)/.test(startTs))
ok('...refused before a run is written', refuseAt >= 0 && createAt > refuseAt && /res\.status\(409\)/.test(startTs.slice(refuseAt, refuseAt + 200)))

/* ---------- 2g: a signature is the signer's, and a client's commission and bank are finance's ---------- */
const lastFn = (name) => {
  const at = sql.lastIndexOf(`create or replace function public.${name}(`)
  return at >= 0 ? sql.slice(at, sql.indexOf('end $$;', at)) : ''
}
const sg = lastFn('signing_request_guard')
ok('a signing request is guarded', sg.length > 0)
ok('...only a login is stopped, so the signer still signs', /if current_user not in \('authenticated', 'anon'\) then\s+return new;/.test(sg))
ok('...a login cannot insert one already signed', /tg_op = 'INSERT'[\s\S]*?new\.state is distinct from 'sent'[\s\S]*?new\.signature_png is not null[\s\S]*?raise exception/.test(sg))
ok('...an answered document is a record', /if old\.state is distinct from 'sent' then\s+raise exception/.test(sg))
ok('...a sent one changes only in the four the sender attaches', /v_open constant text\[\] := array\['lead_id', 'deal_id', 'mandate', 'filled'\];/.test(sg)
  && /\(to_jsonb\(new\) - v_open\) is distinct from \(to_jsonb\(old\) - v_open\)[\s\S]*?raise exception/.test(sg))
ok('...and those once', /old\.mandate is not null or old\.lead_id is not null or old\.deal_id is not null then\s+raise exception/.test(sg))
ok('the guard fires before the mandate is applied',
  /create trigger aa_signing_request_guard\s+before insert or update on public\.signing_requests/.test(sql)
  && 'aa_signing_request_guard' < 'mandate_on_signed')
const sends = app.filter(([p, t2]) => p.startsWith('src/')
  && /from\('signing_requests'\)\s*\.update\(/.test(t2)).map(([p]) => p)
ok('one screen updates a signing request, and it is the mandate being attached',
  sends.length === 1 && sends[0] === 'src/components/leads/SendMandateModal.tsx', sends.join(', '))
ok('...with exactly the four', /\.update\(\{ lead_id: leadId, deal_id: dealId, mandate: terms, filled: prefill \}\)/.test(read('src/components/leads/SendMandateModal.tsx')))
const cg = lastFn('companies_money_guard')
ok("a client's money columns are guarded", cg.length > 0)
for (const c of ['commission_rate', 'commission_bands', 'commission_tiers', 'banking_details', 'bank_account_holder',
  'bank_name', 'bank_branch_code', 'bank_account_number']) {
  ok(`...${c}`, cg.includes(`new.${c} is distinct from old.${c}`))
}
ok('...and the tick is the one the commission card asks for', /not public\.has_capability\('finance\.view'\) then\s+raise exception/.test(cg)
  && /const mayEdit = canViewFinance\(currentUser\)/.test(read('src/components/companies/CommissionCard.tsx')))
ok('...on every update', /create trigger companies_money_guard\s+before update on public\.companies/.test(sql))

/* ---------- 2h: a client is deleted by an administrator (Stephan, 3 Dec) ---------- */
const cdAt = sql.lastIndexOf('create policy companies_delete on public.companies')
ok('only an administrator deletes a client', cdAt >= 0
  && /for delete using \(public\.current_user_role\(\) = 'Administrator'\);/.test(sql.slice(cdAt, cdAt + 200)))
ok('...and the screen offers it to nobody else',
  /\{isAdmin && <RecordMoreAction icon=\{Trash2\} label="Delete" danger/.test(read('src/pages/companies/CompanyDetail.tsx')))

/* ---------- 3 ---------- */
for (const r of ['email', 'workflow', 'sms', 'buzzbox']) {
  const t = read(`api/${r}/[action].ts`)
  ok(`the ${r} router looks its route up safely`, /Object\.prototype\.hasOwnProperty\.call\(ROUTES, action\) \? ROUTES\[action\] : undefined/.test(t)
    && !/=\s*ROUTES\[action\]\s*$/m.test(t))
}

/* ---------- 4 ---------- */
const csp = JSON.parse(read('vercel.json')).headers.flatMap((h) => h.headers)
  .find((h) => h.key.startsWith('Content-Security-Policy'))?.value ?? ''
const directives = csp.split(';').map((d) => d.trim()).filter(Boolean)
ok('the content policy is there', directives.length >= 8, `${directives.length} directives`)
const NAMES = /(?:^|\s)(default-src|script-src|style-src|img-src|connect-src|font-src|frame-src|worker-src|object-src|base-uri|frame-ancestors)(?=\s|$)/g
const doubled = directives.filter((d) => (d.match(NAMES) ?? []).length !== 1)
ok('each directive stands alone', doubled.length === 0, doubled.join(' | '))

if (failures.length) {
  console.error(`check-access-locks: ${failures.length} FAILED, ${pass} passed\n`)
  for (const f of failures) console.error(`  ✗ ${f}`)
  process.exit(1)
}
console.log(`check-access-locks: ${pass} passed, 0 failed`)
