/**
 * TWO THINGS A LOGIN COULD DO TO ITSELF OR TO A DEBT, AND NOW CANNOT (Raptor H22, security audit).
 *
 * 1. A collector's grade decides which accounts they may be given, and the book ceiling and diary
 *    numbers how many. Every screen left those to a leader; the table left them to the collector.
 *    protect_profile_privileged_fields now reverts all four for anybody who is not an Administrator.
 * 2. workflow_step_not_served runs as its owner and unlocks a second statutory sequence. It asked
 *    nobody who they were. Now: the server, or somebody who works accounts -- recorded as themselves.
 *
 * Read at the LAST definition, because schema.sql is append-only.
 *
 * Run: node scripts/qa/check-audit-guards.mjs
 */
import fs from 'node:fs'
const schema = fs.readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8')
let pass = 0
const failures = []
const ok = (name, cond) => { if (cond) pass += 1; else failures.push(name) }
const last = (name) => {
  const at = schema.lastIndexOf(`create or replace function public.${name}(`)
  return at < 0 ? '' : schema.slice(at, schema.indexOf('$$;', at))
}

const prof = last('protect_profile_privileged_fields')
ok('the profile guard exists', prof.length > 0)
// The reverts must sit in the non-Administrator branch, i.e. before its `return new`.
const branch = prof.slice(prof.indexOf("is distinct from 'Administrator' then"), prof.indexOf('ONLY A BIG BOSS'))
ok('...the non-Administrator branch is there to read', branch.length > 0 && /return new;/.test(branch))
for (const col of ['collector_grade', 'book_ceiling', 'diary_capacity', 'diary_reserve']) {
  ok(`...a person cannot change their own ${col}`, new RegExp(`new\\.${col} := old\\.${col};`).test(branch))
}
for (const col of ['role', 'status', 'team_id', 'department_id', 'grants', 'revokes', 'start_date', 'buzzbox_extension']) {
  ok(`...and ${col} is still held`, new RegExp(`new\\.${col} := old\\.${col};`).test(branch))
}

const ns = last('workflow_step_not_served')
ok('workflow_step_not_served exists', ns.length > 0)
const who = ns.indexOf('public.may_assist_account(v_account)')
const write = ns.indexOf('update public.workflow_run_steps')
ok('...it asks who is calling', who >= 0 && /auth\.uid\(\) is null or not public\.may_assist_account\(v_account\)/.test(ns))
ok('...and refuses with 42501', /never delivered\.'\s+using errcode = '42501'/.test(ns))
ok('...before it writes anything', who >= 0 && write >= 0 && who < write)
ok('...only the server skips the question', /current_setting\('role', true\), ''\) <> 'service_role'/.test(ns))
ok('...a person is recorded as themselves, whatever the browser sent', /p_by := auth\.uid\(\);/.test(ns))
ok('...and it still unlocks the re-issue', /set reissue_allowed = true/.test(ns))

if (failures.length) { console.log(`\n${failures.length} FAILED:\n`); for (const f of failures) console.log('  ✗ ' + f); process.exit(1) }
console.log(`${pass} passed, 0 failed`)
console.log(`
Nobody sets their own rank, ceiling or diary numbers, and a notice is marked never delivered only
by the server or by somebody who works accounts.`)
