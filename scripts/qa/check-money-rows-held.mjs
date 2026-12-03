/**
 * A function that moves money holds the row while it checks and writes (Raptor H22, finance review, second pass).
 *
 * Seven of them read the row, checked "not already done", and wrote -- with nothing holding the row in between. Two
 * people pressing at the same moment both passed the check: a bank receipt placed twice (the same receipt is listed on
 * Payments in AND on To sort), an overpayment refunded twice, a reversal leaving two copies to approve, a parked
 * credit taken twice, two drawings that together exceed what the firm may draw. And place_bank_line read only the
 * single-payment link, which a SPLIT line does not carry -- so a split receipt could be placed whole on top of its
 * own split (seen on staging: three payments for one R500 line).
 *
 * Held here, on the LAST definition of each in schema.sql: the lock is taken, and before the first write.
 *
 *   node --experimental-strip-types --import ./scripts/qa/tsresolve.mjs scripts/qa/check-money-rows-held.mjs
 */
import fs from 'node:fs'

let failed = 0
let passed = 0
function ok(name, actual) {
  if (actual === true) passed++
  else { failed++; console.log(`FAIL ${name}`) }
}

const sql = fs.readFileSync('supabase/schema.sql', 'utf8')
const lastFn = (name) => {
  const at = sql.lastIndexOf(`create or replace function public.${name}(`)
  if (at < 0) return ''
  return sql.slice(at, sql.indexOf('end $$;', at)).replace(/\/\*[\s\S]*?\*\//g, '')
}
const firstWrite = (fn) => {
  const hits = ['insert into public.', 'update public.', 'delete from public.'].map((w) => fn.indexOf(w)).filter((i) => i >= 0)
  return hits.length ? Math.min(...hits) : -1
}

const ROW = [
  ['reverse_payment', 'from public.account_payments where id = p_payment for update'],
  ['place_bank_line', 'from public.bank_statement_lines where id = p_line for update'],
  ['split_bank_line', 'from public.bank_statement_lines where id = p_line for update'],
  ['dispose_excess_credit', 'from public.payment_allocations where id = p_allocation for update'],
  ['take_parked_credit', 'from public.payment_allocations where id = p_allocation for update'],
  ['return_parked_credit', 'from public.payment_allocations where id = p_allocation for update'],
  ['draw_from_trust', "pg_advisory_xact_lock(hashtextextended('trust_drawing', 0))"],
]
for (const [name, lock] of ROW) {
  const fn = lastFn(name)
  ok(`${name} is in the schema`, fn.length > 300)
  /* PRESENCE BEFORE ORDER: indexOf is -1 for a lock that was deleted, and -1 is "before" everything. */
  const at = fn.indexOf(lock)
  ok(`${name} holds what it is about to change`, at > 0)
  ok(`...before it writes anything`, at > 0 && firstWrite(fn) > at)
}

const place = lastFn('place_bank_line')
ok('a line that was split cannot be placed whole on top of its split',
  /if v_line\.payment_id is not null or v_line\.status = 'allocated' then/.test(place))

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
