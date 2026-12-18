/**
 * OPENING THE MAILBOX PULLS ALL OF IT, NOT A SECTION (S26 · Raptor H24, 18 Dec).
 *
 * Stephan: "my emails are downloading in sections... I click refresh and then it comes in again if I haven't checked
 * it for 3 days. Make it so that it all downloads immediately the moment that I open it." The loop is
 * `catchUp` (src/lib/mailCatchUp.ts), run here against a made-up server; the two screens that pull a mailbox are then
 * read back to see that both use it and neither asks the route by itself.
 *
 * Run: node --import ./scripts/qa/tsresolve.mjs scripts/qa/check-mail-catch-up.mjs
 */
import { readFileSync } from 'node:fs'
import { catchUp, BUSY_LIMIT_MS, BUSY_WAIT_MS, CATCH_UP_LIMIT_MS } from '../../src/lib/mailCatchUp.ts'

let passed = 0
const failures = []
const ok = (name, cond) => { if (cond) passed += 1; else failures.push(name) }

/** A server that gives these answers in order, and a clock that only moves when the loop waits (or `tick` says). */
function server(answers, tick = 0) {
  let t = 0
  let calls = 0
  let rounds = 0
  const waits = []
  const deps = {
    call: async () => {
      t += tick
      const a = answers[Math.min(calls, answers.length - 1)]
      calls += 1
      if (a === 'throw') throw new Error('offline')
      return a
    },
    wait: async (ms) => { waits.push(ms); t += ms },
    now: () => t,
  }
  return { deps, onRound: () => { rounds += 1 }, get calls() { return calls }, get rounds() { return rounds }, waits }
}
const more = { ok: true, more: true }
const done = { ok: true, more: false }
const busy = { ok: true, alreadyRunning: true }

{ /* Three days away: it asks until the server stops saying more, however many rounds that is. */
  const s = server([...Array(57).fill(more), done])
  const r = await catchUp(s.deps, s.onRound)
  ok('a backlog of 57 rounds is pulled to the end', r === 'caught-up' && s.calls === 58)
  ok('...the list is redrawn as every round lands', s.rounds === 58)
  ok('...with no waiting between rounds', s.waits.length === 0)
}
{ /* The fault itself: the header got the mailbox first, so the mail screen is told alreadyRunning. */
  const s = server([busy, busy, more, more, done])
  const r = await catchUp(s.deps, s.onRound)
  ok('told somebody else is reading it, it waits and asks again', r === 'caught-up' && s.calls === 5)
  ok('...a few seconds each time', s.waits.length === 2 && s.waits.every((w) => w === BUSY_WAIT_MS))
}
{ const s = server([done])
  ok('nothing new is one call', (await catchUp(s.deps, s.onRound)) === 'caught-up' && s.calls === 1) }
{ const s = server([more, { ok: false }])
  ok('an error stops it', (await catchUp(s.deps, s.onRound)) === 'failed' && s.calls === 2) }
{ const s = server([more, 'throw'])
  ok('being offline stops it', (await catchUp(s.deps, s.onRound)) === 'failed' && s.calls === 2) }
{ const s = server([busy])
  const r = await catchUp(s.deps, s.onRound)
  ok('a mailbox that stays taken is left after the limit', r === 'gave-up' && s.waits.length === Math.floor(BUSY_LIMIT_MS / BUSY_WAIT_MS) + 1) }
{ const s = server([more], 45_000)
  const r = await catchUp(s.deps, s.onRound)
  ok('a mailbox that never finishes does not pull for ever', r === 'gave-up' && s.calls === Math.floor(CATCH_UP_LIMIT_MS / 45_000) + 1) }
{ /* The busy limit is per spell of waiting, not the sum of them. */
  const spell = Array(40).fill(busy)
  const s = server([...spell, more, ...spell, done])
  ok('two separate waits do not add up to giving up', (await catchUp(s.deps, s.onRound)) === 'caught-up') }

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')
const lib = read('src/lib/mailCatchUp.ts')
const page = read('src/pages/mail/MailPage.tsx')
const menu = read('src/components/layout/MessagesMenu.tsx')
const route = read('api/_lib/email/sync.ts')
ok('the mail screen pulls through the shared loop', /await catchUpMailbox\(token,/.test(page))
ok('the header envelope pulls through the shared loop', /await catchUpMailbox\(token,/.test(menu))
ok('...and neither asks the sync route by itself', !/['"`]\/api\/email\/sync['"`]/.test(page) && !/['"`]\/api\/email\/sync['"`]/.test(menu))
ok('one pull per tab: a second caller joins the one going', /running \?\?= catchUp\(/.test(lib))
ok('the route still answers the three ways the loop reads',
  /alreadyRunning: true/.test(route) && /more: result\.more/.test(route) && /res\.status\(400\)/.test(route))

if (failures.length) { console.error(`check-mail-catch-up: ${failures.length} failed\n  ✗ ${failures.join('\n  ✗ ')}`); process.exit(1) }
console.log(`check-mail-catch-up: ${passed} passed, 0 failed`)
