#!/usr/bin/env node
/**
 * AN OLDER RUN THAT IS STILL OPEN IS REBUILT BY THE REFRESH (S25, 10 Dec · Raptor H23).
 *
 * The Prime Medical remittance test had three cycles open at once. A September receipt approved in December
 * belongs to September's run; the refresh rebuilt only the last cycle and the open one, and no later run may
 * take a receipt as late while its own run is open (payover_run_takes) -- so it sat on no run and the
 * remittance came up short against Swordfish's ("The remittance is way off").
 *
 * What has to stay true:
 *   - the refresh visits open runs OLDER than the last cycle, oldest first (a PTC's place depends on the
 *     earlier runs being built first);
 *   - only where an unclaimed allocation is waiting for that run, by build_payover_run's own question --
 *     a refresh must not rework a run somebody is reviewing for nothing;
 *   - through build_payover_run, never a second claim written here.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const sql = readFileSync(join(root, 'supabase/schema.sql'), 'utf8')

let failed = 0, n = 0
const ok = (name, cond) => { n++; if (!cond) { failed++; console.log(`  FAIL  ${name}`) } }

/* THE LAST DEFINITION: schema.sql is append-only. */
const at = sql.toLowerCase().lastIndexOf('create or replace function public.refresh_payover_runs(')
const fn = at < 0 ? '' : sql.slice(at, sql.indexOf('$$;', at))
ok('the refresh is in the schema', fn.length > 1500)

const olderAt = fn.indexOf('for v_older in')
const cyclesAt = fn.indexOf('foreach v_cycle in array array[v_last, v_open] loop')
const older = olderAt < 0 || cyclesAt < 0 ? '' : fn.slice(olderAt, cyclesAt)
ok('it has a pass over older runs', older.length > 0)
ok('the last and open cycles are still refreshed', cyclesAt > 0)
ok('...after the older ones', olderAt > 0 && cyclesAt > 0 && olderAt < cyclesAt)
ok('older means before the last cycle', /r\.period_start < v_last/.test(older))
ok('only runs that are still open', /public\.payover_run_is_open\(r\.status\)/.test(older))
ok('only where an allocation is unclaimed', /a\.payover_run_id is null/.test(older) && /a\.status <> 'reversed'/.test(older))
ok('...never money Swordfish paid over, never demo', /not p\.paid_over_in_swordfish/.test(older) && /not p\.is_demo/.test(older))
ok('...that this run would take, by the build\'s own question',
  /public\.payover_run_takes\(r\.company_id, r\.period_start, a\.paid_to_client, public\.payment_cycle_day\(p\)\) is not null/.test(older))
ok('oldest first', /order by r\.period_start/.test(older))
ok('rebuilt through build_payover_run', /perform public\.build_payover_run\(v_older\.company_id, v_older\.period_start\)/.test(older))
ok('finance access is still asked first', fn.indexOf("has_capability('finance.view')") > 0 && fn.indexOf("has_capability('finance.view')") < olderAt)

console.log(`check-refresh-older-runs: ${n - failed} passed, ${failed} failed`)
