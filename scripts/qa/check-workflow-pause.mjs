#!/usr/bin/env node
/**
 * EVERY WORKFLOW PAUSED, FOR THE WHOLE FIRM (S24 · Raptor H22 -- Stephan, 7 Dec: "Can you pause the workflows
 * for me ... All workflows, everywhere").
 *
 * What this holds: while paused NOTHING in a workflow sends by any of its four doors (the sweep, Send it now,
 * Start, the test clock); what a person sends is never asked; a missing table is not a pause; resuming moves
 * dates rather than skipping or bunching, counts a day held twice once, and is not over until the dates moved.
 */
import { readFileSync } from 'node:fs'
import { heldDays } from '../../src/lib/workflowHold.ts'

let pass = 0
const failures = []
const check = (name, actual, expected) => {
  const a = JSON.stringify(actual); const b = JSON.stringify(expected)
  if (a === b) { pass += 1; return }
  failures.push(`${name}\n    expected ${b}\n    got      ${a}`)
}
const ok = (name, actual) => check(name, actual, true)
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/[^\n]*/gm, ' ')

/* ---- the arithmetic: a day held twice is one day ---- */
check('one pause, calendar', heldDays([{ startedOn: '2026-12-01', endedOn: '2026-12-08' }], 'calendar'), 7)
check('a promise hold inside the firm pause adds nothing',
  heldDays([{ startedOn: '2026-12-01', endedOn: '2026-12-08' }, { startedOn: '2026-12-03', endedOn: '2026-12-05' }], 'calendar'), 7)
check('overlapping holds count their union',
  heldDays([{ startedOn: '2026-12-01', endedOn: '2026-12-05' }, { startedOn: '2026-12-03', endedOn: '2026-12-10' }], 'calendar'), 9)
check('holds apart still add up',
  heldDays([{ startedOn: '2026-12-01', endedOn: '2026-12-03' }, { startedOn: '2026-12-07', endedOn: '2026-12-10' }], 'calendar'), 5)
check('back to back is neither doubled nor dropped',
  heldDays([{ startedOn: '2026-12-01', endedOn: '2026-12-03' }, { startedOn: '2026-12-03', endedOn: '2026-12-10' }], 'calendar'), 9)
check('an open pause moves nothing yet', heldDays([{ startedOn: '2026-12-01', endedOn: null }], 'calendar'), 0)
check('business days: Mon to the next Mon is five',
  heldDays([{ startedOn: '2026-11-30', endedOn: '2026-12-07' }, { startedOn: '2026-12-02', endedOn: '2026-12-04' }], 'business'), 5)

/* ---- the four doors ---- */
const guardFile = strip(read('api/_lib/workflow/firmPause.ts'))
ok('a pause is a row with no resumed_at', /from\('workflow_pauses'\)\.select\('id'\)\.is\('resumed_at', null\)/.test(guardFile))
ok('a table that is not there is NOT a pause (production before its migration)',
  /if \(error\) return !\(error\.code === '42P01' \|\| error\.code === 'PGRST205'\)/.test(guardFile))

const run = strip(read('api/_lib/workflow/run.ts'))
const asked = run.indexOf('const paused = await workflowsPaused(admin)')
const picked = run.indexOf('const steps = ((paused ? [] : due ?? [])')
const sent = run.indexOf('await runOneStep(admin, step')
ok('the sweep asks, and picks no step while paused', asked > 0 && picked > asked)
ok('...before anything is sent', sent > picked && picked > 0)
ok('...and says so in its report', /\n\s+paused,\n/.test(run))

for (const [file, anchor] of [
  ['release', 'const { stepId } = (req.body'],
  ['start', 'const { accountId, versionId, emailTo } = (req.body'],
  ['advance', 'const body = (req.body ?? {}) as { accountId?: string }'],
]) {
  const src = strip(read(`api/_lib/workflow/${file}.ts`))
  const guard = src.indexOf('if (await workflowsPaused(admin)) {')
  const body = src.indexOf(anchor)
  const first = src.indexOf('runOneStep(admin')
  ok(`${file}: refused while paused`, guard > 0 && /res\.status\(423\)\.json\(\{ error: WORKFLOWS_PAUSED \}\)/.test(src))
  ok(`${file}: ...before the request is read`, body > guard && guard > 0)
  if (first > 0) ok(`${file}: ...and before any step runs`, first > guard)
}

/* What a person sends is not a workflow: these must never ask. */
for (const file of ['api/_lib/email/sendAsUser.ts', 'api/_lib/sms/connectMobile.ts', 'api/_lib/email/loginCode.ts', 'api/_lib/marketing.ts']) {
  ok(`${file} does not ask about the pause`, !/workflowsPaused|firmPause/.test(read(file)))
}

/* ---- resuming ---- */
ok('the route is reachable', /import resume from '\.\.\/_lib\/workflow\/firmPause\.js'/.test(read('api/workflow/[action].ts'))
  && /\n\s+resume,\n\}/.test(strip(read('api/workflow/[action].ts'))))
ok('only an Administrator finishes a resume', /profile\?\.role !== 'Administrator'/.test(guardFile))
ok('it will not move dates for a pause nobody resumed', /if \(!pause\.ended_on\)/.test(guardFile))
const stamp = guardFile.indexOf("update({ resumed_at:")
const lastPage = guardFile.indexOf('if (page.runs < PAGE)')
ok('resumed_at is stamped only on the last page', lastPage > 0 && stamp > lastPage)

const plan = strip(read('api/_lib/workflow/plan.ts'))
const page = plan.slice(plan.indexOf('export async function redateRunsPage'))
ok('the page walks the runs this pause held, behind a cursor',
  /\.eq\('cause_id', pauseId\)/.test(page) && /\.order\('run_id', \{ ascending: true \}\)/.test(page) && /query\.gt\('run_id', after\)/.test(page))
ok('...computes a date from the holds, never adds to one (idempotent)',
  /movedOn\(landsOnFor\(run\.started_on, step\.workflow_nodes\?\.day \?\? 0, unit\), lost, unit\)/.test(page))
ok('...leaves the debtor\'s instalment dates alone', /anchor === 'instalment'\) continue/.test(page))
ok('...and a run something else still holds', /if \(run\.state !== 'running'\) continue/.test(page))

/* ---- the database ---- */
const sql = read('supabase/schema.sql')
const at = sql.lastIndexOf('create or replace function public.set_workflows_paused(')
ok('set_workflows_paused is in schema.sql', at > 0)
const open = sql.indexOf('$$', at)
const fn = at > 0 ? sql.slice(at, sql.indexOf('$$', open + 2)) : ''
ok('Administrator only', /current_user_role\(\) is distinct from 'Administrator'/.test(fn))
ok('one pause at a time', /create unique index if not exists workflow_pauses_one_open\s+on public\.workflow_pauses \(\(true\)\) where resumed_at is null/.test(sql))
ok('nobody writes the table directly', !/create policy \w+ on public\.workflow_pauses\s+for (insert|update|delete|all)/.test(sql))
ok('cannot be paused again while half resumed', /if found and v\.ended_on is not null then\s+raise exception/.test(fn))
ok('each live run gets a CLOSED hold, from the later of the pause and its own start',
  /'firm_pause', v\.id,[\s\S]{0,120}greatest\(v\.started_on, r\.started_on\), v_today/.test(fn)
  && /r\.state in \('running', 'held'\)\s+and greatest\(v\.started_on, r\.started_on\) < v_today/.test(fn))
ok('...once per run and pause', /not exists \(select 1 from public\.workflow_run_holds h where h\.run_id = r\.id and h\.cause_id = v\.id\)/.test(fn))
ok('an instalment reminder whose date passed is skipped, not sent late',
  /set state = 'skipped'[\s\S]{0,400}n\.anchor = 'instalment'[\s\S]{0,200}s\.due_on >= v\.started_on and s\.due_on < v_today/.test(fn))
ok('the hold cause is allowed', /check \(cause in \('promise', 'dispute', 'on_hold', 'settlement', 'frozen', 'firm_pause'\)\)/.test(sql))
ok('it does not stamp resumed_at itself: the app does, after the dates', !/resumed_at\s*=/.test(fn))

/* ---- the screen ---- */
ok('the bar is on every page', /<WorkflowsPausedBar \/>/.test(read('src/components/layout/AppLayout.tsx')))
ok('the bar says what still works', /Emails and SMSs you send yourself still go/.test(read('src/components/layout/WorkflowsPausedBar.tsx')))
ok('the switch is shown to Administrators only',
  /currentUser\?\.role === 'Administrator' && <WorkflowPauseCard \/>/.test(read('src/pages/library/LibraryWorkflows.tsx')))

console.log(`check-workflow-pause: ${pass} passed, ${failures.length} failed`)
for (const f of failures) console.log(`  ✗ ${f}`)
process.exit(failures.length ? 1 : 0)
