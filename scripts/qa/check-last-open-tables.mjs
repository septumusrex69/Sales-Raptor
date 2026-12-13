/**
 * THE LAST TABLES ANY LOGIN COULD WRITE TO (Raptor H22, the security audit).
 *
 * debtor_accounts, diary_entries, account_notes and account_emails let in anybody signed in, and
 * handover_drafts let anybody change or delete anybody's draft. The rule is the firm's: the
 * collections side changes anything on any account, sales read. Each table carries a RESTRICTIVE
 * policy saying so, and nothing later in the file takes it off.
 *
 * Run: node scripts/qa/check-last-open-tables.mjs
 */
import fs from 'node:fs'
const schema = fs.readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8')
let pass = 0
const failures = []
const ok = (name, cond) => { if (cond) pass += 1; else failures.push(name) }
const roles = (text) => [...text.matchAll(/'([A-Z][A-Za-z -]+)'/g)].map((m) => m[1]).sort().join('|')
const last = (name) => {
  const at = schema.lastIndexOf(`create or replace function public.${name}(`)
  return at < 0 ? '' : schema.slice(at, schema.indexOf('$$;', at))
}

const works = last('works_accounts')
const assist = last('may_assist_account')
const list = (fn) => (fn.match(/role in \(([^)]*)\)/) ?? [])[1] ?? ''
ok('works_accounts exists', works.length > 0)
ok('...names exactly the roles may_assist_account does', list(works).length > 0 && roles(list(works)) === roles(list(assist)))
ok('...no sales, no Read Only', !/Sales|Read Only/.test(list(works)))
ok('...an Inactive profile is nobody', /me\.status is distinct from 'Inactive'/.test(works))
ok('...it asks about the CALLER', /me\.id = auth\.uid\(\)/.test(works))
ok('...and anon cannot run it', /revoke execute on function public\.works_accounts\(\) from public, anon;/.test(schema))

const at = schema.lastIndexOf("foreach t in array array['debtor_accounts', 'diary_entries', 'account_notes', 'account_emails'] loop")
ok('the policy block is there', at >= 0)
const block = at < 0 ? '' : schema.slice(at, schema.indexOf('$do$;', at))
ok('...an account is changed by the collections side or a loader of that client',
  block.includes("then '(select public.works_accounts()) or public.may_load_accounts(company_id)'"))
ok('...its records by the collections side or somebody who may write the account',
  block.includes("else '(select public.works_accounts()) or public.may_write_account(account_id)'"))
ok('...asked once a statement, not once a row', (block.match(/\(select public\.works_accounts\(\)\)/g) ?? []).length === 2)
for (const cmd of ['insert', 'update', 'delete']) {
  ok(`...a restrictive ${cmd} policy is made`, new RegExp(`as restrictive for ${cmd} to authenticated`).test(block))
}
ok('...update checks the row both before and after', /for update to authenticated using \(%s\) with check \(%s\)/.test(block))
for (const t of ['debtor_accounts', 'diary_entries', 'account_notes', 'account_emails']) {
  for (const cmd of ['update'].concat(t === 'debtor_accounts' ? [] : ['insert', 'delete'])) {
    const drop = schema.lastIndexOf(`drop policy if exists ${t}_works_${cmd} on`)
    const dyn = schema.lastIndexOf(`drop policy if exists "${t}_works_${cmd}"`)
    ok(`nothing after the block drops ${t}_works_${cmd}`, at >= 0 && drop < at && dyn < at)
  }
}

for (const cmd of ['update', 'delete']) {
  const made = schema.lastIndexOf(`create policy handover_drafts_${cmd}_may_load on public.handover_drafts as restrictive for ${cmd} to authenticated`)
  const stmt = made < 0 ? '' : schema.slice(made, schema.indexOf(';', made))
  ok(`a draft's ${cmd} needs a loader of that client`, /using \(public\.may_load_accounts\(company_id\)\)/.test(stmt))
  ok(`...and nothing drops it afterwards`, made >= 0 && schema.lastIndexOf(`drop policy if exists handover_drafts_${cmd}_may_load`) < made)
}

if (failures.length) { console.log(`\n${failures.length} FAILED:\n`); for (const f of failures) console.log('  ✗ ' + f); process.exit(1) }
console.log(`${pass} passed, 0 failed`)
console.log(`
An account, its diary, its notes and its mail are written by the collections side or a loader of
that client; a handover draft is changed or discarded by a loader of that client.`)
