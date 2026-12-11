/**
 * A FEE IS RAISED BY SOMEBODY WHO MAY WORK THE ACCOUNT (11 Dec audit).
 *
 * The insert policy on account_fees lets every login in, so the rule is a trigger: sales and Read
 * Only raise nothing, an agent raises only on their own desk, their team's or the unallocated pile,
 * nobody files a fee as an import without being a loader, and no fee is negative. Read at the LAST
 * definition, because schema.sql is append-only.
 *
 * Run: node scripts/qa/check-fee-raiser.mjs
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
const may = last('may_work_account')
const fee = last('account_fee_raised_by_a_login')
ok('may_work_account exists', may.length > 0)
ok('...sales and Read Only fall to false', /else false/.test(may) && !/Sales/.test(may) && !/Read Only/.test(may))
ok('...an agent: own desk, own team, or unallocated', /a\.assigned_to is null or a\.assigned_to = me\.id/.test(may) && /holder\.team_id = me\.team_id/.test(may))
ok('...an Inactive profile is nobody', /me\.status is distinct from 'Inactive'/.test(may))
ok('the fee guard exists', fee.length > 0)
ok('...it stamps the raiser itself', /new\.created_by := auth\.uid\(\)/.test(fee))
ok('...it asks that the raiser is on the collections side (any desk: the fee follows the work)', /if not public\.may_assist_account\(new\.account_id\)/.test(fee))
ok('...an import needs a loader', /new\.source = 'swordfish'/.test(fee) && /may_load_accounts/.test(fee))
ok('...and no fee is negative', /amount_excl_vat, 0\) < 0/.test(fee))
const trig = schema.lastIndexOf('create trigger account_fee_raised_by_a_login before insert on public.account_fees')
ok('the guard is on the table, and nothing drops it afterwards', trig >= 0 && schema.lastIndexOf('drop trigger if exists account_fee_raised_by_a_login') < trig)
if (failures.length) { console.log(`\n${failures.length} FAILED:\n`); for (const f of failures) console.log('  ✗ ' + f); process.exit(1) }
console.log(`${pass} passed, 0 failed`)
console.log(`
A fee raised from a login is stamped with that login, belongs to an account the person may work,
is Raptor's own unless a loader is importing, and is never negative.`)
