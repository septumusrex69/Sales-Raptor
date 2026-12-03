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

/**
 * Who it is to, with the number that identifies them BESIDE the name (Stephan, 3 Dec: "Johannes Petrus van der
 * Westhuizen, identity number ..., not at the top, because his name is already there").
 *
 * THE NUMBER IS A SPAN OF ITS OWN, AND IT ENDS ITS LABEL WITH A COLON. 97% of the book has no identity number, and a
 * span that is a label and an unanswered optional field is removed whole (messageTemplates.withoutOptional) -- comma,
 * label and all -- so the line reads "Johannes van der Westhuizen" and never "Johannes van der Westhuizen, Identity
 * number:". Written as one span with the name, the name would go with it.
 */
export function addresseeWithNumber(name: string, label: string, field: string, delivery?: string): ParagraphBlock {
  return para([
    { text: name, bold: true },
    { text: `, ${label}: ${field}` },
    ...(delivery ? [{ text: `\n${delivery}` }] : []),
  ], { spacing: { after: 5 } })
}

/** The title in the middle of the page, and the one line under it that says what kind of notice this is. */
export function title(text: string, subtitle?: string): Block[] {
  return [
    { kind: 'heading', level: 1, align: 'center', spans: [{ text, size: TITLE_PT }], spacing: { after: subtitle ? 1.5 : 4 } },
    ...(subtitle ? [para([{ text: subtitle, bold: true }], { align: 'center', spacing: { after: 5 } })] : []),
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
 *
 * "REPRESENTATIVE OF", NOT "DULY AUTHORISED AGENT OF" (Stephan, 3 Dec): "Don't say verified agent on behalf of
 * Lord Farquad, just say like representative." One plain word under the signatory, on every letter.
 */
export function signOff(x: { name: string; role?: string; agentOf?: string; delivery?: string }): Block[] {
  return [
    para('Yours faithfully', { keepWithNext: true, spacing: { after: 4 } }),
    para([
      { text: x.name, bold: true, size: SMALL_PT },
      { text: [x.role ?? '', x.agentOf ? `Representative of ${x.agentOf}` : ''].filter(Boolean).map((l) => `\n${l}`).join(''), size: SMALL_PT },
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

/* ------------------------------------------------------------------ the section 129 notice */

/**
 * WHERE TO PAY, AS ONE SHADED BLOCK: the trust account in three columns over two rows, the reference in bold, and the
 * one instruction that matters ("only this account") above it. Small type, because it is reference rather than
 * reading; every field the old ruled rows carried is still here.
 */
export function payBlock(): Block[] {
  const cell = (label: string, value: string, strong = false): TableCell => cellOf([
    { text: `${label.toUpperCase()}\n`, bold: true, size: TILE_LABEL_PT },
    { text: value, bold: strong, size: SMALL_PT },
  ], { fill: TILE_FILL })
  return [
    para([{ text: 'Pay only into our legal practitioner trust account. ', bold: true, size: SMALL_PT },
      { text: 'Do not pay any other account. Email proof of payment to {{firm_email}} on the day you pay.', size: SMALL_PT }],
    { spacing: { after: 1.5 }, keepWithNext: true }),
    {
      kind: 'table', borders: 'none', widths: [34, 33, 33], keepTogether: true, spacing: { after: 2 },
      rows: [
        [cell('Bank', '{{firm_bank_name}}'), cell('Branch code', '{{firm_bank_branch}}'), cell('Account number', '{{firm_bank_account}}')],
        [cell('Account name', '{{firm_bank_holder}}'), cell('Payment reference', '{{case_number}}', true), cellOf('', { fill: TILE_FILL })],
      ],
    },
  ]
}

/**
 * THE SECTION 129 NOTICE IN THE SAME FORMAT (Raptor · Handover 22, Stephan, 3 Dec). The letter of demand went
 * first and he said the rest would follow; then a section 129 went to a test debtor and "it came out as the
 * old section 129. It should also edit things there." So it is drawn from the same pieces: the reference line,
 * the two tiles, ruled facts, options in bold, the plain sign-off.
 *
 * THE LAW IN IT IS NOT REWORDED. Every statutory sentence -- the four referral bodies, the ten and twenty
 * business days, section 130, reinstatement, in duplum -- is the old notice's, word for word; what changed is
 * the layout around it. The identity / registration number stays a paragraph of its own, because that is the
 * block documentWithoutOptional removes when the book has no number (97% of it).
 */
export function section129Letter(who: 'individual' | 'company'): LetterDocument {
  const co = who === 'company'
  const w = co
    ? {
      dear: 'Dear Sirs / Madams', default: 'The company is in default under its agreement, and the full balance is due and payable.',
      rights: 'What the company may do: its rights under section 129(1)(a)',
      refer: 'The National Credit Act entitles the company to refer this agreement to a debt counsellor registered with the National Credit Regulator (0860 627 627, www.ncr.org.za), the ombud with jurisdiction (the National Financial Ombud Scheme South Africa, credit division: 0860 800 900, www.nfosa.co.za), an alternative dispute resolution agent accredited in terms of the Act, the consumer court of the company’s province, or the National Consumer Tribunal, so that the parties may resolve any dispute or agree a plan to bring the payments up to date.',
      within: 'If the company intends to make such a referral it must do so within 10 (ten) business days of the date this notice is delivered.',
      direct: 'The company may also deal with us directly',
      directIntro: 'The company does not have to make a referral. It may resolve this matter with us on any of the following bases:',
      settle: 'Payment of {{balance}} settles the account in full. A settlement figure to the intended date of payment is available on request.',
      arrange: 'Send it in writing with amounts and dates, together with the company’s latest management accounts or bank statements. Nothing is agreed until we confirm it in writing.',
      dispute: 'If the amount is wrong, or the company is not liable, tell us in writing with the grounds and supporting documents. We will give a written finding.',
      reinstate: 'The company may also bring the agreement up to date. At any time before the creditor has cancelled the agreement the company may reinstate it by paying all amounts that are overdue, together with the creditor’s permitted default charges and the reasonable costs of enforcement to the date of payment.',
      next: 'What happens if the company does not respond',
      nextIntro: 'Once the company has not responded within 10 (ten) business days of delivery, and has been in default for at least 20 (twenty) business days, the creditor may approach a court in terms of Section 130 to enforce the agreement. That may result in:',
      steps: [
        { step: 'Credit bureau listing', text: 'Reported to the registered credit bureaus against the company’s registration number.' },
        { step: 'Summons', text: 'Issued and served on the company at its registered office or its principal place of business.' },
        { step: 'Judgment', text: 'Granted against the company for the full {{balance}}, plus interest, and recorded against its name.' },
        { step: 'The company’s assets', text: 'A warrant of execution allows the sheriff to attach and sell the company’s movable or immovable property.' },
        { step: 'Legal costs', text: 'Reasonable legal and collection costs are claimed and added to what is owed.' },
      ],
      avoid: 'The company can avoid all of this. Contact {{collector_name}} on {{collector_phone}} or {{collector_email}} before {{respond_by}}, quoting reference {{case_number}}. We would rather agree something workable than litigate.',
      close: 'We intend to settle this matter amicably and appreciate the company’s cooperation in doing the same.',
    }
    : {
      dear: 'Dear {{debtor_name}}', default: 'You are in default under your agreement with the creditor, and the full outstanding balance is due and payable.',
      rights: 'What you may do: your rights under section 129(1)(a)',
      refer: 'The National Credit Act entitles you to refer this agreement to a debt counsellor registered with the National Credit Regulator (0860 627 627, www.ncr.org.za), the ombud with jurisdiction (the National Financial Ombud Scheme South Africa, credit division: 0860 800 900, www.nfosa.co.za), an alternative dispute resolution agent accredited in terms of the Act, your province’s consumer court, or the National Consumer Tribunal, so that the parties may resolve any dispute or agree a plan to bring the payments up to date, at no cost to you.',
      within: 'If you intend to make such a referral you must do so within 10 (ten) business days of the date this notice is delivered to you.',
      direct: 'You may also deal with us directly',
      directIntro: 'You do not have to make a referral. You may resolve this matter with us on any of the following bases:',
      settle: 'Payment of {{balance}} settles the account in full. A settlement figure to your intended date of payment is available on request.',
      arrange: 'Tell us in writing what you can afford and when, with proof of income for the last three months and a breakdown of your expenses.',
      dispute: 'If the amount is wrong, or you are not liable, tell us in writing with your reasons and supporting documents. We will give you a written finding.',
      reinstate: 'You may also bring the agreement up to date. At any time before the creditor has cancelled the agreement you may reinstate it by paying all amounts that are overdue, together with the creditor’s permitted default charges and the reasonable costs of enforcement to the date of payment.',
      next: 'What happens if you do not respond',
      nextIntro: 'Once you have not responded within 10 (ten) business days of delivery, and have been in default for at least 20 (twenty) business days, the creditor may approach a court in terms of Section 130 to enforce the agreement. That may result in:',
      steps: [
        { step: 'Credit bureau listing', text: 'Your default is reported to the registered credit bureaus, where every credit provider who assesses you can see it.' },
        { step: 'Summons', text: 'Issued and served on you at your home or your place of work.' },
        { step: 'Judgment', text: 'Granted against you for the full {{balance}}, plus interest, and recorded against your name.' },
        { step: 'Your possessions', text: 'A warrant of execution allows the sheriff to attach and sell your movable or immovable property.' },
        { step: 'Your salary', text: 'An emoluments attachment order requires your employer to deduct before you are paid.' },
        { step: 'Legal costs', text: 'Reasonable legal and collection costs are added to what you already owe.' },
      ],
      avoid: 'You can avoid all of this. Contact {{collector_name}} on {{collector_phone}} or {{collector_email}} before {{respond_by}}, quoting reference {{case_number}}. We would rather agree something workable with you than litigate.',
      close: 'We intend to settle this matter amicably and appreciate your cooperation in doing the same.',
    }

  return formatted([
    referenceLine(['{{today}}', 'Our reference: {{case_number}}', 'Account: {{account_number}}']),
    co ? addresseeWithNumber('The Directors / {{debtor_name}}', 'Registration number', '{{debtor_reg_no}}', 'By email, with notification by SMS')
      : addresseeWithNumber('{{debtor_name}}', 'Identity number', '{{debtor_id_masked}}', 'By email, with notification by SMS'),
    ...title('NOTICE IN TERMS OF SECTION 129(1)(a)', 'Read with section 130 of the National Credit Act 34 of 2005'),
    para(w.dear),
    para('We act on behalf of {{client_name}}, the creditor, and are duly authorised to issue this notice. This is a '
      + 'formal legal notice. Please read all of it.'),
    section(co ? 'The company’s default' : 'Your default'),
    tiles({ label: 'Outstanding balance', value: '{{balance}}' }, { label: 'Respond by', value: '{{respond_by}}' }),
    facts([
      { label: 'Creditor', value: '{{client_name}}' },
      { label: 'Account handed to us', value: '{{handover_date}}' },
      { label: 'Paid since handover', value: '{{paid_to_date}}' },
      { label: 'Position as at', value: '{{position_as_at}}' },
    ], [42, 58]),
    para(`${w.default} Interest accrues on the overdue amount at 2% per month, the maximum rate for incidental credit `
      + 'agreements under the National Credit Act, and will not exceed the limits set by Section 103(5) of the Act.'),
    section(w.rights),
    /* ONE PARAGRAPH, NOT A TABLE (Stephan, 3 Dec: "put that in a sentence rather than have like a little table thing
       going on there" -- and the notice onto two pages). The five bodies and their numbers are the same words. */
    para(`${w.refer} ${w.within}`),
    section(w.direct),
    para(w.directIntro),
    option('Settle the account', w.settle),
    option('Propose a payment arrangement', w.arrange),
    option('Dispute the debt', w.dispute),
    para(w.reinstate),
    section(w.next),
    /* IN COLUMNS (Stephan, 3 Dec, after seeing it as a paragraph: "put that in the column format"). The rights stay a
       paragraph; the consequences read better as a list of what happens. */
    para(w.nextIntro, { keepWithNext: true }),
    steps(w.steps),
    para(w.avoid),
    /* NO PAGE BREAK BEFORE IT ANY MORE (Stephan, 3 Dec: "let's try to put it in 2 pages"). The heading keeps with its
       sentence and the bank details stay in one piece, so the section moves whole if it does not fit. */
    section('How to pay'),
    /* ONE SMALL BLOCK (Stephan, 3 Dec: "do something else with the how to pay, like put it in a little block ... it
       doesn't have to be that much"). The six ruled rows became one shaded box -- the same shading as the two tiles at
       the top, so the two things a debtor acts on (what and by when; where to pay) look alike. Kept together: an
       account number on one page and its branch code on the next is how money goes astray. */
    ...payBlock(),
    /* NO CLOSING PLEASANTRY: "we would rather agree something workable than litigate" already said it, two
       paragraphs up, and the line it took was the one that pushed the signature onto a third page. */
    /* NO DELIVERY LINE: "By email, with notification by SMS" stands under the debtor's name at the top, and proof of
       sending is the filed email itself -- the line said it twice and cost the second page its signature. */
    ...signOff({ name: '{{signatory_name}}', role: '{{signatory_title}} | {{firm_name}}', agentOf: '{{client_name}}' }),
  ], '{{case_number}} | Page {{page}}')
}
