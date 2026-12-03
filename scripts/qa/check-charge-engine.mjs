/**
 * The charge engine, with a fake database under it.
 *
 * chargeItemWith used to be chargeItem, hard-wired to the browser's Supabase client. It was
 * split so the BuzzBox webhook can raise a consultation with the service-role client when a call
 * connects and no browser is open. That refactor moved the one function in the app that writes
 * to the fee ledger, so the point of this file is to prove the move changed nothing: the same
 * reads in the same order, the same row written, the same caps respected.
 *
 * The database is a fake precisely so the SEQUENCE is visible. check-charges.mjs already covers
 * the Annexure B arithmetic; what it cannot see is whether the engine asks the right questions.
 *
 * Run: node --experimental-strip-types --import ./scripts/qa/tsresolve.mjs \
 *        scripts/qa/check-charge-engine.mjs
 *
 * The --import is not optional. chargeEngine.ts imports with `.js` specifiers because Vercel
 * needs them; tsresolve.mjs is what lets Node follow those to the `.ts` sources. See its header.
 */
import { readFileSync, existsSync } from 'node:fs'
import { chargeItemWith, chargeMessage, hasPrescribed } from '../../src/lib/chargeEngine.ts'
import { ENFORCE_ITEM_TOTALS } from '../../src/lib/annexureB.ts'

let pass = 0
const failures = []
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '')
const ok = (name, actual) => check(name, actual, true)
const check = (name, actual, expected) => {
  const a = JSON.stringify(actual), e = JSON.stringify(expected)
  if (a === e) pass++
  else failures.push(`${name}\n     expected ${e}\n     actual   ${a}`)
}

/**
 * Enough of a Supabase client to run the engine, and a log of everything it was asked.
 *
 * The filter methods return `this` so a chain of .eq().gte().lt() works, and the object is
 * thenable so an un-awaited chain resolves like a real query builder does.
 */
function fakeDb({ capital = 100000, spentOnItem = 0, towardsCeiling = 0, status = 'active', prescribed = false, prescriptionDate = null, monthCount = 0 } = {}) {
  const log = { rpc: [], selects: [], inserted: null, updated: null, updateFilters: [] }
  const builder = (table) => {
    const b = {
      _table: table,
      select(cols, opts) { log.selects.push({ table, cols, opts }); return b },
      eq(col, val) {
        log.selects.push({ filter: `eq:${col}=${val}` })
        if (b._updating) log.updateFilters.push(`eq:${col}=${val}`)
        return b
      },
      /*
       * `update` and `or` exist here because the engine now marks the account worked. Added when
       * that change made this file throw "db.from(...).update is not a function" -- which is the
       * fake doing its job: it runs the engine, so it notices a call the real client would make.
       */
      update(row) { b._updating = true; log.updated = { table, row }; return b },
      or(expr) { log.updateFilters.push(`or:${expr}`); return b },
      gte(col, val) { log.selects.push({ filter: `gte:${col}` , val }); return b },
      lt(col, val) { log.selects.push({ filter: `lt:${col}`, val }); return b },
      maybeSingle: async () => ({ data: table === 'debtor_accounts' ? { status, prescribed, prescription_date: prescriptionDate } : null, error: null }),
      insert(row) { log.inserted = { table, row }; return { error: null } },
      then(resolve) { return resolve({ count: monthCount, error: null }) },
    }
    return b
  }
  return {
    log,
    rpc(fn, args) {
      log.rpc.push({ fn, args })
      return { single: async () => ({ data: { capital, spent_on_item: spentOnItem, towards_ceiling: towardsCeiling }, error: null }) }
    },
    from: builder,
  }
}

const base = { accountId: 'acc-1', actionCode: 'consultation', description: 'Consultation', at: new Date('2026-09-12T10:00:00Z') }

/* ---- the ordinary case ---- */
{
  const db = fakeDb()
  const r = await chargeItemWith(db, { ...base, itemId: '7' })
  check('a consultation on a healthy account charges R60', r.exclVat, 60)
  check('...with 15% VAT on top', r.vat, 9)
  check('...and says it charged', r.reason, 'charged')

  check('it asks the database for the basis rather than computing it',
    db.log.rpc, [{ fn: 'account_charge_basis', args: { p_account_id: 'acc-1', p_item: '7' } }])
  check('it writes exactly one fee row', db.log.inserted?.table, 'account_fees')

  const row = db.log.inserted.row
  check('the row names the item', row.annexure_item, '7')
  check('...and the schedule that priced it', row.tariff_effective_from, '2026-03-06')
  check('...and the action, for the timeline icon', row.action_code, 'consultation')
  check('...and what the debtor reads', row.description, 'Consultation')
  check('...and is billed', row.billed, true)
  check('...and dated when it happened, not when it was written',
    row.incurred_at, '2026-09-12T10:00:00.000Z')
  check('...and marked as ours', row.source, 'raptor')
  check('...and counts toward the cap', row.counts_toward_fee_cap, true)
  check('...and stands for one unit', row.segments, 1)
}

/*
 * ---- a written-off account is charged like any other (the firm, Raptor H13, 27 Oct: "charge fees",
 * every action); a PRESCRIBED one earns nothing, the line interest already stops at ----
 */
{
  const db = fakeDb({ status: 'written off' })
  const r = await chargeItemWith(db, { ...base, itemId: '7' })
  check('a written-off account is charged as usual', r.exclVat, 60)
  check('...as a charge', r.reason, 'charged')
  check('...on a billable row', db.log.inserted.row.billed, true)
  check('...and the engine asks for prescription, not the status', db.log.selects.some((x) => x.table === 'debtor_accounts' && x.cols === 'prescribed, prescription_date'), true)
}
{
  const db = fakeDb({ status: 'written off', prescribed: true })
  const r = await chargeItemWith(db, { ...base, itemId: '7' })
  check('a prescribed debt earns nothing', r.exclVat, 0)
  check('...and says why', r.reason, 'prescribed')
  // The work still has to be visible: an account with no trace of the work cannot be defended.
  check('...but the action is still recorded', db.log.inserted?.table, 'account_fees')
  check('...as an unbilled row', db.log.inserted.row.billed, false)
  check('...in words the collector can read', chargeMessage(r, '7'), 'No charge: the debt has prescribed, so it may not be collected. The action is recorded.')
}
{
  check('a prescription date already passed is prescribed', hasPrescribed({ prescription_date: '2026-09-11' }, '2026-09-12'), true)
  check('...the day itself is not yet (open_interest\'s "<")', hasPrescribed({ prescription_date: '2026-09-12' }, '2026-09-12'), false)
  check('...nor a date still to come, nor no facts at all', [hasPrescribed({ prescription_date: '2027-01-01' }, '2026-09-12'), hasPrescribed(null, '2026-09-12')].join(), 'false,false')
  const db = fakeDb({ prescriptionDate: '2026-01-01' })
  check('...and a live account past its date earns nothing either', (await chargeItemWith(db, { ...base, itemId: '7' })).reason, 'prescribed')
}

/* ---- the items 1-7 ceiling ---- */
{
  const db = fakeDb({ capital: 100000, towardsCeiling: 1200 })
  const r = await chargeItemWith(db, { ...base, itemId: '7' })
  check('the ceiling trims a charge to what is left', r.exclVat, 25)
  check('...and it is still a charge', r.reason, 'charged')
}
{
  const db = fakeDb({ capital: 100000, towardsCeiling: 1225 })
  const r = await chargeItemWith(db, { ...base, itemId: '7' })
  check('past the ceiling nothing is earned', r.exclVat, 0)
  check('...and it says so', r.reason, 'at-ceiling')
  check('...and the work is still written down', db.log.inserted.row.billed, false)
}
{
  // The half of regulation 11 that is usually forgotten: capital, or R1225, whichever is LESS.
  const db = fakeDb({ capital: 300, towardsCeiling: 300 })
  const r = await chargeItemWith(db, { ...base, itemId: '7' })
  check('a small debt caps at its own capital', r.exclVat, 0)
}

/* ---- quantity ---- */
{
  const db = fakeDb()
  const r = await chargeItemWith(db, { ...base, itemId: '4c', actionCode: 'trace', description: 'Credit bureau search', quantity: 4 })
  check('four bureau searches cost 4 x R16', r.exclVat, 64)
  check('...as ONE row carrying the count, not four rows', db.log.inserted.row.segments, 4)
}
{
  const db = fakeDb()
  const r = await chargeItemWith(db, { ...base, itemId: '7', quantity: 0 })
  check('a nonsense quantity is floored at one, never zero', r.exclVat, 60)
}

/* ---- item 3, and the flag that decides how it behaves ---- */
{
  /*
   * The gazette prices item 3 as "a total amount of R25,00" for the account. Bredell Ferreira
   * instructed on 9 September 2026 that it be charged per occurrence instead, as Swordfish did,
   * and ENFORCE_ITEM_TOTALS records that as a flag rather than a deletion.
   *
   * So this asserts whichever behaviour the flag currently selects. Written the other way it
   * would be a test of what I happened to believe on the day, and flipping the flag back — which
   * the comment in annexureB.ts explicitly invites — would fail a test that was never wrong.
   *
   * MODELLED AS A DISPUTE, which is what an item-3 'ONE' is: it was raised under `perusal` until
   * the firm removed the perusal fee (S10, 21 Oct) and disputes got their own `dispute` code.
   */
  const db = fakeDb({ spentOnItem: 25 })
  const r = await chargeItemWith(db, { ...base, itemId: '3', actionCode: 'dispute', description: 'ONE' })
  if (ENFORCE_ITEM_TOTALS) {
    check('with totals enforced, a second sundry expense earns nothing', r.exclVat, 0)
    check('...and says which rule stopped it', r.reason, 'item-total-spent')
  } else {
    check('with totals off, item 3 charges per occurrence', r.exclVat, 25)
    check('...as the firm instructed on 9 Sep 2026', r.reason, 'charged')
  }
  // True either way, and the half of regulation 11 that is NOT flagged off.
  const capped = fakeDb({ spentOnItem: 25, capital: 100000, towardsCeiling: 1225 })
  const atCeiling = await chargeItemWith(capped, { ...base, itemId: '3', actionCode: 'dispute', description: 'ONE' })
  check('the items 1-7 ceiling still binds item 3 whatever the flag says', atCeiling.exclVat, 0)
}

/* ---- errors are raised, not swallowed ---- */
{
  const db = fakeDb()
  db.rpc = () => ({ single: async () => ({ data: null, error: { message: 'boom' } }) })
  let threw = null
  try { await chargeItemWith(db, { ...base, itemId: '7' }) } catch (e) { threw = e.message }
  check('a failed basis read throws rather than charging a guess', threw, 'boom')
}
{
  const db = fakeDb()
  const realFrom = db.from
  db.from = (t) => {
    const b = realFrom(t)
    if (t === 'account_fees') b.insert = () => ({ error: { message: 'insert failed' } })
    return b
  }
  let threw = null
  try { await chargeItemWith(db, { ...base, itemId: '7' }) } catch (e) { threw = e.message }
  check('a failed write throws rather than reporting a fee that does not exist', threw, 'insert failed')
}

/* ------------------------------------------------ the account counts as worked */

/*
 * RUN, NOT READ. The engine is exercised against the fake above, so this says what it actually
 * DOES to the account rather than what the source appears to say.
 */
{
  const db = fakeDb()
  await chargeItemWith(db, { ...base, itemId: '7' })
  check('recording an action marks the account worked', db.log.updated?.table, 'debtor_accounts')
  /*
   * THE LOCAL DAY OF THE ACTION, not the UTC instant and not today. The action above is dated
   * 12 September; the column is a DATE, and toISOString would file a South African evening under
   * the following day.
   */
  check('...dated by the action’s own local day', db.log.updated?.row?.last_action_at, '2026-09-12')
  check('...on that account', db.log.updateFilters.includes('eq:id=acc-1'), true)
  /*
   * AND ONLY FORWARDS. `at` can be backdated, and an older action must not drag a live file's
   * last-worked date backwards and make it look quiet.
   */
  check('...and only ever forwards',
    db.log.updateFilters.some((f) => f.startsWith('or:last_action_at.is.null,last_action_at.lt.')), true)
}

/*
 * IT HAPPENS EVEN WHEN NOTHING IS CHARGED. A prescribed debt earns nothing more, and a
 * ceiling can leave nothing to bill -- but the work was still done, which is what this column
 * means. An account worked and not billed must not read as never worked.
 */
{
  const db = fakeDb({ prescribed: true })
  const r = await chargeItemWith(db, { ...base, itemId: '7' })
  check('a prescribed account still charges nothing', r.exclVat, 0)
  check('...and is still marked worked', db.log.updated?.row?.last_action_at, '2026-09-12')
}


/*
 * The firm, on an account whose handover had gone out: "the status is not correct -- it says no
 * contact attempt has been made yet, however the handover messages already went out."
 *
 * NOTHING IN RAPTOR HAD EVER WRITTEN last_action_at. Only the Swordfish import did, so every
 * account worked inside Raptor still carried its imported "Last Action Date", and one opened here
 * carried none at all for ever -- emailed, telephoned and charged for, and still reading "No
 * contact attempt has been made yet" to the client. It is also what "Gone quiet" and "never
 * worked" filter the whole book on.
 */
const engine = read('src/lib/chargeEngine.ts')
ok('the charge engine is readable at all', engine.length > 0)
ok('recording an action marks the account worked', /last_action_at: actionDay/.test(engine))
/*
 * HERE, BECAUSE THIS IS THE ONE PLACE AN ACTION IS RECORDED. Email, SMS, a call, a trace, a
 * promise and a dispute all come through chargeItem. Hooked at the call sites instead, the next
 * one would have been forgotten -- which is how this column came to have no writer at all.
 */
const callers = [
  'src/lib/accountEmails.ts', 'src/lib/accountSms.ts', 'src/lib/accountCalls.ts',
  'src/lib/accountTrace.ts', 'src/lib/accountPromises.ts', 'src/lib/accountQueries.ts',
]
for (const f of callers) {
  const src = read(f)
  ok(`${f.split('/').pop()} records its action through the one engine`, /chargeItem\(/.test(src))
  /* And does NOT stamp the column itself: two writers is how they drift apart. */
  ok(`...and does not stamp the date itself`, !/last_action_at/.test(src))
}

/*
 * IT ONLY EVER MOVES FORWARD. `at` can be backdated, and an older action must not drag a live
 * file's last-worked date backwards and make it look quiet. Done in the same request rather than
 * reading the row first and racing another writer.
 */
ok('an older action cannot drag the date backwards',
  /\.or\(`last_action_at\.is\.null,last_action_at\.lt\.\$\{actionDay\}`\)/.test(engine))
/*
 * THE LOCAL DAY, NOT A UTC INSTANT. The column is a DATE and toISOString gives the UTC day, which
 * files a South African evening under tomorrow -- reminderTime's own note says so.
 */
ok('...dated by the local day', /const actionDay = todayIso\(at\)/.test(engine))
ok('...through the helper that has no imports of its own', /from '\.\/reminderTime\.js'/.test(engine))
/*
 * AND IT NEVER FAILS THE ACTION. The work is done and the fee is already written down; throwing
 * would report a failure for something that succeeded.
 */
ok('a failed stamp does not undo the work', /could not mark the account worked/.test(engine))

/*
 * ---- A FEE IS MEASURED AND WRITTEN AS ONE STEP (Raptor H22, finance review) ----
 *
 * The basis now says how many billed fees the account carries, and the row is written by raise_account_fee, which
 * holds the account, counts again and answers 'stale' if a fee landed in between. Two charges at the same moment
 * used to measure the same room and both bill.
 */
function guardedDb({ answers = ['inserted'], vatRate = 0.15, towardsCeiling = 0 } = {}) {
  const db = fakeDb({ towardsCeiling })
  const calls = []
  let n = 0
  db.rpc = (fn, args) => {
    calls.push({ fn, args })
    if (fn === 'raise_account_fee') {
      const a = answers[Math.min(n, answers.length - 1)]; n += 1
      return { single: async () => ({ data: a, error: null }) }
    }
    return { single: async () => ({ data: { capital: 100000, spent_on_item: 0, towards_ceiling: towardsCeiling, fee_count: 7, vat_rate: vatRate }, error: null }) }
  }
  return { db, calls }
}
{
  const { db, calls } = guardedDb()
  const r = await chargeItemWith(db, { ...base, itemId: '7' })
  check('with a count in the basis the row goes through the database, not a bare insert', db.log.inserted, null)
  const wrote = calls.find((c) => c.fn === 'raise_account_fee')
  check('...carrying the count it was measured against', wrote?.args.p_fee_count, 7)
  check('...and the same row', [wrote?.args.p_row.annexure_item, wrote?.args.p_row.amount_excl_vat, wrote?.args.p_row.billed], ['7', 60, true])
  check('...and it charged', [r.exclVat, r.vat, r.reason], [60, 9, 'charged'])
}
{
  const { db, calls } = guardedDb({ answers: ['stale', 'inserted'] })
  const r = await chargeItemWith(db, { ...base, itemId: '7' })
  check('a fee that landed in between makes it measure again', calls.filter((c) => c.fn === 'account_charge_basis').length, 2)
  check('...and then write', [calls.filter((c) => c.fn === 'raise_account_fee').length, r.reason], [2, 'charged'])
}
{
  const { db, calls } = guardedDb({ answers: ['stale'] })
  let said = null
  try { await chargeItemWith(db, { ...base, itemId: '7' }) } catch (e) { said = e.message }
  check('it gives up after three tries rather than charge blind', calls.filter((c) => c.fn === 'raise_account_fee').length, 3)
  ok('...and says nothing was charged', /Nothing was charged/.test(said ?? ''))
  check('...and does not mark the account worked', db.log.updated, null)
}
{
  /* THE VAT RATE IS THE FIRM'S SETTING, read with the basis -- 15% was typed into the engine. */
  const { db, calls } = guardedDb({ vatRate: 0.16 })
  const r = await chargeItemWith(db, { ...base, itemId: '7' })
  check('VAT comes from firm_settings', r.vat, 9.6)
  check('...and the row says which rate', calls.find((c) => c.fn === 'raise_account_fee').args.p_row.vat_rate, 16)
  ok('...with no rate typed into the engine', !/exclVat \* VAT_RATE|VAT_RATE \* 100/.test(engine))
}
{
  /* THE FIRM'S DAY, WHEREVER IT RUNS. 23:30 UTC on 30 September is half past one on 1 October in Johannesburg:
     the dispute's day window has to open at 22:00 UTC, whatever the runtime's own zone. */
  const db = fakeDb()
  await chargeItemWith(db, { ...base, itemId: '3', actionCode: 'dispute', description: 'ONE', at: new Date('2026-09-30T23:30:00Z') })
  const windows = db.log.selects.filter((x) => x.filter === 'gte:incurred_at').map((x) => x.val)
  ok('the day allowance is counted on the Johannesburg day', windows.includes('2026-09-30T22:00:00.000Z'))
  ok('...never on the runtime\'s local midnight', !/setHours\(0, 0, 0, 0\)/.test(engine))
}
{
  const schema = read('supabase/schema.sql')
  const at = schema.lastIndexOf('create or replace function public.raise_account_fee(')
  const fn = at < 0 ? '' : schema.slice(at, schema.indexOf('end $$;', at))
  ok('raise_account_fee is in the schema', fn.length > 400)
  ok('...it holds the account before it counts', fn.indexOf('pg_advisory_xact_lock') > 0 && fn.indexOf('pg_advisory_xact_lock') < fn.indexOf('select count(*) into v_now'))
  ok('...and counts before it writes', fn.indexOf("return 'stale'") > 0 && fn.indexOf("return 'stale'") < fn.indexOf('insert into public.account_fees'))
  ok('...as the caller, under the same policy the insert had', /security invoker/.test(fn))
}

/* Printed LAST: it used to be printed two thirds of the way down, so the total left out everything after it. */
console.log(`\n${pass} passed, ${failures.length} failed`)
for (const f of failures) console.log(`  FAIL ${f}`)
process.exit(failures.length ? 1 : 0)
