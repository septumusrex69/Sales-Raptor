/**
 * A tab that outlived a deploy reloads, and nothing that breaks while it reloads is a bug alert (Raptor H22, 3 Dec).
 *
 * The firm was emailed "undefined is not an object (evaluating 'e._result.default')": Vite's cancelled preload error
 * hands React.lazy nothing in the moment before the reload lands. staleChunk.reloadUnderWay names that moment.
 *
 *   node --experimental-strip-types --import ./scripts/qa/tsresolve.mjs scripts/qa/check-stale-chunk.mjs
 */
import fs from 'node:fs'

let failed = 0
let passed = 0
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) passed++; else { failed++; console.log(`FAIL ${name}\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`) }
}

const store = new Map()
globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, String(v)) } }
let reloads = 0
globalThis.window = { location: { reload: () => { reloads++ } } }
const { isStaleChunkError, reloadOnceForStaleChunk, reloadUnderWay, RELOAD_WINDOW_MS } = await import('../../src/lib/staleChunk.ts')

check('nothing is under way on a fresh tab', reloadUnderWay(1_000_000), false)
check('a missing screen reloads the page', [reloadOnceForStaleChunk(1_000_000), reloads], [true, 1])
check('...and from then a reload is under way', reloadUnderWay(1_000_500), true)
check('...so it does not reload twice', [reloadOnceForStaleChunk(1_001_000), reloads], [false, 1])
check('...and it is over once the window has passed', reloadUnderWay(1_000_000 + RELOAD_WINDOW_MS), false)
check('the missing file itself is still known by its message', isStaleChunkError(new Error('Importing a module script failed.')), true)
check('...and the lazy screen that came back empty is NOT called one by its words (it is told by the moment)',
  isStaleChunkError(new TypeError("undefined is not an object (evaluating 'e._result.default')")), false)

const reporter = fs.readFileSync('src/lib/errorReporter.ts', 'utf8')
check('no bug alert is sent while the page is reloading', /if \(reloadUnderWay\(\)\) return/.test(reporter), true)
check('...checked before anything is sent', reporter.indexOf('if (reloadUnderWay()) return') < reporter.indexOf('sent.add(key)'), true)
const boundary = fs.readFileSync('src/components/ErrorBoundary.tsx', 'utf8')
check('and no red box is drawn in that moment', /!isStaleChunkError\(this\.state\.error\) && reloadUnderWay\(\)\) return null/.test(boundary), true)

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
