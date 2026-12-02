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
 * MAY THIS ACCOUNT BE OPENED ON THESE SUMS? Only where its rows are sound AND Raptor holds the same Swordfish
 * payments the report does -- the same count and the same total. `raptor` is what set_swordfish_opening_taken hands
 * back, or what the import counted before calling it.
 */
export function openingVerdict(a: OpeningSums, raptor: { payments: number; paid: number } | null): OpeningVerdict {
  if (a.problems.length > 0) return { open: false, why: a.problems[0] }
  if (!raptor) return { open: false, why: 'Raptor has no account with this reference.' }
  if (raptor.payments !== a.payments || Math.abs(raptor.paid - a.received) > 0.005) {
    return {
      open: false,
      why: `The report has ${a.payments} payment${a.payments === 1 ? '' : 's'} (R${a.received.toFixed(2)}) and Raptor holds `
        + `${raptor.payments} from Swordfish (R${raptor.paid.toFixed(2)}). Run the report again up to the cut-over, or look at the difference.`,
    }
  }
  return { open: true }
}
