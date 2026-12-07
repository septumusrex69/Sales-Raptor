/**
 * THE SIGNER IS WALKED THROUGH THE DOCUMENT (Stephan, 3 Dec -- src/lib/signingGuide.ts).
 *
 * What is held here: every answer the signer can give has a place in the drawn agreement; the walk
 * is in the agreement's order; Next never strands somebody at the signature with a required box
 * empty; no marker reaches a reader; and none of it leaks into the renderer everything else shares.
 *
 * Run: node --import ./scripts/qa/tsresolve.mjs scripts/qa/check-signing-guide.mjs
 */
import { readFileSync } from 'node:fs'
import { blankLetter, letterToHtml } from '../../src/lib/letterDocument.ts'
import { mandateBlanks, mandateDocument, STANDARD_SCALE } from '../../src/lib/mandate.ts'
import { withFilled } from '../../src/lib/signingBlanks.ts'
import {
  guideProgress, guideStops, hasStrayMarkers, initialsOf, isAnswered, nextStop, SIGN_STOP, slotHtml, slotValues,
} from '../../src/lib/signingGuide.ts'

let passed = 0, failed = 0
const ok = (name, cond, detail = '') => {
  if (cond) passed += 1
  else { failed += 1; console.log(`  ✗ ${name}${detail ? `\n    ${detail}` : ''}`) }
}

const doc = { ...blankLetter(), blocks: mandateDocument({ party: 'company', clientName: 'Abc Cricket', commission: { kind: 'scale', bands: STANDARD_SCALE } }).blocks }
const blanks = mandateBlanks('company')
const draw = (filled) => letterToHtml(doc, { filled: true, values: slotValues(withFilled({}, blanks, filled), blanks, filled), signed: null })

const empty = draw({})
const stops = guideStops(blanks, empty)
ok('every box the mandate asks has a stop', stops.length === blanks.filter((b) => b.kind !== 'total').length, `${stops.length} stops`)
ok('...and each one is drawn somewhere in the agreement', stops.every((k) => empty.includes(`${k}`)),
  stops.filter((k) => !empty.includes(`${k}`)).join(', '))
const order = stops.map((k) => empty.indexOf(`${k}`))
ok('the walk is in the order the agreement asks', order.every((at, i) => i === 0 || at > order[i - 1]))

const html = slotHtml(empty, blanks, stops[1])
ok('no marker reaches the reader', !hasStrayMarkers(html))
ok('an empty place shows its label where the answer goes', html.includes('data-slot="mandate_reg_no"') && />Company registration number<\/span>/.test(html))
ok('...and reads as empty', /class="sign-slot is-empty[^"]*" data-slot="mandate_reg_no"/.test(html))
ok('an optional one is marked so', /class="sign-slot is-empty is-optional[^"]*" data-slot="mandate_vat_no"/.test(html))
ok('exactly the stop being asked is ringed', (html.match(/is-active/g) ?? []).length === (html.match(new RegExp(`data-slot="${stops[1]}"`, 'g')) ?? []).length
  && new RegExp(`is-active" data-slot="${stops[1]}"`).test(html))

const some = { mandate_reg_no: '2019/1 <b>&', mandate_tel: '012 000 0000' }
const filledHtml = slotHtml(draw(some), blanks, null)
ok('an answer is drawn in its place', /is-answered" data-slot="mandate_tel"[^>]*>012 000 0000<\/span>/.test(filledHtml))
ok('...escaped by the renderer, not passed through as markup', filledHtml.includes('2019/1 &lt;b&gt;&amp;') && !filledHtml.includes('2019/1 <b>'))
ok('an unanswered mandate box is a place, not the dash a signed copy draws', !/data-slot="mandate_vat_no"[^>]*>—</.test(filledHtml))
ok('a signer typing a marker cannot forge a place', !slotHtml(draw({ mandate_tel: 'mandate_bank_account1' }), blanks, null)
  .match(/data-slot="mandate_bank_account"[^>]*>1</))

/* THE WALK */
ok('Start goes to the first place', nextStop(stops, blanks, {}, null) === stops[0])
ok('Next goes forward one, optional boxes included', nextStop(stops, blanks, {}, stops[0]) === stops[1])
const last = stops[stops.length - 1]
const firstRequired = stops.find((k) => blanks.find((b) => b.key === k)?.required)
ok('from the last place, Next goes back for a required box still empty', nextStop(stops, blanks, {}, last) === firstRequired)
const all = Object.fromEntries(blanks.filter((b) => b.required).map((b) => [b.key, 'x']))
ok('...and to the signature once none is', nextStop(stops, blanks, all, last) === SIGN_STOP)
ok('a document with nothing to fill in starts at the signature', nextStop([], [], {}, null) === SIGN_STOP)
const p0 = guideProgress(blanks, {}), p1 = guideProgress(blanks, all)
ok('progress counts required answers only', p0.done === 0 && p0.of === blanks.filter((b) => b.required).length && p1.done === p1.of)
ok('whitespace is not an answer', !isAnswered(blanks[0], { [blanks[0].key]: '   ' }))

/* INITIALS, made rather than asked for */
ok('initials are the first letter of each word', initialsOf('sam  van der Example') === 'SVDE')
ok('...four at most', initialsOf('A B C D E F').length === 4)
ok('...and punctuation is not a letter', initialsOf("O'Neil-Smith, J.") === 'OJ')
ok('...nothing from nothing', initialsOf('   ') === '')

/* AND NONE OF IT IS IN THE RENDERER, OR ON A SIGNED COPY */
const plain = letterToHtml(doc, { filled: true, values: withFilled({}, blanks, some), signed: null })
ok('the shared renderer draws no slot of its own', !/data-slot|sign-slot/.test(plain) && !hasStrayMarkers(plain))
const renderer = readFileSync(new URL('../../src/lib/letterDocument.ts', import.meta.url), 'utf8')
ok('...and does not know the guide exists', !/signingGuide|sign-slot|\\uE00/.test(renderer))
const page = readFileSync(new URL('../../src/pages/sign/SignPage.tsx', import.meta.url), 'utf8')
ok('a signed copy is drawn without slots', /values: open \? slotValues\(merged, request\.blanks, filled\) : merged/.test(page)
  && /if \(!request \|\| !open\) return raw/.test(page))
ok('the sheet is fitted with zoom, never a transform', /zoom \}\}/.test(page) && !/style=\{\{[^}]*transform/.test(page))
ok('the initials are made from the name', /const initialsMark = accepting \? null : inkImage\(initialsOf\(signer\), 90, false\)/.test(page)
  && !/Your initials/.test(page))
ok('a typed signature is drawn from the name at the moment of signing', /signMode === 'type' \? inkImage\(signer\.trim\(\), 150, true\) : signature/.test(page))
ok('a missing answer takes the signer to it', /setStop\(short\[0\]\.key\)/.test(page))
ok('an acceptance still draws nothing', /stop === SIGN_STOP && \(<>\s*\{request\?\.mode !== 'accept' && \(<>/.test(page))

console.log(`check-signing-guide: ${failed === 0 ? '' : `${failed} FAILED, `}${passed} passed${failed === 0 ? ', 0 failed' : ''}`)
process.exit(failed === 0 ? 0 : 1)
