/**
 * AN IMPORTED ACCOUNT'S OPENING POSITION, READ OFF SWORDFISH'S PAYOVER DETAILS REPORT (Raptor H22, 2 Dec).
 *
 * The engine nets only its own allocations, and a payment Swordfish paid over has none -- so on an imported account
 * it held everything the account ever earned as still owing (DCR2181: the page R2 986,74, the engine R12 986,74).
 * Stephan sent the report that says what Swordfish TOOK from every payment, and confirmed how to read it:
 *
 *   Interest Retained    the interest taken. No VAT on interest.
 *   Legal Fee Retained   the Annexure B fees and the receipt fees taken, VAT included.
 *   Cost Retained        the two added.
 *   Payment To Client (Trust Direct) / (Client Direct)   what the client got: the capital. One or the other is
 *                        filled, by whether the money came through trust or was paid to the client directly.
 *   Refund To Debtor     an overpayment given back. It comes OUT of "Payment To Client After Cost Retained", which is
 *                        why that column is not the capital: on 4 400 rows it is the capital plus a refund.
 *
 * One row a payment; an account's opening is its rows added up. `set_swordfish_opening_taken` takes the three sums.
 *
 * NOTHING HERE GUESSES. A row that does not add up, a payment listed twice, a row with no account on it -- each
 * holds its account back with the reason, for a person. And an account is opened only where the report and Raptor
 * agree on how many Swordfish payments there were and what they came to: the report Stephan sent held nine of
 * DCR2181's ten, and opened on nine the account would have owed R1 000 more than it does.
 *
 * Pure: no database, no file reading. The report is real client data and is never committed -- this repository is
 * public. Rows arrive as readXlsx gives them, keyed on the report's own headings.
 */

/** One account's rows, added up. Amounts in rand, to the cent. */
export interface OpeningSums {
  reference: string
  payments: number
  /** Everything received, reversals netted. */
  received: number
  interestTaken: number
  feesTaken: number
  capitalPaid: number
  /** Overpayments Swordfish gave back to the debtor. Inside `received`; not capital, not a fee. */
  refunded: number
  /** Why this account is not opened without a person, in the firm's words. Empty: nothing wrong with its rows. */
  problems: string[]
}

export interface OpeningReport {
  accounts: OpeningSums[]
  /** Rows that belong to no account: no reference on them. */
  unplaced: number
  rows: number
}

const cents = (n: number): number => Math.round(n * 100 + (n >= 0 ? 1e-6 : -1e-6)) / 100
const num = (v: string | undefined): number | null => {
  const t = (v ?? '').trim()
  if (t === '' || t === 'None') return 0
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

const H = {
  reference: 'Swordfish Reference', id: 'Payover Payment ID', amount: 'Payment Amount',
  legal: 'Legal Fee Retained', interest: 'Interest Retained', cost: 'Cost Retained',
  afterCost: 'Payment To Client After Cost Retained', refund: 'Refund To Debtor',
  trustDirect: 'Payment To Client (Trust Direct)', clientDirect: 'Payment To Client (Client Direct)',
} as const

/** The headings the report must carry. Missing one is a different report, and it is refused whole. */
export function missingHeadings(row: Record<string, string> | undefined): string[] {
  return Object.values(H).filter((h) => !row || !(h in row))
}

/** Add the report up, account by account. */
export function openingSums(rows: Record<string, string>[]): OpeningReport {
  const by = new Map<string, OpeningSums & { ids: Set<string> }>()
  let unplaced = 0
  for (const r of rows) {
    const reference = (r[H.reference] ?? '').trim().toUpperCase()
    if (!reference) { unplaced += 1; continue }
    let a = by.get(reference)
    if (!a) {
      a = { reference, payments: 0, received: 0, interestTaken: 0, feesTaken: 0, capitalPaid: 0, refunded: 0, problems: [], ids: new Set() }
      by.set(reference, a)
    }
    const say = (p: string) => { if (!a!.problems.includes(p)) a!.problems.push(p) }
    const amount = num(r[H.amount]), legal = num(r[H.legal]), interest = num(r[H.interest])
    const cost = num(r[H.cost]), refund = num(r[H.refund])
    const trust = num(r[H.trustDirect]), direct = num(r[H.clientDirect])
    if (amount === null || legal === null || interest === null || cost === null || refund === null || trust === null || direct === null) {
      say('A row has a figure that is not a number.')
      continue
    }
    const id = (r[H.id] ?? '').trim()
    if (id) {
      if (a.ids.has(id)) { say('The same payment is listed twice.'); continue }
      a.ids.add(id)
    }
    /* THE ROW HAS TO ACCOUNT FOR ITSELF: what was received is what was retained, what went to the client and what
       went back to the debtor; and what was retained is the fees and the interest. A row that does not is not
       added up as though it did. */
    const toClient = cents(trust + direct)
    if (Math.abs(amount - cost - toClient - refund) > 0.011) say('A payment does not add up: retained, paid to the client and refunded do not come to the amount.')
    if (Math.abs(cost - legal - interest) > 0.011) say('A payment does not add up: fees and interest do not come to what was retained.')
    a.payments += 1
    a.received = cents(a.received + amount)
    a.interestTaken = cents(a.interestTaken + interest)
    a.feesTaken = cents(a.feesTaken + legal)
    a.capitalPaid = cents(a.capitalPaid + toClient)
    a.refunded = cents(a.refunded + refund)
  }
  const accounts = [...by.values()].map(({ ids: _ids, ...a }) => {
    if (a.interestTaken < 0 || a.feesTaken < 0 || a.capitalPaid < 0) {
      a.problems.push('More was reversed than was taken.')
    }
    return a
  }).sort((x, y) => x.reference.localeCompare(y.reference))
  return { accounts, unplaced, rows: rows.length }
}

export type OpeningVerdict =
  | { open: true }
  | { open: false; why: string }

/**
 * MAY THIS ACCOUNT BE OPENED ON THESE SUMS? Only where its rows are sound AND Raptor holds the same money from
 * Swordfish that the report does.
 *
 * THE TOTAL IS WHAT IS HELD AGAINST THE REPORT, NOT THE COUNT. The report lists a reversed payment as two rows that
 * net to nothing; Raptor holds it as one payment marked reversed and counts it as none. The counts differ on an
 * account where nothing is wrong; the money does not. The counts are still SAID, because "nine against ten" is how a
 * person sees at once that the report is a payment behind.
 */
export function openingVerdict(a: OpeningSums, raptor: { payments: number; paid: number } | null): OpeningVerdict {
  if (a.problems.length > 0) return { open: false, why: a.problems[0] }
  if (!raptor) return { open: false, why: 'Raptor has no account with this reference.' }
  if (Math.abs(raptor.paid - a.received) > 0.005) {
    return {
      open: false,
      why: `The report has ${a.payments} payment${a.payments === 1 ? '' : 's'} (R${a.received.toFixed(2)}) and Raptor holds `
        + `${raptor.payments} from Swordfish (R${raptor.paid.toFixed(2)}). Run the report again up to the cut-over, or look at the difference.`,
    }
  }
  return { open: true }
}

/** What Raptor holds for a reference, as `swordfish_opening_candidates` answers. */
export interface OpeningCandidate {
  reference: string
  accountId: string
  /** How many accounts answer to the reference. More than one is nobody's to guess between. */
  matches: number
  swordfishPayments: number
  swordfishPaid: number
  /** Raptor has split a payment on it: the opening is history. */
  hasSplit: boolean
  openingOn: string | null
  capitalHandedOver: number
}

/**
 * WHAT HAPPENS TO EACH ACCOUNT ON THE REPORT, decided before anything is sent. `open` and `again` are sent;
 * everything else is held back with its reason. The database decides again for itself (set_swordfish_openings) --
 * this is so the person sees the whole picture first, and so the list of what was held back can be handed on.
 */
export type OpeningState = 'open' | 'again' | 'rows' | 'no_account' | 'ambiguous' | 'split' | 'differs' | 'capital' | 'nothing'

export interface PlannedOpening extends OpeningSums {
  state: OpeningState
  why: string | null
  raptorPayments: number | null
  raptorPaid: number | null
}

export const OPENING_STATE: Record<OpeningState, string> = {
  open: 'Will be opened',
  again: 'Opened before, set again',
  differs: 'Report and Raptor differ',
  rows: 'A row does not add up',
  no_account: 'Not in Raptor',
  ambiguous: 'Two accounts, one reference',
  split: 'Raptor has split a payment',
  capital: 'More to the client than was handed over',
  nothing: 'Nothing taken',
}

export function planOpenings(report: OpeningReport, candidates: OpeningCandidate[]): PlannedOpening[] {
  const by = new Map(candidates.map((c) => [c.reference, c]))
  return report.accounts.map((a): PlannedOpening => {
    const c = by.get(a.reference) ?? null
    const base = { ...a, raptorPayments: c?.swordfishPayments ?? null, raptorPaid: c?.swordfishPaid ?? null }
    const held = (state: OpeningState, why: string): PlannedOpening => ({ ...base, state, why })
    if (a.problems.length > 0) return held('rows', a.problems.join(' '))
    if (!c) return held('no_account', 'Raptor has no account with this reference.')
    if (c.matches > 1) return held('ambiguous', `${c.matches} accounts in Raptor answer to this reference.`)
    if (c.hasSplit) return held('split', 'Raptor has already split a payment on this account, so its opening position cannot be reset.')
    const v = openingVerdict(a, { payments: c.swordfishPayments, paid: c.swordfishPaid })
    if (!v.open) return held('differs', v.why)
    if (a.capitalPaid > c.capitalHandedOver + 0.005) {
      return held('capital', `R${a.capitalPaid.toFixed(2)} went to the client and R${c.capitalHandedOver.toFixed(2)} of capital was handed over.`)
    }
    /* Every sum nought and nothing in Raptor either: the account is on the report and nothing was ever taken from
       it. There is nothing to set, and saying "opened" of it would count an account nothing happened to. */
    if (a.received === 0 && a.interestTaken === 0 && a.feesTaken === 0 && a.capitalPaid === 0) return held('nothing', 'Nothing was taken on this account.')
    return c.openingOn
      ? { ...base, state: 'again', why: `Opened before, as at ${c.openingOn}. It is set again from this report.` }
      : { ...base, state: 'open', why: null }
  })
}

export interface OpeningPlanSummary {
  open: number
  held: number
  received: number
  interestTaken: number
  feesTaken: number
  capitalPaid: number
  byState: Partial<Record<OpeningState, number>>
}

export function planSummary(plan: PlannedOpening[]): OpeningPlanSummary {
  const s: OpeningPlanSummary = { open: 0, held: 0, received: 0, interestTaken: 0, feesTaken: 0, capitalPaid: 0, byState: {} }
  for (const p of plan) {
    s.byState[p.state] = (s.byState[p.state] ?? 0) + 1
    if (p.state === 'open' || p.state === 'again') {
      s.open += 1
      s.received = cents(s.received + p.received)
      s.interestTaken = cents(s.interestTaken + p.interestTaken)
      s.feesTaken = cents(s.feesTaken + p.feesTaken)
      s.capitalPaid = cents(s.capitalPaid + p.capitalPaid)
    } else if (p.state !== 'nothing') s.held += 1
  }
  return s
}

/** What is sent: the accounts that may be opened, and only their sums. No names leave the browser this way. */
export function openingPayload(plan: PlannedOpening[]): Record<string, string | number>[] {
  return plan.filter((p) => p.state === 'open' || p.state === 'again').map((p) => ({
    reference: p.reference, received: p.received, interest_taken: p.interestTaken,
    fees_taken: p.feesTaken, capital_paid: p.capitalPaid,
  }))
}

/**
 * THE REPORT, CUT DOWN TO THE ACCOUNTS THIS IMPORT IS BRINGING IN (3 Dec). Stephan: "Shouldn't this be imported with
 * all of the rest of the files at the same time? ... when we import an account, that it's already there." So the
 * Payover Details Report is one more file on the import, and the opening is set as the account arrives -- before
 * anybody can approve a payment on it, which is the moment an opening can no longer be set.
 *
 * The report covers every account Swordfish ever paid over; an import may be one client's. Only the accounts this
 * import writes are opened by it. `without` is how many of its accounts the report says nothing about: accounts
 * nothing was ever taken on, which need no opening.
 */
export function openingsForImport(report: OpeningReport, references: string[]): { report: OpeningReport; without: number } {
  const wanted = new Set(references.map((r) => r.trim().toUpperCase()).filter(Boolean))
  const accounts = report.accounts.filter((a) => wanted.has(a.reference))
  return { report: { ...report, accounts }, without: wanted.size - accounts.length }
}

/** What the import says about it before anything is written. */
export function openingPreviewLine(o: { report: OpeningReport; without: number }): string {
  const held = o.report.accounts.filter((a) => a.problems.length > 0).length
  const n = o.report.accounts.length
  return `Opening positions: ${n.toLocaleString('en-ZA')} of this import's accounts are on the Payover Details Report`
    + (held > 0 ? `, ${held.toLocaleString('en-ZA')} of them with a row that does not add up (held back for a person)` : '')
    + (o.without > 0 ? `. ${o.without.toLocaleString('en-ZA')} are not on it: nothing was ever taken on them.` : '.')
    + ' Each is opened as it is imported, where the report and the imported payments come to the same money.'
}

/** What the import says once it has set them. */
export function openingResultLine(opened: number, held: number): string {
  return `Opening positions set on ${opened.toLocaleString('en-ZA')} ${opened === 1 ? 'account' : 'accounts'}`
    + (held > 0
      ? `; ${held.toLocaleString('en-ZA')} held back. Trust settings → Opening positions from Swordfish lists them with the reason: choose the same report there.`
      : '.')
}

