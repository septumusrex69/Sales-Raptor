/**
 * THE SIGNER IS WALKED THROUGH THE DOCUMENT, NOT HANDED A FORM UNDER IT.
 *
 * Stephan, 3 Dec, of the mandate: "now you have to read through the whole document and then sign
 * at the bottom ... I think there's room for improvement there." Shown three ways it could work he
 * chose the one a client already knows from every other signing service: a Start button, and each
 * press of Next lands on the next place in the agreement ITSELF that needs an answer, ending on the
 * signature. The nineteen boxes of a mandate used to be one list below the document, so what a
 * client typed and where it landed were two different places on the screen.
 *
 * HOW A PLACE IN THE DOCUMENT IS FOUND. The letter is drawn by `letterToHtml`, which merges values
 * into text and knows nothing about a signer. Rather than teach the one renderer every caller
 * shares about signing, the VALUE carries its own address: each answer is merged wrapped in three
 * private-use characters, and the drawn HTML is then read once for them and each wrapped run
 * becomes a `<span data-slot="key">`. The renderer, the parse and the PDF never see any of it --
 * `slotValues` and `slotHtml` are only ever called by the signing page, on its own copy.
 *
 * PRIVATE-USE CHARACTERS, because nothing a person types and nothing Windows-1252 holds is one, so
 * a debtor's own text can never be mistaken for a marker; and they pass through `esc` untouched,
 * so the markers survive the renderer's escaping while everything between them is still escaped.
 */
import type { Blank } from './signingBlanks.ts'

const OPEN = ''
const SEP = ''
const CLOSE = ''
const SLOT = new RegExp(`${OPEN}([^${SEP}${CLOSE}]*)${SEP}([^${CLOSE}]*)${CLOSE}`, 'g')

/** A total adds itself up and is shown; nobody is walked to it. */
const asked = (b: Blank) => b.kind !== 'total'

/** What a signer has actually answered: the dash a mandate draws for "nothing" is not an answer. */
export function isAnswered(blank: Blank, filled: Record<string, string>): boolean {
  return (filled[blank.key] ?? '').trim() !== ''
}

/**
 * The merged values, with every answer the signer can give wrapped in its own address.
 *
 * `merged` is what `withFilled` returned, so the DISPLAY of each answer -- a date in words, an
 * amount with its rand sign, a mandate's dash -- is already decided there and is not decided again
 * here. An unanswered box is wrapped EMPTY rather than left out, which is what keeps its line in
 * the document: an optional field with no value is otherwise removed with its whole line, and a
 * line that is not there cannot be walked to.
 */
export function slotValues(
  merged: Record<string, string>,
  blanks: Blank[],
  filled: Record<string, string>,
): Record<string, string> {
  const out = { ...merged }
  for (const b of blanks) {
    if (!asked(b)) continue
    const shown = isAnswered(b, filled) ? (merged[b.key] ?? '') : ''
    out[b.key] = `${OPEN}${b.key}${SEP}${shown}${CLOSE}`
  }
  return out
}

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/**
 * The drawn document, with each wrapped answer turned into something that can be pointed at.
 *
 * An empty slot shows its LABEL, in the document, where the answer will go -- the signer reads
 * "Company registration number" in the box that wants it rather than a blank rule and a guess.
 * The text between the markers was escaped by the renderer already and is passed through as it
 * is; the label is ours and is escaped here.
 */
export function slotHtml(
  html: string,
  blanks: Blank[],
  active: string | null,
): string {
  const byKey = new Map(blanks.map((b) => [b.key, b]))
  return html.replace(SLOT, (_all, key: string, shown: string) => {
    const b = byKey.get(key)
    const empty = shown === ''
    const cls = ['sign-slot', empty ? 'is-empty' : 'is-answered',
      b && !b.required ? 'is-optional' : '', key === active ? 'is-active' : ''].filter(Boolean).join(' ')
    const text = empty ? attr(b?.label ?? key) : shown
    return `<span class="${cls}" data-slot="${attr(key)}" role="button" tabindex="0">${text}</span>`
  })
}

/** A marker that reached the page undrawn is a bug a signer would see as boxes: there are none. */
export function hasStrayMarkers(html: string): boolean {
  return html.includes(OPEN) || html.includes(SEP) || html.includes(CLOSE)
}

/**
 * The order the signer is walked in: the order the answers appear in the AGREEMENT.
 *
 * Read off the drawn document, not off the list of blanks -- the list is in the order somebody
 * declared the fields, and a walk that jumps from clause 2 to the last page and back is worse than
 * the form it replaced. A blank the document never draws still has to be answered if it is
 * required, so it comes after the ones that are drawn, in the list's own order.
 */
export function guideStops(blanks: Blank[], slotted: string): string[] {
  const at = (key: string) => slotted.indexOf(`${OPEN}${key}${SEP}`)
  const askedOf = blanks.filter(asked)
  const drawn = askedOf.filter((b) => at(b.key) >= 0).sort((a, b) => at(a.key) - at(b.key))
  const undrawn = askedOf.filter((b) => at(b.key) < 0)
  return [...drawn, ...undrawn].map((b) => b.key)
}

/** The last stop is always the signature. It is not a blank, so it has a name of its own. */
export const SIGN_STOP = '__sign__'

/**
 * Where Next goes from here.
 *
 * FORWARD, ONE AT A TIME, optional boxes included: a client with a second contact person should
 * meet the box that asks for one. What it does NOT do is strand somebody at the signature with a
 * required box unanswered behind them -- from the last blank, Next goes back to the first required
 * one still empty before it goes to the signature, which is the whole difference between a guide
 * and a list with a button.
 */
export function nextStop(
  stops: string[],
  blanks: Blank[],
  filled: Record<string, string>,
  from: string | null,
): string {
  const i = from === null ? -1 : stops.indexOf(from)
  if (i + 1 < stops.length) return stops[i + 1]
  const byKey = new Map(blanks.map((b) => [b.key, b]))
  const missed = stops.find((k) => {
    const b = byKey.get(k)
    return !!b && b.required && !isAnswered(b, filled)
  })
  return missed ?? SIGN_STOP
}

/** How far along: required answers given, of required answers asked. The signature is one more. */
export function guideProgress(blanks: Blank[], filled: Record<string, string>): { done: number; of: number } {
  const required = blanks.filter((b) => asked(b) && b.required)
  return { done: required.filter((b) => isAnswered(b, filled)).length, of: required.length }
}

/**
 * The initials for the foot of every page, taken from the name instead of asked for.
 *
 * The page used to ask for a second drawing. Stephan chose one box: the initials are the first
 * letter of each word of the name the signer gave, which is what initials are. Four at most -- a
 * company's full registered name typed where a person's was asked would otherwise run off the foot.
 */
export function initialsOf(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean)
    .map((w) => w.replace(/[^\p{L}]/gu, '').charAt(0).toUpperCase())
    .filter(Boolean).slice(0, 4).join('')
}
