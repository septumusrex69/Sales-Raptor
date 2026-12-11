/**
 * One bug, one email.
 *
 * The alert is only useful while people read it, and they stop reading it the day it sends forty
 * copies of the same thing. So the fingerprint must call two reports of the same bug the same --
 * across deploys, record ids and amounts -- and still tell two different bugs apart.
 *
 *   node --experimental-strip-types --import ./scripts/qa/tsresolve.mjs scripts/qa/check-error-alert.mjs
 */
import fs from 'node:fs'
import { fingerprint, recordError, errorCeiling, MAX_ALERTS_PER_HOUR, MAX_STRANGER_ROWS_PER_HOUR } from '../../api/_lib/errorAlert.ts'

let pass = 0
const failures = []
const check = (name, ok) => { if (ok) pass++; else failures.push(name) }

const stack = (hash, line) =>
  `TypeError: x is undefined\n    at AccountDetail (https://sales-raptor.vercel.app/assets/AccountDetail-${hash}.js:${line}:17)`
const base = { source: 'render', message: "TypeError: Cannot read properties of undefined (reading 'balance')" }

check('same bug, next deploy (new chunk hash, moved line)',
  fingerprint({ ...base, stack: stack('D8EMq2SC', 120) }) === fingerprint({ ...base, stack: stack('Zx91KkQa', 131) }))
check('same bug, different record id in the message',
  fingerprint({ source: 'promise', message: 'Account 3f2a1c9e-1111-2222-3333-444455556666 not found' })
    === fingerprint({ source: 'promise', message: 'Account 9b8c7d6e-aaaa-bbbb-cccc-ddddeeeeffff not found' }))
check('same bug, different amount', fingerprint({ source: 'window', message: 'Bad total 1200' }) === fingerprint({ source: 'window', message: 'Bad total 37' }))
check('different message is a different bug', fingerprint(base) !== fingerprint({ ...base, message: 'TypeError: other' }))
check('same message from a different component is a different bug',
  fingerprint({ ...base, stack: stack('a', 1) }) !== fingerprint({ ...base, stack: stack('a', 1).replace('AccountDetail', 'LeadDetail') }))
check('render vs promise are kept apart', fingerprint(base) !== fingerprint({ ...base, source: 'promise' }))

// Unconfigured (no database, no Resend key) must not throw: a broken reporter would hide bugs.
delete process.env.ERROR_ALERT_RESEND_KEY
const origError = console.error
console.error = () => {}
const r = await recordError(null, { ...base })
console.error = origError
check('unconfigured: records nothing, emails nothing, does not throw', r.emailed === false)

// THE HOURLY CEILING (Raptor H22). A stranger sending a different message each time is not one bug.
const rows = (n, signedIn) => Array.from({ length: n }, () => ({ user_id: signedIn ? 'u' : null }))
check('a quiet hour stores and emails', errorCeiling([], false).store && errorCeiling([], false).email)
check('the eleventh distinct error in an hour is not emailed', errorCeiling(rows(MAX_ALERTS_PER_HOUR, true), true).email === false)
check('...the tenth still is', errorCeiling(rows(MAX_ALERTS_PER_HOUR - 1, true), true).email === true)
check('a stranger past the ceiling is not stored', errorCeiling(rows(MAX_STRANGER_ROWS_PER_HOUR, false), false).store === false)
check('...one under it is', errorCeiling(rows(MAX_STRANGER_ROWS_PER_HOUR - 1, false), false).store === true)
check('a signed-in person is always stored', errorCeiling(rows(500, false), true).store === true)
check('signed-in rows do not use up the strangers\' allowance', errorCeiling(rows(500, true), false).store === true)
const src = fs.readFileSync(new URL('../../api/_lib/errorAlert.ts', import.meta.url), 'utf8')
check('recordError asks the ceiling before it inserts', src.indexOf('errorCeiling((lastHour') > 0 && src.indexOf('errorCeiling((lastHour') < src.indexOf("const { error } = await admin.from('error_reports').insert("))
check('...and the email waits on it', /if \(!isNew \|\| !mayEmail\) return \{ emailed: false \}/.test(src))

// A DEACTIVATED PERSON'S TOKEN (Raptor H22): every server route goes through requireCaller.
const auth = fs.readFileSync(new URL('../../api/_lib/auth.ts', import.meta.url), 'utf8')
const rc = auth.slice(auth.indexOf('export async function requireCaller'), auth.indexOf('TWO KINDS OF ADMINISTRATOR'))
check('requireCaller refuses an Inactive profile', /profile\?\.status === 'Inactive'\) return null/.test(rc) && /from\('profiles'\)\.select\('status'\)/.test(rc))

console.log(`${pass} passed, ${failures.length} failed`)
for (const f of failures) console.log(`  !! ${f}`)
process.exit(failures.length ? 1 : 0)
