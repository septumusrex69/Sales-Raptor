#!/usr/bin/env node
/**
 * THE APPROVAL QUEUE IS READ IN PARTS (S24, 9 Dec · Raptor H22).
 *
 * The first real import left 194 receipts waiting. Each row's split is the engine's own projection, the
 * whole list took six to twelve seconds, a signed-in request is cancelled at eight, and Payments in showed
 * nothing to approve. Nothing was wrong with any payment: the screen had asked for too much in one go.
 *
 * What has to stay true, and what each would cost:
 *   - the database CHOOSES the rows before it projects them. A limit put on the outside is a limit on
 *     rows already worked out, which is the cancelled request again;
 *   - the part is cut by the same conditions and in the same order as the list, or a part holds rows the
 *     list would not, in an order the posting does not use;
 *   - the browser asks for one part after another, and STOPS -- on a short part, and on a part that
 *     brought nothing new, which is what an answer that ignores the offset looks like.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const sql = readFileSync(join(root, 'supabase/schema.sql'), 'utf8')
const lib = readFileSync(join(root, 'src/lib/payover.ts'), 'utf8')

let failed = 0, n = 0
const ok = (name, cond) => { n++; if (!cond) { failed++; console.log(`  FAIL  ${name}`) } }

/* THE LAST DEFINITION: schema.sql is append-only and this function is in it more than once. */
const at = sql.lastIndexOf('create or replace function public.payments_awaiting_approval(')
const fn = at < 0 ? '' : sql.slice(at, sql.indexOf('$$;', at))
ok('the queue is in the schema', fn.length > 1500)
ok('it takes a limit and an offset, and with neither answers the whole list',
  /payments_awaiting_approval\(p_limit integer default null, p_offset integer default 0\)/.test(fn))

const innerAt = fn.indexOf('from (select q.* from public.account_payments q')
const previewAt = fn.indexOf('left join lateral public.queue_preview(p.id) pv on true')
const inner = innerAt < 0 ? '' : fn.slice(innerAt, fn.indexOf(') p', innerAt))
ok('the rows are chosen in a subquery of their own', innerAt > 0 && inner.length > 0)
ok('...which is cut to the part asked for', /limit p_limit offset greatest\(coalesce\(p_offset, 0\), 0\)/.test(inner))
ok('...BEFORE anything is projected', previewAt > 0 && innerAt > 0 && innerAt < previewAt)
for (const c of ['public.may_approve_payment()', 'q.approved_at is null', 'q.reversed_at is null',
  'q.suspended_at is null', 'q.rejected_at is null', 'not q.is_demo']) {
  ok(`...by the list's own condition: ${c}`, inner.includes(c))
}
ok('...in the order the list is drawn and posted in', /order by q\.received_at, q\.created_at, q\.id\s*\n\s*limit/.test(inner))
ok('the projection reads only the chosen rows', !/from public\.account_payments p\s*\n\s*join public\.debtor_accounts d/.test(fn))

const fa = lib.indexOf('export async function fetchAwaitingApproval(')
const loader = fa < 0 ? '' : lib.slice(fa, lib.indexOf('return raw.map(', fa))
ok('the browser reads the queue through one loader', loader.length > 200)
ok('...a part at a time', /\.rpc\('payments_awaiting_approval', \{ p_limit: QUEUE_PART, p_offset: offset \}\)/.test(loader))
ok('...one after another, never side by side', /for \(let offset = 0; ; offset \+= QUEUE_PART\)/.test(loader) && !/Promise\.all/.test(loader))
ok('...stopping on a short part or one with nothing new', /if \(part\.length < QUEUE_PART \|\| fresh === 0\) break/.test(loader))
ok('...never drawing a payment twice', /if \(seen\.has\(id\)\) continue/.test(loader))
ok('...and an error is still an error, not an empty queue', /if \(error\) throw new Error\(error\.message\)/.test(loader))
const part = Number((lib.match(/export const QUEUE_PART = (\d+)/) ?? [])[1])
ok('a part is small enough to answer well inside eight seconds', part >= 10 && part <= 50)
ok('no other place asks for the whole queue in one call',
  (lib.match(/\.rpc\('payments_awaiting_approval'/g) ?? []).length === 1)

/* EACH ROW IS CHEAP ONLY WHILE FEES CAN BE FOUND BY THEIR PAYMENT (Raptor H23, 10 Dec). account_movements asks,
   for every payment on an account, whether a fee was raised on it. With no index on account_fees.payment_id each
   payment scanned every fee line (~1 s on the Prime Medical book): five payments on PMC4862 made one row take 7 s
   and its part of 30 failed whole -- Payments in empty again, with the parts above all in place. */
const mvAt = sql.lastIndexOf('create or replace function public.account_movements(')
const mv = mvAt < 0 ? '' : sql.slice(mvAt, sql.indexOf('$$;', mvAt))
ok('account_movements still finds fees by their payment', /f\.payment_id = p\.id/.test(mv))
ok('...and account_fees is indexed on payment_id for it',
  /create index if not exists account_fees_payment_idx on public\.account_fees \(payment_id\)/.test(sql)
  && !/drop index[^;]*account_fees_payment_idx/.test(sql))

console.log(`check-queue-parts: ${n - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
