/**
 * THE FIRM'S LETTER FORMAT, WRITTEN ONCE (Raptor · Handover 22, Stephan, 3 Dec).
 *
 * A letter of demand is made in two places: Raptor's own, attached by the collections workflow to a
 * company debtor, and the builder under Clients, for an outside client who wants a letter of demand as
 * a service. Stephan, sending the specimen this file is drawn from: "they should look exactly the same
 * and have the same format and everything ... currently it's just a little bit too busy. Let's simplify
 * things." And: "after we've simplified this, we're going to look at the rest of the letters" -- so the
 * pieces are here, by what they ARE on the page, for the other notices to take up.
 *
 * WHAT THE FORMAT IS: one line of date and references; who it is to; a short title with one line under
 * it; numbered sections; the amount and the deadline in two shaded tiles, because those are the two
 * things the reader must not miss; facts as ruled label/value rows, never a boxed grid; a choice as a
 * paragraph that opens with its name in bold; the signatory in three lines with no rule to sign on (it
 * goes by email); and the reference with the page number at the foot of every page.
 *
 * NO RUNTIME IMPORTS, ON PURPOSE. scripts/letters/build.mjs is run by plain node and imports this file
 * as it stands, and so does the builder in the browser. That is what keeps the two letters one format:
 * there is no second copy of a tile or a heading size to drift. check-letter-format holds both to it.
 */
import type { Block, LetterDocument, ParagraphBlock, Span, TableBlock, TableCell } from './letterDocument.js'

/** Arial on screen, Helvetica in the PDF (letterPdf's standard faces): the specimen's plain sans-serif. */
export const FORMAT_DEFAULTS: LetterDocument['defaults'] = {
  font: 'Arial, Helvetica, sans-serif', size: 10, colour: '#1f2937', lineHeight: 1.4,
}
/** The shade behind the two tiles. Pale enough to photocopy as paper, dark enough to read as a panel. */
export const TILE_FILL = '#f1f3f5'
export const TITLE_PT = 18
export const SECTION_PT = 12
const TILE_LABEL_PT = 8
const TILE_VALUE_PT = 16
const SMALL_PT = 9

type Text = string | Span[]
const spansOf = (x: Text): Span[] => (typeof x === 'string' ? [{ text: x }] : x)
const cellOf = (x: Text, over: Partial<TableCell> = {}): TableCell => ({ spans: spansOf(x), ...over })

/** An ordinary paragraph. */
export function para(text: Text, over: Partial<ParagraphBlock> = {}): ParagraphBlock {
  return { kind: 'paragraph', spans: spansOf(text), ...over }
}

/** "12 March 2027 | Our reference: BNP0015 | Account: 01EF3F" -- one line, where the old strip was four rows. */
export function referenceLine(parts: string[]): ParagraphBlock {
  return para(parts.filter((x) => x.trim()).join(' | '), { spacing: { after: 2 } })
}

/** Who it is to and how it was delivered, on lines of one paragraph. */
export function addressee(lines: string[]): ParagraphBlock {
  return para(lines.filter((x) => x.trim()).join('\n'), { spacing: { after: 4 } })
}

/** The title, and the one line that says what kind of demand this is. */
export function title(text: string, subtitle?: string): Block[] {
  return [
    { kind: 'heading', level: 1, spans: [{ text, size: TITLE_PT }], spacing: { after: subtitle ? 1.5 : 4 } },
    ...(subtitle ? [para([{ text: subtitle, bold: true }], { spacing: { after: 4 } })] : []),
  ]
}

/** A numbered section. The number is the renderer's, so a section added in the middle renumbers the rest. */
export function section(text: string): Block {
  return { kind: 'heading', level: 2, numbered: true, spans: [{ text, size: SECTION_PT }] }
}

/**
 * TWO SHADED TILES: the amount, and the day it is due.
 *
 * A table of three columns whose middle one is empty and unshaded -- that is the gap between the tiles.
 * Kept together, because a tile on one page and its neighbour on the next is half an answer.
 */
export function tiles(left: { label: string; value: string }, right: { label: string; value: string }): TableBlock {
  const tile = (x: { label: string; value: string }): TableCell => cellOf([
    { text: `${x.label.toUpperCase()}\n`, bold: true, size: TILE_LABEL_PT },
    { text: x.value, bold: true, size: TILE_VALUE_PT },
  ], { fill: TILE_FILL })
  return {
    kind: 'table', borders: 'none', widths: [49, 2, 49], keepTogether: true,
    rows: [[tile(left), cellOf(''), tile(right)]], spacing: { after: 1.5 },
  }
}

/** Facts, as ruled rows of label and value. `strong` prints the value in bold (the payment reference). */
export function facts(rows: { label: string; value: Text; strong?: boolean }[], widths: [number, number] = [32, 68]): TableBlock {
  return {
    kind: 'table', borders: 'rows', widths,
    rows: rows.map((r) => [
      cellOf(r.label),
      cellOf(r.strong && typeof r.value === 'string' ? [{ text: r.value, bold: true }] : r.value),
    ]),
  }
}

/** What may follow, step by step: the step's name in bold, what it is beside it. Smaller, as the specimen sets it. */
export function steps(rows: { step: string; text: string }[]): TableBlock {
  return {
    kind: 'table', borders: 'rows', widths: [26, 74],
    rows: rows.map((r) => [
      cellOf([{ text: r.step, bold: true, size: SMALL_PT }]),
      cellOf([{ text: r.text, size: SMALL_PT }]),
    ]),
  }
}

/** A choice the reader has: its name in bold, then what to do. */
export function option(name: string, text: Text): ParagraphBlock {
  return para([{ text: `${name}: `, bold: true }, ...spansOf(text)])
}

/**
 * Yours faithfully, and who is behind it. No rule to sign on: these go by email, and an empty signature
 * line on an emailed letter reads as a letter nobody signed. Kept with the name, so "Yours faithfully"
 * never ends a page alone.
 */
export function signOff(x: { name: string; role?: string; agentOf?: string; delivery?: string }): Block[] {
  return [
    para('Yours faithfully', { keepWithNext: true, spacing: { after: 4 } }),
    para([
      { text: x.name, bold: true, size: SMALL_PT },
      { text: [x.role ?? '', x.agentOf ? `Duly authorised agent of ${x.agentOf}` : ''].filter(Boolean).map((l) => `\n${l}`).join(''), size: SMALL_PT },
    ]),
    ...(x.delivery ? [para([{ text: x.delivery, size: SMALL_PT }])] : []),
  ]
}

/** The document itself: the format's type and colour, and the reference with the page number at every foot. */
export function formatted(blocks: Block[], foot?: string): LetterDocument {
  return { defaults: { ...FORMAT_DEFAULTS }, ...(foot ? { runningFoot: foot } : {}), blocks }
}

/* ------------------------------------------------------------------ the letter of demand */

/** Everything a letter of demand says that is not the same on every one. A value may be a merge field. */
export interface DemandLetter {
  date: string
  reference: string
  /** The creditor's own account number, where there is one. */
  account?: string
  debtor: string
  /** "By email, with notification by SMS", where the sender knows how it goes. */
  delivery?: string
  client: string
  balance: string
  deadline: string
  /** Rows under the tiles, after Creditor. */
  facts?: { label: string; value: string }[]
  /** What follows "We demand payment by the deadline above." -- the interest the agreement provides for. */
  interest?: string
  payment: { intro: string; rows: { label: string; value: string; strong?: boolean }[] }
  contact: string
  signatory: { name: string; role?: string }
  deliveryNote?: string
}

/**
 * THE LETTER OF DEMAND, ONCE. Stephan, 3 Dec, of the two-page letter this draws: "The first one that you
 * made was fine, it's nice" -- and, of a second version for the builder under Clients with its own
 * wording, invoice table and acknowledgement page, "now you're complicating things". Asked, he chose the
 * identical letter for both. So there is one function and both callers pass it values: the collections
 * workflow passes merge fields (scripts/letters/build.mjs), the builder passes what was typed into its
 * form. The only thing that differs is where the debtor pays -- the firm's trust account on Raptor's own,
 * the client's account on a letter written as a service -- which is why `payment` is the caller's.
 */
export function demandLetter(x: DemandLetter): LetterDocument {
  return formatted([
    referenceLine([x.date, `Our reference: ${x.reference}`, x.account ? `Account: ${x.account}` : '']),
    addressee([`The Directors / ${x.debtor}`, x.delivery ?? '']),
    ...title('LETTER OF DEMAND',
      'Final notice before possible liquidation proceedings and personal liability of directors and sureties'),
    para('Dear Sirs / Madams'),
    para(`We act on behalf of ${x.client} and are duly authorised to issue this formal demand to the `
      + 'company and its directors.'),
    section('Outstanding debt and demand'),
    tiles({ label: 'Outstanding balance', value: x.balance }, { label: 'Payment deadline', value: x.deadline }),
    facts([{ label: 'Creditor', value: x.client }, ...(x.facts ?? [])], [42, 58]),
    para('The outstanding balance is due and payable in full. We demand payment by the deadline above.'
      + (x.interest ? ` ${x.interest}` : '')),
    section('How to resolve this matter'),
    option('Settle the account', 'Pay the full outstanding amount using the banking details in section 4.'),
    option('Propose a payment arrangement', 'Submit a written proposal with amounts and dates, together '
      + 'with the latest management accounts or bank statements. No arrangement is binding until confirmed '
      + 'by us in writing.'),
    option('Dispute the debt', 'Submit the grounds and supporting documents in writing. We will '
      + 'investigate and provide a written finding.'),
    para('Where the National Credit Act applies, this is also a notice under section 129(1)(a). The '
      + 'company may refer the agreement to a debt counsellor, alternative dispute resolution agent, '
      + 'consumer court or ombud with jurisdiction, as applicable. Please respond within 10 business days '
      + 'of delivery. Statutory enforcement requirements remain applicable.'),
    /* Page 2 opens here, as the specimen's does: the heading, its sentence and the six steps read together. */
    { kind: 'pagebreak' },
    section('Consequences of non-payment'),
    para(`If payment is not received by ${x.deadline} and no alternative resolution is agreed, the `
      + 'creditor may instruct its attorneys to pursue the following steps, where legally applicable:'),
    steps([
      { step: 'Credit bureau listing', text: 'Report the company against its registration number to '
        + 'registered credit bureaus, subject to applicable requirements.' },
      { step: 'Statutory demand', text: 'Serve a demand under section 345 of the Companies Act 61 of 1973. '
        + 'Failure to comply within three weeks may result in the company being deemed unable to pay its '
        + 'debts, if statutory requirements are met.' },
      { step: 'Liquidation', text: 'Apply to the High Court to wind up the company. If granted, control of '
        + 'its assets may pass to a liquidator.' },
      { step: 'Directors’ liability', text: 'Section 22 of the Companies Act 71 of 2008 prohibits '
        + 'reckless trading. Where warranted, an application under section 424 of the 1973 Act may seek '
        + 'personal liability against those knowingly party to reckless trading.' },
      { step: 'Sureties', text: 'This demand also applies to persons who signed as surety and co-principal '
        + 'debtor. The creditor may pursue them personally; assets may be attached and sold through lawful '
        + 'enforcement.' },
      { step: 'Legal costs', text: 'Claim reasonable legal and collection costs to the extent legally '
        + 'recoverable.' },
    ]),
    section('Payment instructions'),
    para([{ text: x.payment.intro, size: SMALL_PT }], { spacing: { after: 1.5 } }),
    facts(x.payment.rows),
    para([{ text: 'Contact: ', bold: true }, { text: `${x.contact}\nQuote ${x.reference} in all correspondence. `
      + 'We prefer to resolve this matter without court proceedings.' }]),
    ...signOff({ name: x.signatory.name, role: x.signatory.role, agentOf: x.client, delivery: x.deliveryNote }),
  ], `${x.reference} | Page {{page}}`)
}
