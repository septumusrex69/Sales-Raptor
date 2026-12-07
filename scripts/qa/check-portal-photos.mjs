/**
 * A MONTH'S PHOTOGRAPHS ARE NOT LAST MONTH'S (S23 · Raptor H21, 29 Nov).
 *
 * Stephan: "the pictures that were supposed to set for the month for the backgrounds was the same pictures used for
 * last month. I mean, can't we have some new shit?" There were 24 photographs, so a 30-day month could not help
 * repeating the last one, and "Fill the empty days" drafted each day off photoOfTheDay with no idea what last month
 * showed. Holds: enough photographs that two months never meet, every one distinct and South African in its place,
 * the 40/35/25 mix (Stephan, 31 Oct), and draftMonthRows skipping what was used last month or already this month.
 *
 * Run: node --import ./scripts/qa/tsresolve.mjs scripts/qa/check-portal-photos.mjs
 */
import { PORTAL_PHOTOS, PORTAL_ROTATION, draftMonthRows, photoOfTheDay } from '../../src/lib/portalPhotos.ts'

let pass = 0
const failures = []
const ok = (name, v) => { if (v === true) pass += 1; else failures.push(name) }

const days = (y, m) => Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() },
  (_, i) => `${y}-${String(m).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`)

ok(`enough photographs that two 31-day months never share one (${PORTAL_PHOTOS.length} of 62)`, PORTAL_PHOTOS.length >= 62)
ok('every photograph is distinct (id and image)', new Set(PORTAL_PHOTOS.map((p) => p.id)).size === PORTAL_PHOTOS.length
  && new Set(PORTAL_PHOTOS.map((p) => p.photo)).size === PORTAL_PHOTOS.length)
ok('every one has the fields the credit and the card need', PORTAL_PHOTOS.every((p) =>
  /^[\w-]{11}$/.test(p.id) && /^photo-\d+-[0-9a-f]+$/.test(p.photo) && p.by && p.user && p.title && p.place
  && /^\d+ × \d+$/.test(p.size) && p.line && p.line.length <= 140))
const share = (k) => PORTAL_PHOTOS.filter((p) => p.kind === k).length / PORTAL_PHOTOS.length
ok(`the mix stays near 40 nature / 35 people / 25 city (${[share('Nature'), share('People'), share('City')].map((x) => Math.round(x * 100)).join('/')})`,
  Math.abs(share('Nature') - 0.40) <= 0.05 && Math.abs(share('People') - 0.35) <= 0.05 && Math.abs(share('City') - 0.25) <= 0.05)
ok('the rotation holds every photograph once', PORTAL_ROTATION.length === PORTAL_PHOTOS.length
  && new Set(PORTAL_ROTATION).size === PORTAL_PHOTOS.length)

/* November as Stephan saw it: filled straight off the rotation. December is then filled knowing November. */
const nov = days(2026, 11).map((d) => photoOfTheDay(d).id)
const dec = draftMonthRows(days(2026, 12), nov).map((r) => r.photo_id)
ok('a month filled after another shares none of its photographs', dec.every((id) => !nov.includes(id)))
ok('...and repeats none inside itself', new Set(dec).size === dec.length)
ok('...one row a day, drafted, none approved', dec.length === 31
  && draftMonthRows(days(2026, 12), nov).every((r, i) => r.day === days(2026, 12)[i] && r.approved_at === null))

/* Days already set this month count as used too, so a half-approved month is not filled with its own repeats. */
const kept = draftMonthRows(days(2026, 12).slice(0, 8), nov).map((r) => r.photo_id)
const rest = draftMonthRows(days(2026, 12).slice(8), [...nov, ...kept]).map((r) => r.photo_id)
ok("the month's own days are not repeated by the fill", rest.every((id) => !kept.includes(id) && !nov.includes(id)))

/* When nothing fresh is left the rotation's own choice comes back rather than nothing. */
const all = PORTAL_PHOTOS.map((p) => p.id)
const spent = draftMonthRows(['2027-01-05'], all)
ok('with every photograph used, a day still gets the rotation\'s photograph', spent[0].photo_id === photoOfTheDay('2027-01-05').id)

/* TURNED DOWN IS NEVER (Stephan, 2 Dec: "if I don't agree with anything, it should go and look for other ones"). */
/* Three: with 64 photographs, three turned down still leaves a 31-day month after a 30-day one without a repeat (61). */
const turnedDown = dec.slice(0, 3)
const again = draftMonthRows(days(2026, 12), nov, turnedDown).map((r) => r.photo_id)
ok('a rejected photograph is never drafted', again.every((id) => !turnedDown.includes(id)))
ok('...not even when every other photograph has been used', draftMonthRows(['2027-01-05'], all, turnedDown)
  .every((r) => !turnedDown.includes(r.photo_id)))
ok('...and the rest of the month still repeats nothing', new Set(again).size === again.length)
const swap = draftMonthRows(['2026-12-14'], dec, [dec[13]])[0].photo_id
ok("a day's replacement is new to the month and not the one turned down", swap !== dec[13] && !dec.includes(swap))

if (failures.length) {
  console.error(`check-portal-photos: ${failures.length} failed, ${pass} passed\n  ✗ ${failures.join('\n  ✗ ')}`)
  process.exit(1)
}
console.log(`check-portal-photos: ${pass} passed, 0 failed`)
