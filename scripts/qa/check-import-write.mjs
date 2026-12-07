/**
 * An import's rows are written so one slow or dropped request does not cost the run (S24 · Raptor H22).
 *
 * THE FIRM, 4 Dec: "debtor accounts, row 5500: canceling statement due to statement timeout. Taking the partial
 * import back out ALSO failed". importWrite.ts halves a part that timed out, re-sends one that never answered
 * (reading a duplicate of its own rows on the RE-SEND as "it had landed"), and throws anything else as it is.
 * The discard is asked for in parts until nothing remains. Every branch here, with a made-up insert.
 */
import { discardInParts, writeInParts, WriteFailed, WriteStopped, MIN_PART } from '../../src/lib/importWrite.ts'

let pass = 0
const failures = []
const check = (label, actual, expected) => {
  const a = JSON.stringify(actual); const e = JSON.stringify(expected)
  if (a === e) { pass += 1; return }
  failures.push(`${label}\n    expected ${e}\n    got      ${a}`)
}
const rows = (n) => Array.from({ length: n }, (_, i) => ({ id: i }))
const wait = async () => {}
const TIMEOUT = { message: 'canceling statement due to statement timeout' }
const said = async (f) => { try { await f(); return 'no error' } catch (e) { return e } }

/* ---------- the ordinary case ---------- */
{
  const sizes = []; const progress = []
  const n = await writeInParts(async (p) => { sizes.push(p.length); return { error: null } }, rows(1200), { size: 500, wait, onProgress: (w) => progress.push(w) })
  check('every row is written, in parts of the size asked', [n, sizes], [1200, [500, 500, 200]])
  check('...and progress is said after each part', progress, [500, 1000, 1200])
}

/* ---------- a part that timed out is halved, and nothing is written twice ---------- */
{
  const landed = []; const sizes = []
  const n = await writeInParts(async (p) => {
    sizes.push(p.length)
    if (p.length > 100) return { error: TIMEOUT }
    landed.push(...p.map((r) => r.id)); return { error: null }
  }, rows(450), { size: 400, wait })
  check('a timed-out part is sent again in halves until it fits', sizes.slice(0, 3), [400, 200, 100])
  check('...and every row lands exactly once, in order', [n, landed.length, new Set(landed).size, landed[0], landed[449]], [450, 450, 450, 0, 449])
  check('...staying small afterwards (what was slow once will be slow again)', Math.max(...sizes.slice(2)), 100)
}
{
  const e = await said(() => writeInParts(async () => ({ error: TIMEOUT }), rows(300), { size: 200, wait }))
  check('a part that times out even at the smallest size fails, naming its first row',
    [e instanceof WriteFailed, e.at, /statement timeout/.test(e.message)], [true, 0, true])
  check('the smallest part is small', MIN_PART <= 50, true)
}

/* ---------- a request that never answered ---------- */
{
  let calls = 0
  const n = await writeInParts(async () => { calls += 1; if (calls < 3) throw new TypeError('Failed to fetch'); return { error: null } }, rows(10), { size: 500, wait })
  check('a request that never answered is sent again until it does', [n, calls], [10, 3])
}
{
  /* The first send landed but its answer was lost: the re-send is refused as a duplicate of its own rows. */
  let calls = 0
  const n = await writeInParts(async () => {
    calls += 1
    if (calls === 1) throw new TypeError('Failed to fetch')
    return { error: { message: 'duplicate key value violates unique constraint "account_fees_pkey"' } }
  }, rows(10), { size: 500, wait })
  check('a duplicate of its own rows on the RE-SEND means the first send landed', [n, calls], [10, 2])
}
{
  const dup = { message: 'duplicate key value violates unique constraint "account_fees_pkey"' }
  const e = await said(() => writeInParts(async () => ({ error: dup }), rows(10), { size: 500, wait }))
  check('...but on a FIRST send a duplicate is the real error it always was', [e instanceof WriteFailed, /duplicate key/.test(e.message)], [true, true])
  let calls = 0
  const other = await said(() => writeInParts(async () => {
    calls += 1
    if (calls === 1) throw new TypeError('Failed to fetch')
    return { error: { message: 'duplicate key value violates unique constraint "debtor_accounts_swordfish_ref_idx"' } }
  }, rows(10), { size: 500, wait }))
  check('...and a duplicate of some OTHER key on a re-send is still an error (two accounts, one reference)', other instanceof WriteFailed, true)
}
{
  let calls = 0
  const e = await said(() => writeInParts(async () => { calls += 1; throw new TypeError('Failed to fetch') }, rows(10), { size: 500, wait }))
  check('a network that stays down gives up after a few tries', [e instanceof WriteFailed, calls], [true, 5])
}
{
  let calls = 0
  const bad = { message: 'null value in column "company_id" violates not-null constraint' }
  const e = await said(() => writeInParts(async () => { calls += 1; return { error: bad } }, rows(700), { size: 500, wait }))
  check('a refused row is not tried again', [e instanceof WriteFailed, e.at, calls], [true, 0, 1])
}
{
  let calls = 0
  const e = await said(() => writeInParts(async () => { calls += 1; return { error: null } }, rows(1000), { size: 500, wait, stopped: () => calls >= 1 }))
  check('Stop is honoured between parts', [e instanceof WriteStopped, calls], [true, 1])
}

/* ---------- taking a run back out, in parts ---------- */
{
  let left = 450; const limits = []
  const out = await discardInParts(async (limit) => {
    limits.push(limit)
    const n = Math.min(limit, left); left -= n
    return { data: { accounts: n, remaining: left, clients: left === 0 ? 3 : 0 }, error: null }
  })
  check('the discard is asked for until nothing remains', [out, limits.length], [{ accounts: 450, clients: 3 }, 3])
}
{
  let left = 300; const limits = []
  const out = await discardInParts(async (limit) => {
    limits.push(limit)
    if (limit > 50) return { data: null, error: TIMEOUT }
    const n = Math.min(limit, left); left -= n
    return { data: { accounts: n, remaining: left, clients: 0 }, error: null }
  })
  check('a part that times out is asked for again smaller', [out.accounts, limits.slice(0, 3)], [300, [200, 100, 50]])
}
{
  const e = await said(() => discardInParts(async () => ({ data: null, error: { message: 'Only an Administrator with the trust account can take an import back out.' } })))
  check('a refusal is said as it is', /Only an Administrator/.test(e.message), true)
  const stuck = await said(() => discardInParts(async () => ({ data: { accounts: 0, remaining: 12 }, error: null })))
  check('nothing going while something remains stops, rather than asking for ever', /12 accounts/.test(stuck.message), true)
}

if (failures.length) {
  console.error(failures.join('\n'))
  console.error(`check-import-write: ${pass} passed, ${failures.length} failed`)
  process.exit(1)
}
console.log(`check-import-write: ${pass} passed, 0 failed`)
