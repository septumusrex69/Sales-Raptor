/**
 * A SIGNED-IN PERSON'S REQUEST NEVER GOES OUT AS NOBODY'S.
 *
 * Stephan, 10 Dec: Raptor Mail said "your inbox is clear" over 1 323 messages. For a minute after
 * his iPad woke, every read went out carrying the public key in place of his login; row level
 * security answers that with no rows and no error, and the page believed it. `signedInFetch`
 * makes such a request wait for the login, and fail loudly if it cannot be had -- an error says
 * "could not be loaded", an empty list says "you have nothing".
 *
 * Run: node --import ./scripts/qa/tsresolve.mjs scripts/qa/check-signed-in-fetch.mjs
 */
import { readFileSync } from 'node:fs'
import { signedInFetch, NOT_SIGNED_IN_YET } from '../../src/lib/signedInFetch.ts'

let pass = 0
const failures = []
function check(name, actual, expected) {
  const a = JSON.stringify(actual)
  const b = JSON.stringify(expected)
  if (a === b) { pass += 1; return }
  failures.push(`${name}\n    expected ${b}\n    got      ${a}`)
}

const KEY = 'public-key'
const REST = 'https://x.supabase.co/rest/v1/user_emails?select=id'

/** A guard over a recording fetch. `tokens` is what each ask for the login answers, in order. */
function rig({ signedIn = true, tokens = [] } = {}) {
  const sent = []
  const state = { signedIn, asks: 0, slept: [] }
  const guarded = signedInFetch({
    fetch: async (input, init) => {
      sent.push(new Headers(init?.headers).get('Authorization'))
      return new Response('[]')
    },
    publicKey: KEY,
    signedIn: () => state.signedIn,
    token: async () => { const t = tokens[state.asks] ?? null; state.asks += 1; return t },
    sleep: async (ms) => { state.slept.push(ms) },
  })
  return { guarded, sent, state }
}
const asNobody = { headers: new Headers({ Authorization: `Bearer ${KEY}` }) }

{
  const { guarded, sent, state } = rig({ tokens: ['abc'] })
  await guarded(REST, { headers: new Headers({ Authorization: 'Bearer mine' }) })
  check('a request with a login on it goes as it is', sent, ['Bearer mine'])
  check('...and nobody is asked for one', state.asks, 0)
}
{
  const { guarded, sent } = rig({ tokens: ['abc'] })
  await guarded(REST, asNobody)
  check('a request going out as nobody takes the login instead', sent, ['Bearer abc'])
}
{
  const { guarded, sent } = rig({ tokens: ['abc'] })
  await guarded(REST, { headers: new Headers() })
  check('...and so does one with no Authorization at all', sent, ['Bearer abc'])
}
{
  const { guarded, sent, state } = rig({ tokens: [null, null, 'late'] })
  await guarded(REST, asNobody)
  check('a login that arrives late is waited for', sent, ['Bearer late'])
  check('...asked three times, with a gap before the second and third', [state.asks, state.slept.length], [3, 2])
}
{
  const { guarded, sent } = rig({ tokens: [] })
  let said = null
  try { await guarded(REST, asNobody) } catch (e) { said = e.message }
  check('with no login to be had it FAILS, in words', said, NOT_SIGNED_IN_YET)
  check('...and nothing was sent as nobody', sent, [])
}
{
  const { guarded, sent, state } = rig({ signedIn: false })
  await guarded(REST, asNobody)
  check('with nobody signed in the public key is right, and goes', sent, [`Bearer ${KEY}`])
  check('...unasked', state.asks, 0)
}
{
  const { guarded, sent, state } = rig({ tokens: [] })
  await guarded('https://x.supabase.co/auth/v1/token?grant_type=refresh_token', asNobody)
  check('the renewal itself is never held back', sent, [`Bearer ${KEY}`])
  check('...or it would wait on its own answer', state.asks, 0)
}
{
  const r = rig({ tokens: [null] })
  const going = r.guarded(REST, asNobody)
  r.state.signedIn = false
  await going
  check('signed out while waiting: it goes as nobody after all', r.sent, [`Bearer ${KEY}`])
}

/* And the client is actually built on it -- a guard nobody calls guards nothing. */
const client = readFileSync(new URL('../../src/lib/supabase.ts', import.meta.url), 'utf8')
check('supabase.ts builds the client on the guard', /global:\s*\{\s*fetch:\s*signedInFetch\(/.test(client), true)
check('...and tells it who is signed in from the auth client', /onAuthStateChange\(\(_event, session\) => \{ someoneSignedIn = !!session \}\)/.test(client), true)

if (failures.length) {
  console.log(`\n${failures.length} FAILED:\n`)
  for (const f of failures) console.log('  ✗ ' + f + '\n')
  process.exit(1)
}
console.log(`${pass} passed, 0 failed`)
console.log(`
A request from a signed-in person that is about to leave carrying the public key waits for the
login and goes with it; if the login cannot be had it fails in words. An empty answer from the
database is then always a real one -- the inbox that read "clear" over 1 323 messages was this.`)
