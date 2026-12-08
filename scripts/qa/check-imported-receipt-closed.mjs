#!/usr/bin/env node
/**
 * AN IMPORTED RECEIPT IS NOT MONEY ON A CLOSED ACCOUNT (S24 · Raptor H22 -- Stephan, 8 Dec: "It cannot be a full
 * credit, it overpaid by 90 cents ... can we load it as if the account was not closed yet").
 *
 * An imported account arrives in today's state; the receipts that paid it off arrive with it. Held whole as the
 * debtor's credit, R154 000 of a R228 000 test remittance never reached a client. This holds the one line that
 * stops that, in BOTH places it has to be said -- the split and its preview -- and that nothing else was widened.
 */
import { readFileSync } from 'node:fs'

let pass = 0
const failures = []
const ok = (name, actual) => { if (actual === true) pass += 1; else failures.push(name) }
const sql = readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8')
const lastFn = (name) => {
  const at = sql.lastIndexOf(`create or replace function public.${name}(`)
  if (at < 0) return ''
  const open = sql.indexOf('$$', at)
  return sql.slice(at, sql.indexOf('$$', open + 2) + 2)
}

const alloc = lastFn('allocate_payment')
ok('allocate_payment is in schema.sql', alloc.length > 0)
ok('the Swordfish-closed branch lets an imported receipt through to the ordinary split',
  /or \(v_acct\.ended_as is null and v_pay\.source is distinct from 'swordfish' and \(coalesce\(v_acct\.write_off_reason, ''\) <> ''\s+or v_acct\.status ~\* '\^\(written\.off\|closed\)'\)\)\) then/.test(alloc))
/* NOT WIDENED: an account closed IN Raptor still holds money that arrives on or after the close, whatever its source. */
ok('...and an account closed in Raptor is untouched',
  /\(v_acct\.ended_as is not null\s+and \(\(v_pay\.received_at at time zone 'Africa\/Johannesburg'\)::date >= v_acct\.ended_on or v_pay\.hold_as_credit\)\)/.test(alloc))
ok('...and money Swordfish already paid over is still never split',
  alloc.indexOf('if v_pay.paid_over_in_swordfish then return null; end if;') > 0
  && alloc.indexOf('if v_pay.paid_over_in_swordfish then return null; end if;') < alloc.indexOf("'v2-closed-credit'"))

const preview = lastFn('preview_allocation')
ok('preview_allocation is in schema.sql', preview.length > 0)
ok('the preview says the same, so the queue shows what approval will do',
  /or \(d\.ended_as is null and not exists \(select 1 from public\.account_payments x where x\.id = p_exclude_payment and x\.source = 'swordfish'\) and \(coalesce\(d\.write_off_reason/.test(preview))
ok('...and its Raptor-closed branch is untouched', /\(d\.ended_as is not null and v_day >= d\.ended_on\)/.test(preview))

console.log(`check-imported-receipt-closed: ${pass} passed, ${failures.length} failed`)
for (const f of failures) console.log(`  ✗ ${f}`)
process.exit(failures.length ? 1 : 0)
