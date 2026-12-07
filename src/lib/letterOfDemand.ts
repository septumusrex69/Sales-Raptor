/**
 * THE LETTER OF DEMAND BUILDER (Raptor · Handover 16, S13 -- Ryno, 3 Nov; simplified Raptor · Handover 22, 3 Dec).
 *
 * Ryno built this as a page of its own and asked for it inside Raptor: "under clients ... a plus new letter".
 * It is for an outside client who wants a letter of demand as a service. What he asked for and what stays:
 *
 *  - the CLIENT found by typing, "like Google search", and the DEBTOR found on that client's book, or by
 *    the account's reference -- "and then it will fetch all the information";
 *  - "or you can manually enter all the information": nothing has to come from Raptor;
 *  - send it from Raptor to the debtor's email, "controlled from which email address", or download it and
 *    send it yourself.
 *
 * WHAT CHANGED ON 3 DEC (Stephan): this letter and the one the collections workflow attaches "should look
 * exactly the same and have the same format and everything ... Let's simplify things." A first pass kept
 * this letter's own wording, its invoice table and its acknowledgement-of-receipt page in the new format,
 * and he sent it back: "The first one that you made was fine ... Now you're complicating things." Asked, he
 * chose the IDENTICAL letter: same four sections, same words, no invoice table, no acknowledgement page,
 * and a form that asks only for the debtor, the client, the balance, the deadline and the reference. So
 * the letter is letterFormat.ts's demandLetter(), the very function the workflow's is built from, and the
 * only difference is his second answer: the debtor pays THE CLIENT'S account, not the firm's trust account.
 *
 * THIS FILE IS THE PURE HALF: the letter's state, what is missing, what an account fills in. No DOM, no
 * database, so check-letter-demand can break each rule and watch it fail. The page is
 * src/pages/letters/LetterOfDemandPage.tsx; drawing the PDF is letterPdf.ts.
 */
import type { LetterDocument, Span } from './letterDocument.js'
import { demandLetter } from './letterFormat.js'

export interface LetterState {
  date: string
  debtor: string
  client: string
  /** The outstanding balance, as typed: "R106,000.00", "106000". */
  amount: string
  /** The day payment is due, written out: "10 November 2026". Seven days from the letter unless changed. */
  deadline: string
  /** What the debtor quotes when paying: Raptor's account number where the letter came from an account. */
  ref: string
  /** Where it was filled from, when it was: the client, and the debtor's account on that client's book. */
  clientId: string | null
  accountId: string | null
}

/** The days a new letter gives. The deadline is a date on the letter, and the form can change it. */
export const STANDARD_DAYS = 7

/** "3 November 2026": the date as the letter prints it. The caller passes the FIRM's day (clockNow), never the machine's. */
export function letterDate(d: Date): string {
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Johannesburg' })
}

export function freshLetter(today: Date): LetterState {
  return {
    date: letterDate(today), debtor: '', client: '', amount: '', ref: '',
    deadline: letterDate(new Date(today.getTime() + STANDARD_DAYS * 86_400_000)), clientId: null, accountId: null,
  }
}

/* ------------------------------------------- money ------------------------------------------- */

/** "R106,000.00", "106000", "R 1 234,50"? -- digits and one decimal point; anything else is ignored. */
export function parseAmount(t: string | null | undefined): number | null {
  const c = String(t ?? '').replace(/[^\d.-]/g, '')
  if (!c || c === '.' || c === '-') return null
  const n = parseFloat(c)
  return Number.isFinite(n) ? n : null
}

/** Ryno's format: R106,000.00. */
export function formatAmount(n: number): string {
  return `R${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** The amount the letter demands, or null while nothing readable is typed. */
export function amountDue(s: Pick<LetterState, 'amount'>): number | null {
  return parseAmount(s.amount)
}

/* ------------------------------------------- what is missing ------------------------------------------- */

/**
 * WHAT IS STILL TO FILL IN, in the form's own words. Not a refusal: a person may download anyway, with the
 * gaps in [brackets]. Sending is different (below).
 */
export function missingFor(s: LetterState): string[] {
  const need: [keyof LetterState, string][] = [['debtor', 'Debtor'], ['client', 'Client'], ['date', 'Date of letter'],
    ['deadline', 'Payment deadline'], ['ref', 'Payment reference']]
  const m = need.filter(([k]) => !String(s[k] ?? '').trim()).map(([, label]) => label)
  if (amountDue(s) === null) m.push('Outstanding balance')
  return m
}

/**
 * NOTHING GOES TO A DEBTOR WITH A HOLE IN IT. A download is a draft the person still holds and can fix; an
 * email is the letter of demand, served. So sending waits for everything the letter needs -- the same list,
 * with no "send anyway".
 */
export function sendBlockers(s: LetterState): string[] {
  return missingFor(s)
}

export function fileName(s: Pick<LetterState, 'debtor' | 'date'>): string {
  const safe = (t: string) => t.replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim()
  return `Letter of Demand - ${safe(s.debtor) || 'Debtor'} - ${safe(s.date) || 'undated'}.pdf`
}

/* ------------------------------------------- from Raptor ------------------------------------------- */

/** One account on a client's book, as the debtor search lists it. */
export interface DebtorChoice {
  id: string
  companyId: string
  accountNumber: string | null
  clientReference: string | null
  debtorFirstName: string | null
  debtorSurname: string | null
  debtorKind: 'individual' | 'company'
  capitalHandedOver: number | null
  /** account_balances.balance where it has been worked out; null otherwise. */
  balance: number | null
}

/** A company's name is in the surname column (debtor_kind 'company'); a person's is first name and surname. */
export function debtorDisplayName(d: Pick<DebtorChoice, 'debtorFirstName' | 'debtorSurname' | 'accountNumber'>): string {
  const name = [d.debtorFirstName, d.debtorSurname].filter((x) => x && x.trim()).join(' ').trim()
  return name || d.accountNumber || 'Unnamed account'
}

/**
 * WHAT AN ACCOUNT FILLS IN, and what it does not: the debtor, the reference to pay with (Raptor's own
 * account number: the client's reference is shared by thousands of accounts, see CLAUDE.md's letters), and
 * the balance -- what Raptor has worked out, else the capital handed over. The date, the deadline and the
 * client are left as they are, and every one of them can still be changed by hand.
 */
export function fillFromAccount(s: LetterState, d: DebtorChoice): LetterState {
  const amount = d.balance ?? d.capitalHandedOver
  return {
    ...s, accountId: d.id, debtor: debtorDisplayName(d), ref: d.accountNumber ?? s.ref,
    amount: amount === null ? s.amount : formatAmount(amount),
  }
}

/** Typing in the reference box: an exact account number or client reference finds the account. */
export function matchesReference(d: Pick<DebtorChoice, 'accountNumber' | 'clientReference'>, typed: string): boolean {
  const t = typed.trim().toLowerCase()
  if (!t) return false
  return [d.accountNumber, d.clientReference].some((x) => (x ?? '').trim().toLowerCase() === t)
}

/**
 * CLIENTS, AS YOU TYPE ("like Google search ... until I get the client who I want"): a name starting with
 * what was typed first, then one with a word starting with it, then one containing it anywhere; the code
 * counts too. Ten at most.
 */
export function rankClients<T extends { name: string; code?: string | null }>(all: T[], typed: string, limit = 10): T[] {
  const q = typed.trim().toLowerCase()
  if (!q) return []
  const score = (c: T): number => {
    const n = c.name.toLowerCase()
    const code = (c.code ?? '').toLowerCase()
    if (n.startsWith(q) || code === q) return 0
    if (n.split(/[\s(),.-]+/).some((w) => w.startsWith(q)) || code.startsWith(q)) return 1
    if (n.includes(q)) return 2
    return 9
  }
  return all.map((c) => [score(c), c] as const).filter(([s]) => s < 9)
    .sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, limit).map(([, c]) => c)
}

/* ------------------------------------------- who may send from where ------------------------------------------- */

/**
 * SEND FROM: your own mailbox, or the firm's central one (legal@, chosen under Settings -> Central mailbox).
 * The central mailbox speaks for the firm, so only the people who speak to debtors for clients may use it:
 * an Administrator and the client liaisons. Anybody else sends from their own mailbox, which is still
 * "controlled from which email address" -- theirs. The server holds the same rule (api/_lib/email/send.ts).
 */
export const CENTRAL_MAILBOX_ROLES = ['Administrator', 'Liaison', 'Liaison Manager'] as const

export function maySendFromCentral(role: string | null | undefined): boolean {
  return !!role && (CENTRAL_MAILBOX_ROLES as readonly string[]).includes(role)
}

/** The covering email the letter goes with. Plain, short, and the letter says the rest. */
export function coveringEmail(s: LetterState): { subject: string; body: string } {
  const due = amountDue(s)
  const debtor = s.debtor.trim(); const client = s.client.trim(); const deadline = s.deadline.trim()
  return {
    subject: `Letter of demand: ${debtor || 'your account'}${client ? ` (on behalf of ${client})` : ''}`,
    body: [
      'Dear Sirs / Madams,',
      `Please find attached our letter of demand on behalf of ${client || 'our client'}${due === null ? '' : `, for ${formatAmount(due)}`}.`
        + `${deadline ? ` Payment is due by ${deadline}.` : ''}`,
      'Please contact us if you have any questions about the account.',
      'Kind regards',
    ].join('\n\n'),
  }
}

/* ------------------------------------------- the letter, as a document ------------------------------------------- */

/** Who signs for the firm and how to reach it: Settings, as the collections notices print them. */
export interface LetterFirm {
  firmName?: string | null
  signatoryName?: string | null
  signatoryTitle?: string | null
  phone?: string | null
  email?: string | null
}

const FIRM_NAME = 'Bredell Ferreira'
const FIRM_PHONE = '012 348 2156'
const FIRM_EMAIL = 'info@bredellferreira.co.za'

/** What a detail prints as while it is empty, so a gap is seen rather than sent as a blank. */
export const PLACEHOLDERS = { date: '[Date]', debtor: '[Debtor]', client: '[Client]', amount: '[Amount]', deadline: '[Deadline]', ref: '[Reference]' } as const

/**
 * THE LETTER: demandLetter() with the form's values in it. FILLED HERE, NOT BY THE MERGE VOCABULARY --
 * there is no account behind a letter typed by hand -- so the caller draws it unfilled.
 *
 * WHAT IT DOES NOT SAY, because nothing typed into the form can back it: the date the account was handed
 * over and what has been paid since (an outside client's debtor has no history here), and the rate interest
 * runs at -- 2% a month is the term of an agreement Raptor has read; for an outside client's nobody has.
 *
 * PAID TO THE CLIENT (Stephan, 3 Dec, asked where the debtor pays on this letter: "the client's account").
 * The firm is not collecting this debt, only demanding it, so its trust account is not on the letter.
 */
export function demandDocument(s: LetterState, firm: LetterFirm = {}): LetterDocument {
  const due = amountDue(s)
  const show = (k: 'date' | 'debtor' | 'client' | 'deadline' | 'ref') => s[k].trim() || PLACEHOLDERS[k]
  const firmName = firm.firmName?.trim() || FIRM_NAME
  const email = firm.email?.trim() || FIRM_EMAIL
  const signer = firm.signatoryName?.trim()
  return demandLetter({
    date: show('date'), reference: show('ref'), debtor: show('debtor'), client: show('client'),
    balance: due === null ? PLACEHOLDERS.amount : formatAmount(due), deadline: show('deadline'),
    payment: {
      intro: 'Pay directly into the creditor’s bank account, as reflected on its invoices and statements.',
      rows: [
        { label: 'Pay to', value: show('client') },
        { label: 'Payment reference', value: show('ref'), strong: true },
        { label: 'Proof of payment', value: `${email} (on the day of payment)` },
      ],
    },
    contact: `${firmName} | ${firm.phone?.trim() || FIRM_PHONE} | ${email}`,
    signatory: signer
      ? { name: signer, role: [firm.signatoryTitle?.trim(), firmName].filter(Boolean).join(' | ') }
      : { name: firmName },
  })
}

/** Every word on a document, in reading order: what a screen reader is given beside the drawn pages, and what a check reads. */
export function documentText(doc: LetterDocument): string {
  const out: string[] = []
  const join = (spans: Span[]) => spans.map((x) => x.text).join('')
  for (const blk of doc.blocks) {
    if (blk.kind === 'heading' || blk.kind === 'paragraph' || blk.kind === 'signature') out.push(join(blk.spans))
    else if (blk.kind === 'list') out.push(...blk.items.map(join))
    else if (blk.kind === 'table') out.push(...blk.rows.map((r) => r.map((c) => join(c.spans)).filter((x) => x.trim()).join(' · ')))
  }
  return out.filter((x) => x.trim()).join('\n')
}
