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
