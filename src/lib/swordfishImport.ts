/**
 * The Swordfish migration, as a pure transform.
 *
 * Lives here rather than in the migration script because it has two callers that must never
 * disagree: `scripts/swordfish/import.mjs` for a dry run at the terminal, and the Data Import
 * screen in Settings for the real thing. Two copies of this logic would mean the run you check
 * and the run you perform are different programs.
 *
 * Nothing here touches a network, a file or a clock beyond `now` — the whole thing is exports
 * in, rows out, so it can be checked without a database.
 *
 * Three rules it exists to enforce:
 *
 *   1. **It never invents money.** Where Swordfish's figure and ours differ, Swordfish's is
 *      written and the difference is reported — most of all for commission, where 60 Growthpoint
 *      accounts arrived on a rate their signed mandate does not allow. Correcting those silently
 *      would rewrite what a client has already been invoiced.
 *   2. **The opening position is the handover, not today.** The exports carry complete history
 *      from the day each account arrived, so the ledgers replay it and today's balance is
 *      derived. Opening at today's figures would be the one number nothing could ever check —
 *      and would double-count: an account paid in full would open owing its whole capital again.
 *   3. **Nothing is dropped silently.** An action nobody can price still imports as history; a
 *      client not in the configuration still imports, under its own name, loudly.
 */
import { dormantInRegister, SWORDFISH_DORMANT_REASON } from './clientDormant.ts'
import { num, isoDate, text, type CsvRow } from './csv.ts'
import { kindFromIdentity, normaliseRegistrationNumber } from './debtorIdentity.ts'
import { codeForLegacyName, isQuarantinedLegacyName } from './actionTariff.ts'
import { rateForCapital, type CommissionSchedule } from './commission.ts'
import { SWORDFISH_CLIENTS, type SwordfishClientSpec } from './swordfishClients.ts'
import { SWORDFISH_CUTOVER, settledThroughDefault } from './trustCycles.ts'
import { readDebtorsPerClient, type ContactRow, type NoteRow, type PromiseRow } from './swordfishDebtors.ts'
import { clockNow } from './clock.ts'

export interface SwordfishExports {
  accounts: CsvRow[]
  payments: CsvRow[]
  actions: CsvRow[]
  interest: CsvRow[]
  /**
   * The client register — the business's own record of who its clients are, one row per
   * Swordfish client record. Optional: without it the grouping falls back to the hand-written
   * judgements in swordfishClients.ts, which is how this worked before the register existed.
   */
  clients?: CsvRow[]
  /**
   * Debtors Per Client — the debtor themselves: phone numbers, email addresses, the main comment
   * and any promise they are on. Optional, because the first five exports were imported without
   * it; supplying it is what turns a ledger into an account someone can work.
   */
  debtors?: CsvRow[]
}

export interface CompanyRow {
  id: string
  name: string
  industry: string | null
  parent_company_id: string | null
  account_owner_id: string
  code: string | null
  commission_bands: { upTo: number | null; rate: number }[] | null
  commission_bands_source: string | null
  commission_rate: number | null
  /** The register's tiers, where a client is filed as several records at different rates. */
  commission_tiers: { prefix: string; rate: number }[] | null
  registration_number: string | null
  vat_number: string | null
  banking_details: string | null
  contact_person: string | null
  bf_reference: string | null
  register_status: string | null
  liaison: string | null
  /** No liaison on staff matched the register's name (S11): the client page asks somebody to assign one. */
  liaison_needed: boolean
  /** Dormant in Swordfish's register (S11, clientDormant.ts): kept, and asks nobody for a liaison. */
  dormant_at?: string | null
  dormant_reason?: string | null
  marketing_agent: string | null
  classification: string | null
  mandate_signed_at: string | null
  phone: string | null
  email: string | null
  address: string | null
  city: string | null
  account_count: number | null
  handover_amount: number | null
  payments_to_date: number | null
}

export interface HandoverRow {
  id: string
  company_id: string
  received_at: string
  capital_amount: number
  accounts_count: number
  reference: string | null
  notes: string
  logged_by: string
}

export interface DebtorAccountRow {
  id: string
  company_id: string
  handover_id: string | null
  swordfish_reference: string
  account_number: string
  client_reference: string | null
  legacy_reference: string | null
  debtor_first_name: string | null
  debtor_surname: string | null
  debtor_id_number: string | null
  /*
   * ONE COLUMN, TWO MEANINGS: an ID number on a person, a registration number on a company, and
   * this says which. The merge fields read it -- {{debtor_reg_no}} resolves only on a company and
   * {{debtor_id_masked}} only on an individual -- so an unset kind is a letter of demand to a
   * company with a blank where its registration number belongs.
   */
  debtor_kind: 'individual' | 'company'
  capital_handed_over: number
  capital_outstanding: number
  in_duplum_ceiling: number
  commission_rate: number | null
  commission_rate_expected: number | null
  commission_rate_source: string | null
  interest_rate_annual: number
  interest_from: string | null
  prescribed: boolean
  prescription_date: string | null
  last_interrupted_at: string | null
  opening_as_at: string | null
  opening_capital: number
  opening_fees: number
  opening_interest: number
  status: string
  sub_status: string | null
  bucket: string | null
  assigned_to: string | null
  diary_date: string | null
  in_duplum: boolean
  write_off_reason: string | null
  handover_date: string | null
  handover_balance: number | null
  handover_interest: number | null
  handover_legal_fees: number | null
  payments_to_date: number | null
  swordfish_balance_at_import: number | null
  swordfish_fees_at_import: number | null
  swordfish_assigned_to: string | null
  current_legal_stage: string | null
  legal_stage_date: string | null
  last_action_at: string | null
  last_payment_at: string | null
  source: string
  imported_at: string
}

export interface PaymentRow {
  id: string
  account_id: string
  received_at: string
  amount: number
  method: string | null
  reference: string | null
  depositor_name: string | null
  details: string | null
  paid_to_client: boolean
  reversed_at: string | null
  reversal_reason: string | null
  source: string
  /** Swordfish's own key for the payment. Unique, so a re-import updates instead of duplicating. */
  swordfish_payment_id: string | null
  /** The receipt fee Swordfish actually charged, excluding VAT. Null on the older export. */
  receipt_fee_legacy: number | null
  /**
   * ALREADY REMITTED TO THE CLIENT BY SWORDFISH, so Raptor must never remit it again.
   *
   * THE FIRM: "if the payments come from Swordfish, they're already in there and they've already
   * been approved." A receipt carrying this never enters the approval queue, is never split, and
   * can never be claimed by a payover run -- approve_payment refuses it outright.
   */
  paid_over_in_swordfish: boolean
  /**
   * When it was approved, or null for one that still needs a decision.
   *
   * THE DAY IT WAS RECEIVED, for a settled one, rather than the moment of the import: the firm DID
   * approve these, in the old system, around then. Stamping them with the import time would say a
   * person sat and approved ninety years of history in one second.
   */
  approved_at: string | null
  /**
   * THE DAY SWORDFISH CAPTURED IT -- the export's "import date" column (Raptor H23, 10 Dec).
   *
   * THE FIRM: "The PTC needs to be on the correct remittance depending on their import date." A payment made to
   * the client is remitted in the cycle the firm was TOLD of it, which can be months after it was paid, and
   * payment_cycle_day reads this column for exactly that. Left out, the database stamped the day of the import
   * into RAPTOR and every imported PTC sat on one run. The day of the import where the export has no such date.
   */
  captured_on: string
}

export interface FeeRow {
  id: string
  account_id: string
  annexure_item: string | null
  tariff_effective_from: string | null
  description: string
  amount_excl_vat: number
  vat_rate: number
  vat_amount: number
  counts_toward_fee_cap: boolean
  incurred_at: string
  source: string
  payment_id: string | null
  action_code: string | null
  legacy_name: string | null
  segments: number
  billed: boolean
  expense_or_fee: string | null
  destination: string | null
  cancelled_at: string | null
  cancel_reason: string | null
  performed_by: string | null
  swordfish_action_id: string | null
}

export interface AccrualRow {
  id: string
  account_id: string
  accrued_on: string
  days: number
  opening_balance: number
  daily_rate: number
  amount_accrued: number
  amount_recoverable: number
  capitalised: boolean
  source: string
}

/**
 * A diary appointment carried across from Swordfish.
 *
 * The old book kept one date on the account and nothing else — no reason, no owner, no record of
 * whether it was ever worked. That is why 279 of the 327 diarised accounts arrived overdue, 102
 * of them by more than six months, and why nobody can say which were missed and which were dealt
 * with off-system. Every one of these is written with source 'swordfish' so an inherited date is
 * never mistaken for a commitment somebody in this firm made.
 */
export interface DiaryEntryRow {
  id: string
  account_id: string
  owner_id: string | null
  due_on: string
  kind: string
  reason: string | null
  state: string
  source: string
  created_by_name: string | null
}

export interface ImportPlan {
  companies: CompanyRow[]
  /**
   * CLIENTS ALREADY IN RAPTOR THAT THIS IMPORT PUTS ACCOUNTS ON (existingClients). Not in `companies`, so nothing
   * writes them; listed so the plan can say which they are, and so a "start over" -- which deletes every client --
   * can refuse to run under them.
   */
  joinedClients: { id: string; name: string }[]
  /**
   * A CODE FOR A JOINED CLIENT THAT HAD NONE: the Swordfish prefix, set before any account is written, because the
   * case number trigger reads the client's code to keep an account's Swordfish reference as ours. Never replaces a
   * code somebody already gave the client.
   */
  clientCodes: { id: string; code: string }[]
  handovers: HandoverRow[]
  debtorAccounts: DebtorAccountRow[]
  payments: PaymentRow[]
  fees: FeeRow[]
  accruals: AccrualRow[]
  contacts: ContactRow[]
  promises: PromiseRow[]
  accountNotes: NoteRow[]
  diaryEntries: DiaryEntryRow[]
  /** Things that need a person's attention. A plan with problems still imports; it just says so. */
  problems: string[]
  /** Things worth knowing that are not faults. */
  notes: string[]
  /**
   * WHERE THE LINE FELL, as figures rather than a sentence: what the import treats as Swordfish's and
   * what it hands to Raptor. The note says the same thing in words; this is what the run RECORD keeps
   * (`importRunRecord`), so the report can be read after the screen is gone.
   */
  receipts: ReceiptSplit
  stats: {
    capital: number
    paid: number
    paidToClient: number
    feesInclVat: number
    interest: number
    commissionDrift: number
    commissionUnknown: number
    feeCeilingHit: number
    freeBillableActions: number
    unbilledEvents: number
  }
}

/**
 * THE TWO SIDES OF THE CUT-OVER. `swordfish` is every receipt flagged `paid_over_in_swordfish` --
 * on the debtor's ledger, never split, never on a Raptor run; `raptor` is everything after the line,
 * Raptor's to approve, split and pay over. Amounts are the receipts as imported, PTCs and reversed
 * ones included, because the count is of what was WRITTEN each way, not of what is in trust.
 */
export interface ReceiptSplit {
  /** True for the go-live clean break; false for the older "Swordfish has paid up to" line. */
  cleanBreak: boolean
  /** The line itself: the cut-over in a clean break, the last day Swordfish paid over otherwise. */
  cutover: string
  swordfish: { receipts: number; amount: number }
  raptor: { receipts: number; amount: number }
}

export interface BuildOptions {
  /** The Raptor user who will own every imported client. Never defaulted — see the UI. */
  ownerId: string
  /** Restrict to clients whose Swordfish name contains this. For a trial run on real data. */
  only?: string
  now?: Date
  /**
   * THE LAST DAY SWORDFISH PAID ITS CLIENTS OVER. Receipts up to and including it are history;
   * everything after it lands in Raptor's approval queue.
   *
   * ASKED, NOT INFERRED. Raptor has no way to know when the old system last remitted -- only the
   * firm does -- and it is the single most consequential number in the migration: too early and
   * clients are paid twice for money they already had, too late and a month of collections is
   * never remitted at all. `settledThroughDefault` offers the firm's own example as a starting
   * point and the import screen lets them change it.
   */
  settledThrough?: string
  /**
   * A CLEAN BREAK (S8, the go-live plan agreed 10 Oct): `settledThrough` is then the CUT-OVER, and
   * every receipt on or before it is Swordfish's to pay over -- paid already, or still to be paid by
   * Swordfish's own runs (Camille keeps running those). Raptor splits only what arrives after it.
   *
   * THE SAME FLAG ON EVERY RECEIPT, on purpose. `paid_over_in_swordfish` is what keeps a receipt out
   * of the split, the queue and every run (allocate_payment's first gate), and that is exactly what a
   * clean break needs: Raptor must never pay over a receipt Swordfish will. What differs is only what
   * the import SAYS, and what it does not complain about: in a clean break "nothing left to approve"
   * is the expected shape of an import taken on the cut-over day, not a warning. The money Swordfish
   * has not yet paid over is still in the trust account; it is ring-fenced by "Held for Swordfish
   * payovers" (set_swordfish_holding), not by anything on the receipts.
   *
   * WITH NO DATE GIVEN, the cut-over is the one the firm agreed (`SWORDFISH_CUTOVER`, 10 Dec 2026),
   * not one worked out from today. Left off, the import keeps the older line it always drew.
   */
  cleanBreak?: boolean
  /**
   * RAPTOR'S USERS, so an account can go to the clerk Swordfish had it with. The firm, 8 Oct: "when
   * an account is imported, it should go automatically to its swordfish clerk." Matched on the
   * whole name only (see `clerkKey`); an unknown or inactive name is FLAGGED, never guessed at.
   */
  clerks?: { id: string; name: string; active: boolean; role?: string }[]
  /**
   * THE CLIENTS ALREADY IN RAPTOR, so their accounts land on them instead of on a copy (Raptor H22, 2 Dec).
   *
   * THE FIRM: "Can we please add the clients on raptor first and then import the accounts" -- the order the work
   * happens in: a client is signed and the mandate filed, and the book follows. The import used to create every
   * client it met, so a client set up by hand first came out twice, with the accounts on the copy and the mandate
   * on the original. Matched on the NAME (`clientKey`) -- the name the configuration or the register gives, which
   * is the name the client was set up under.
   */
  existingClients?: ExistingClient[]
}

/** A client already in Raptor, as much of it as the import needs to reuse it. */
export interface ExistingClient {
  id: string
  name: string
  code: string | null
  parent_company_id: string | null
  commission_bands: { upTo: number | null; rate: number }[] | null
  commission_bands_source: string | null
  commission_rate: number | null
}

/**
 * How a client's name is compared with one already in Raptor: case, spacing and the kind of dash do not make two
 * clients. "Prime Medical Casualty Group — Springs" typed with an em dash and a configuration's hyphen are one.
 */
export function clientKey(name: string): string {
  return name.toLowerCase().replace(/[\u2012-\u2015]/g, '-').replace(/[^a-z0-9-]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * WHO LOOKS AFTER AN IMPORTED CLIENT (S11).
 *
 * THE FIRM: "if things are built from Swordfish ... it already has a liaison. They already have
 * received a welcome letter ... However, if there is no liaison, please, yeah, then we can ask."
 * The register names her ("Assigned To"); she is matched by WHOLE name, like a clerk (clerkKey),
 * to an ACTIVE Liaison or Liaison Manager. A match owns the client. Anything else -- no name, a
 * name nobody on staff has, somebody who left, somebody who is not a liaison -- is the placeholder
 * owner the screen chose AND liaison_needed, so the client page asks for one. Never guessed at: a
 * client handed to the wrong liaison is a relationship nobody is minding.
 */
export function liaisonFor(
  name: string | null,
  people: readonly { id: string; name: string; active: boolean; role?: string }[],
): string | null {
  if (!name) return null
  const key = clerkKey(name)
  const p = people.find((x) => clerkKey(x.name) === key)
  return p && p.active && (p.role === 'Liaison' || p.role === 'Liaison Manager') ? p.id : null
}

/**
 * A NAME AS A KEY: case and runs of spaces ignored, nothing else. Swordfish has "Leanette  Mathebe"
 * with two spaces; that is the same person. "Itumeleng" is NOT "Itumeleng Masalesa" -- a first
 * name is somebody's guess, and an account put on the wrong desk is worked by the wrong person.
 */
export function clerkKey(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Swordfish's word for an account on nobody's desk. */
const NO_CLERK = new Set(['(none)', 'none', 'unassigned'])

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : // Node 18 and jsdom both have randomUUID; this is only a guard so the module never throws.
      `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 14)}`

function* walk(specs: SwordfishClientSpec[]): Generator<SwordfishClientSpec> {
  for (const s of specs) { yield s; if (s.children) yield* walk(s.children) }
}

/**
 * THE COLUMNS OF THE ACTIONS EXPORT THE IMPORT READS, and the only ones the worker keeps (S24 · Raptor H22).
 *
 * THE FIRM, 4 Dec, the crash box at last: "Reading Actions performed per Client (only the 7178 accounts being
 * imported): 400 000 lines read, 370 529 kept". Their two clients own nearly every line of the 386 MB export, so
 * keeping only their accounts kept almost all of it -- about a kilobyte a line, held as a row of every column,
 * the long Comment above all, which nothing here reads. The fee loop below reads exactly these, and
 * check-csv-stream holds the list to the loop in both directions: a column read and not kept would arrive blank
 * on every fee, quietly, and that is the failure this list must never cause.
 */
export const ACTION_COLUMNS = [
  'Swordfish Reference', 'Action Date', 'Action Name', 'Action Cost (excl VAT)', 'Action VAT Rate',
  'Action VAT Charged', 'SMS Count', 'Cancel Date', 'Cancel Reason', 'Expense or Fee', 'Action Destination',
  'User', 'Action ID',
] as const

/**
 * WHICH CLIENTS' ACCOUNTS A TRIAL RUN TAKES ("Only these clients"), or null for the whole book.
 *
 * SEVERAL NAMES, separated by commas or semicolons (S24 · Raptor H22: the firm is bringing the book over "starting
 * with 3 clients", and one name at a time was three reads of a 386 MB export). An account is in when its Swordfish
 * "Client" contains ANY of the names, ignoring case -- the same "contains" one name always meant. ONE RULE, used by
 * the plan and by the worker that decides which lines of the big exports to keep (importPlan.worker.ts): two
 * copies would drift, and the failure would be a plan for accounts whose actions were never read.
 */
export function clientMatcher(only: string | undefined | null): ((client: string) => boolean) | null {
  const names = (only ?? '').split(/[,;]/).map((n) => n.trim().toLowerCase()).filter(Boolean)
  if (names.length === 0) return null
  return (client: string) => {
    const c = client.toLowerCase()
    return names.some((n) => c.includes(n))
  }
}

/**
 * THE HEADING OF THE IMPORT-DATE COLUMN in "All Payments Incl Balances", whatever this export calls it.
 * Matched loosely on purpose (case, spacing, "Payment Import Date", "Date Imported", "Imported Date"): a heading
 * read by one exact spelling and missed is every PTC back on the wrong remittance with nothing said. The plan
 * reports it when PTCs are present and no such column is.
 */
export function importDateHeading(row: CsvRow | undefined): string | null {
  if (!row) return null
  for (const k of Object.keys(row)) {
    const h = k.trim().toLowerCase().replace(/[\s_]+/g, ' ')
    if (/^(payment )?import(ed)? date$/.test(h) || /^date imported$/.test(h) || /^(payment )?imported on$/.test(h)) return k
  }
  return null
}

export function buildImportPlan(exports: SwordfishExports, options: BuildOptions): ImportPlan {
  const { ownerId, only: onlyRaw, now = clockNow() } = options
  const inOnly = clientMatcher(onlyRaw)
  const only = inOnly ? (onlyRaw ?? '').toLowerCase() : undefined
  const nowIso = now.toISOString()
  const today = nowIso.slice(0, 10)
  /*
   * WHERE THE OLD SYSTEM'S BOOKS STOP. Everything received up to and including this date was
   * already paid over by Swordfish and is history; everything after it needs a decision in Raptor.
   * See settledThroughDefault for why this is a date somebody states rather than one we work out.
   */
  const settledThrough = options.settledThrough
    ?? (options.cleanBreak ? SWORDFISH_CUTOVER : settledThroughDefault(today))

  /*
   * WHOSE DESK. Active users by whole name; an inactive one is known but cannot work an account,
   * so it is flagged with the unknown ones. Counted per name for the report, which is what lets
   * the firm see a clerk who has left (or who was never added) before the accounts go unworked.
   */
  const clerkByKey = new Map((options.clerks ?? []).map((c) => [clerkKey(c.name), c]))
  const unknownClerks = new Map<string, number>()
  const inactiveClerks = new Map<string, number>()
  let assignedToClerk = 0

  const problems: string[] = []
  const notes: string[] = []
  const problem = (m: string) => problems.push(m)

  const specs = SWORDFISH_CLIENTS
  const accounts = inOnly
    ? exports.accounts.filter((r) => inOnly(r['Client'] ?? ''))
    : exports.accounts

  /* ---------------------------------------------------------------- clients */

  /*
   * Swordfish's Client field conflates three things: the client, the sub-entity and the handover
   * batch. Growthpoint appears four times and is one client; Adowa appears twice and is one
   * parent with two properties that each keep their own book. swordfishClients.json holds those
   * judgements as reviewable data rather than as code — see its own header for why.
   */
  const companies: CompanyRow[] = []
  const companyBySwordfishName = new Map<string, string>()

  const uniqueRate = (byPrefix?: Record<string, number>) => {
    const rates = [...new Set(Object.values(byPrefix ?? {}))]
    return rates.length === 1 ? rates[0] : null
  }

  function addCompany(spec: SwordfishClientSpec, parentId?: string): string {
    const id = newId()
    companies.push({
      id,
      name: spec.name,
      industry: spec.industry ?? null,
      parent_company_id: parentId ?? null,
      account_owner_id: ownerId,
      code: Object.keys(spec.commissionByPrefix ?? {})[0]?.split('/')[0] ?? null,
      commission_bands: spec.commissionBands?.bands ?? null,
      commission_bands_source: spec.commissionBands?.source ?? null,
      // A single rate only where there is genuinely one. A client on a scale has no flat rate,
      // and writing the first band's rate here would read as a fact when it is a guess.
      commission_rate: uniqueRate(spec.commissionByPrefix),
      /* THE TIERS, KEPT where they differ -- see the register's copy of this below. */
      commission_tiers: uniqueRate(spec.commissionByPrefix) === null && spec.commissionByPrefix
        ? Object.entries(spec.commissionByPrefix).map(([prefix, rate]) => ({ prefix, rate }))
        : null,
      registration_number: null,
      vat_number: null,
      banking_details: null,
      contact_person: null,
      bf_reference: null,
      register_status: null,
      liaison: null,
      liaison_needed: true,
      marketing_agent: null,
      classification: null,
      mandate_signed_at: null,
      phone: null,
      email: null,
      address: null,
      city: null,
      account_count: null,
      handover_amount: null,
      payments_to_date: null,
    })
    for (const sw of spec.swordfish ?? []) companyBySwordfishName.set(sw, id)
    for (const child of spec.children ?? []) addCompany(child, id)
    return id
  }

  /* ------------------------------------------------ clients, from the register */

  /*
   * Where the register is supplied it wins, because it is the business's own record rather than
   * a judgement I made from naming conventions.
   *
   * The identity is the **company registration number**. That is what proves four rows named
   * "ABSTO ... -1" through "-4" are one company. The BF reference cannot do that job: ABSTO's
   * four rows share CLIENTS0591, but Agri Saad's three commission tiers carry three different
   * references while sharing one registration number. A legal identity holds where a filing
   * convention does not.
   *
   * Each row is one commission tier, keyed by Swordfish's prefix. Collected across a company's
   * rows they are its scale — and the register knows about tiers no account has reached yet, so
   * this is the only place the full scale is visible. Accelerate Fitness reads as a flat 30%
   * from the accounts alone; the register shows 30 / 25 / 20 / 15.
   */
  function buildFromRegister(rows: CsvRow[]) {
    const byRegistration = new Map<string, CsvRow[]>()
    for (const r of rows) {
      const name = text(r['Client'])
      if (!name) continue
      // Falling back to the name keeps a row with no registration number rather than dropping a
      // client on a blank cell — it just cannot be grouped with its siblings.
      const key = text(r['COMPANY REG/ID']) ?? text(r['VAT NO']) ?? name
      if (!byRegistration.has(key)) byRegistration.set(key, [])
      byRegistration.get(key)!.push(r)
    }

    for (const [key, group] of byRegistration) {
      /*
       * One registration number is one legal entity, but not always one book.
       *
       * Within the group, rows are sub-grouped by their base name — the Swordfish name with the
       * commission-tier suffix and the handover year stripped off. Where that leaves one name,
       * the rows are tiers of a single client. Where it leaves several, they are genuinely
       * different sub-entities and become children of a parent.
       *
       * That distinction is the difference between Agri Saad and Adowa. "Agri Saad -1..-3" all
       * reduce to "Agri Saad" — three commission tiers, one book, even though the register gives
       * each its own BF reference. Adowa's two rows reduce to "Ellis Park" and "Frederick
       * Street" — one company, two properties, each with its own book, which is how the business
       * asked for them.
       */
      const subGroups = new Map<string, CsvRow[]>()
      for (const r of group) {
        const base = baseName(text(r['Client']) ?? '')
        if (!subGroups.has(base)) subGroups.set(base, [])
        subGroups.get(base)!.push(r)
      }

      if (subGroups.size > 1) {
        // The parent carries the identity and the totals; the children carry the books. Named by
        // what the sub-entities have in common, so "Adowa Property Managers (Pty) Ltd - Ellis
        // Park" and "... -Frederick Street" give a parent called "Adowa Property Managers".
        const parentId = addRegisterCompany(commonPrefix([...subGroups.keys()]) || key, group, null, false)
        for (const [subName, rows] of subGroups) addRegisterCompany(subName, rows, parentId)
      } else {
        addRegisterCompany([...subGroups.keys()][0] || key, group, null)
      }
    }
  }

  /**
   * A Swordfish client name with the bits that are filing conventions taken off: the trailing
   * commission-tier suffix ("-1", " - 2") and then a handover year. What is left is the client.
   */
  function baseName(raw: string): string {
    return raw
      .replace(/\s*[-–]\s*\d+\s*$/, '')
      .replace(/\s+(19|20)\d{2}\s*$/, '')
      .trim()
  }

  /** The longest leading run of whole words every name shares. */
  function commonPrefix(names: string[]): string {
    if (names.length === 0) return ''
    const split = names.map((n) => n.split(/\s+/))
    const words: string[] = []
    for (let i = 0; i < split[0].length; i++) {
      const w = split[0][i]
      if (!split.every((parts) => parts[i] === w)) break
      words.push(w)
    }
    return words.join(' ').replace(/[-–,]\s*$/, '').trim()
  }

  function addRegisterCompany(
    name: string,
    group: CsvRow[],
    parentId: string | null,
    holdsAccounts = true,
  ): string {
    {
      const first = group[0]

      // Tiers, ordered as the register orders them: highest rate first, which is the smallest
      // debt. Only rates that actually differ make a scale.
      const tiers = group
        .map((r) => ({ prefix: text(r['Prefix']), rate: num(r['PERCENTAGE']) }))
        .filter((t): t is { prefix: string; rate: number } => !!t.prefix && t.rate !== undefined)
      const rates = [...new Set(tiers.map((t) => t.rate))]

      const id = newId()
      companies.push({
        id,
        name,
        industry: null,
        parent_company_id: parentId,
        account_owner_id: ownerId,
        code: tiers[0]?.prefix.split('/')[0] ?? null,
        // The register gives rates but not the capital boundaries between them — those are in
        // the signed mandate. So the scale is recorded as a flat rate only where there is
        // genuinely one, and the bands come from the mandate below.
        commission_bands: null,
        commission_bands_source: null,
        commission_rate: rates.length === 1 ? rates[0] : null,
        /*
         * AND THE TIERS ARE KEPT, rather than thrown away (prompt 9). Kestrel is KIS 21%, KIS2 15%,
         * KIS3 12%, KIS4 10% in the register, and with only `commission_rate` to hold it the client
         * read "No rate" -- the scale survived only as each imported account's own rate, and any
         * new handover got whatever single rate somebody typed. Kept in the register's order,
         * highest rate first, which is the smallest debt. Prices nothing on its own: the rand
         * boundaries are in the mandate, and are captured as commission_bands.
         */
        commission_tiers: rates.length > 1 ? tiers : null,
        registration_number: text(first['COMPANY REG/ID']),
        vat_number: text(first['VAT NO']),
        banking_details: text(first['BANKING DETAILS']),
        contact_person: text(first['CONTACT PERSON']),
        bf_reference: text(first['BF Reference']),
        register_status: text(first['Active / Dormant']),
        // "Assigned To" is filled on a client's first row and "Assigned Dup" on the rest, so
        // either can be the one that carries the name.
        liaison: group.map((r) => text(r['Assigned To']) ?? text(r['Assigned Dup'])).find(Boolean) ?? null,
        liaison_needed: true,
        marketing_agent: text(first['Source']),
        classification: ['A', 'B', 'C', 'D'].includes(text(first['Ranking']) ?? '') ? text(first['Ranking']) : null,
        mandate_signed_at: group.map((r) => isoDate(r['Sign Date'])).find(Boolean) ?? null,
        phone: text(first['CONTACT NO']),
        email: text(first['EMAIL']),
        address: [text(first['ADDRESS 1']), text(first['ADDRESS 2'])].filter(Boolean).join(', ') || null,
        city: text(first['ADDRESS 3']),
        // Summed across the tiers: they are one client's book however it is filed.
        account_count: sumOf(group, 'Qty Handed Over Accounts'),
        handover_amount: sumOf(group, 'Sum of Capital on Default'),
        payments_to_date: sumOf(group, 'Sum of Payments To Date'),
      })

      // A parent holds no accounts of its own; its children do. Pointing Swordfish's names at
      // the parent too would put every account on the parent and leave the children empty.
      if (holdsAccounts) {
        for (const r of group) {
          const sw = text(r['Client'])
          if (sw) companyBySwordfishName.set(sw, id)
        }
      }
      for (const t of tiers) registerRateByPrefix.set(t.prefix, t.rate)

      // The mandate's bands, matched to this client by name. The register cannot express them —
      // it has rates but not the capital boundaries they apply at — so this is the one thing
      // the hand-written configuration is still needed for.
      const spec = [...walk(specs)].find((x) => x.commissionBands
        && (x.swordfish ?? []).some((n) => group.some((r) => text(r['Client']) === n)))
      if (spec?.commissionBands) {
        const c = companies[companies.length - 1]
        c.commission_bands = spec.commissionBands.bands
        c.commission_bands_source = spec.commissionBands.source
      }
      return id
    }
  }

  const sumOf = (rows: CsvRow[], column: string) => {
    const values = rows.map((r) => num(r[column])).filter((v): v is number => v !== undefined)
    return values.length ? values.reduce((t, v) => t + v, 0) : null
  }

  const registerRateByPrefix = new Map<string, number>()
  if (exports.clients?.length) buildFromRegister(exports.clients)

  const present = new Set(accounts.map((r) => (r['Client'] ?? '').trim()))
  const inSlice = (spec: SwordfishClientSpec): boolean =>
    (spec.swordfish ?? []).some((n) => present.has(n)) || (spec.children ?? []).some(inSlice)
  /* ONLY THE CONFIGURED CLIENTS THESE FILES HAVE ACCOUNTS FOR (Raptor H22). Every configured client used to be created
     whatever was in the files, so a two-client import brought seven empty clients with it. With no accounts at all
     (nothing to judge by) the old reading stands. */
  if (!exports.clients?.length) {
    for (const spec of specs) if (accounts.length ? inSlice(spec) : !only) addCompany(spec)
  }

  // Anything Swordfish names that the configuration has not decided about. Imported under its own
  // name rather than dropped — losing accounts is worse than a client record somebody has to
  // merge — but reported loudly, because an unplanned client is usually a stale export.
  for (const name of present) {
    if (!name || companyBySwordfishName.has(name)) continue
    companyBySwordfishName.set(name, addCompany({ name, swordfish: [name] }))
    problem(`"${name}" is not in the client configuration — imported as its own client. Check whether it belongs under an existing one.`)
  }

  /*
   * ONTO THE CLIENTS ALREADY IN RAPTOR (Raptor H22, 2 Dec; see `existingClients`). Every client the import worked out
   * above whose name is already in Raptor becomes THAT client: its Swordfish names, its batches and any sub-entities
   * point at the existing id, and it is not written. The existing client keeps what was set on it by hand -- the
   * mandate's commission above all, which is also what each account's expected rate is checked against below.
   */
  const joinedClients: { id: string; name: string }[] = []
  const clientCodes: { id: string; code: string }[] = []
  {
    const byKey = new Map((options.existingClients ?? []).map((e) => [clientKey(e.name), e]))
    const swap = new Map<string, string>()
    /* The prefix Swordfish filed this client's accounts under -- what its case numbers continue from. */
    const prefixOf = (id: string): string | null => {
      const r = accounts.find((a) => companyBySwordfishName.get((a['Client'] ?? '').trim()) === id && text(a['Client Prefix']))
      return r ? (text(r['Client Prefix']) ?? '').split('/')[0] || null : null
    }
    for (const c of companies) {
      const found = byKey.get(clientKey(c.name))
      if (!found) continue
      swap.set(c.id, found.id)
      const code = c.code ?? prefixOf(c.id)
      if (!found.code && code) clientCodes.push({ id: found.id, code })
      joinedClients.push({ id: found.id, name: found.name })
      c.id = found.id
      c.code = found.code ?? c.code
      c.parent_company_id = found.parent_company_id
      c.commission_bands = found.commission_bands ?? c.commission_bands
      c.commission_bands_source = found.commission_bands ? found.commission_bands_source : c.commission_bands_source
      c.commission_rate = found.commission_rate ?? c.commission_rate
    }
    for (const [sw, id] of companyBySwordfishName) {
      const to = swap.get(id)
      if (to) companyBySwordfishName.set(sw, to)
    }
    for (const c of companies) {
      if (c.parent_company_id && swap.has(c.parent_company_id)) c.parent_company_id = swap.get(c.parent_company_id)!
    }
    if (joinedClients.length) {
      notes.push(`${joinedClients.length} ${joinedClients.length === 1 ? 'client is' : 'clients are'} already in Raptor, `
        + `so the accounts go onto ${joinedClients.length === 1 ? 'it' : 'them'} and nothing about the client is changed: `
        + `${joinedClients.map((j) => j.name).join(', ')}.`)
    }
  }

  /*
   * EACH CLIENT TO ITS LIAISON, where the register names one on staff (liaisonFor). A sub-entity
   * with no name of its own follows its parent: Adowa's properties are one relationship.
   */
  const people = options.clerks ?? []
  const byIdForLiaison = new Map(companies.map((c) => [c.id, c]))
  const ownerOf = (c: CompanyRow, depth = 0): string | null => {
    const mine = liaisonFor(c.liaison, people)
    if (mine) return mine
    const parent = c.parent_company_id ? byIdForLiaison.get(c.parent_company_id) : undefined
    return parent && depth < 5 ? ownerOf(parent, depth + 1) : null
  }
  /*
   * AND A CLIENT THE REGISTER CALLS DORMANT ARRIVES DORMANT (S11): the firm's own word for a client
   * not using us any more, so nobody is asked to find it a liaison. A new account from it wakes it
   * (client_wakes_on_account), and then it asks.
   */
  const importedAt = now.toISOString()
  for (const c of companies) {
    const liaisonId = ownerOf(c)
    const dormant = dormantInRegister(c.register_status)
    c.account_owner_id = liaisonId ?? ownerId
    c.liaison_needed = !liaisonId && !dormant
    c.dormant_at = dormant ? importedAt : null
    c.dormant_reason = dormant ? SWORDFISH_DORMANT_REASON : null
  }
  const dormantCount = companies.filter((c) => c.dormant_at).length
  if (dormantCount) {
    notes.push(`${dormantCount} ${dormantCount === 1 ? 'client is' : 'clients are'} dormant in the register and `
      + 'come in dormant: listed under Dormant, and not asked for a liaison.')
  }
  const needing = companies.filter((c) => c.liaison_needed)
  if (needing.length) {
    notes.push(`${needing.length} ${needing.length === 1 ? 'client needs' : 'clients need'} a liaison -- the register names `
      + 'nobody on staff as a liaison for them. Each opens on the client page with "Assign a liaison"; '
      + `assigning sends no welcome. ${needing.slice(0, 8).map((c) => c.liaison ? `${c.name} ("${c.liaison}")` : c.name).join(', ')}`
      + `${needing.length > 8 ? ` and ${needing.length - 8} more` : ''}.`)
  }

  const companyById = new Map(companies.map((c) => [c.id, c]))
  const scheduleFor = (companyId: string): CommissionSchedule | undefined => {
    const c = companyById.get(companyId)
    return c?.commission_bands ? { source: c.commission_bands_source ?? '', bands: c.commission_bands } : undefined
  }
  const rateForPrefix = (prefix: string): number | undefined => {
    // The register is the business's own record of what each tier charges, so it outranks the
    // rates transcribed by hand.
    const fromRegister = registerRateByPrefix.get(prefix)
    if (fromRegister !== undefined) return fromRegister
    for (const spec of walk(specs)) {
      const r = spec.commissionByPrefix?.[prefix]
      if (r !== undefined) return r
    }
    return undefined
  }

  /* -------------------------------------------------------------- handovers */

  /*
   * A handover is a batch the client actually sent: one client, one date. Keyed on the *real*
   * client, not the Swordfish record — Growthpoint's GPS3/1 and GPS3/2 rows dated 2024/05/14 are
   * one delivery of 67 accounts, split by commission tier for Swordfish's convenience and for no
   * reason that survives the migration.
   */
  const handovers: HandoverRow[] = []
  const handoverByKey = new Map<string, HandoverRow>()
  for (const r of accounts) {
    const companyId = companyBySwordfishName.get((r['Client'] ?? '').trim())
    const when = isoDate(r['Load Date'])
    if (!companyId || !when) continue
    const key = `${companyId}|${when}`
    let h = handoverByKey.get(key)
    if (!h) {
      h = {
        id: newId(),
        company_id: companyId,
        received_at: `${when}T00:00:00Z`,
        capital_amount: 0,
        accounts_count: 0,
        reference: null,
        notes: 'Migrated from Swordfish.',
        logged_by: ownerId,
      }
      handovers.push(h)
      handoverByKey.set(key, h)
    }
    h.accounts_count++
    h.capital_amount += num(r['Capital on Default']) ?? num(r['Handover Balance']) ?? 0
  }

  /* --------------------------------------------------------------- accounts */

  const debtorAccounts: DebtorAccountRow[] = []
  const diaryEntries: DiaryEntryRow[] = []
  const accountByRef = new Map<string, DebtorAccountRow>()
  let commissionDrift = 0
  let commissionUnknown = 0

  for (const r of accounts) {
    const ref = (r['Swordfish Reference'] ?? '').trim()
    if (!ref) { problem('An account row has no Swordfish Reference and was skipped.'); continue }
    if (accountByRef.has(ref)) { problem(`${ref} appears twice in the summary; the second row was skipped.`); continue }

    const companyId = companyBySwordfishName.get((r['Client'] ?? '').trim())
    if (!companyId) { problem(`${ref} has no client and was skipped.`); continue }

    const loadDate = isoDate(r['Load Date']) ?? null
    const capital = num(r['Capital on Default']) ?? num(r['Handover Balance'])
    if (capital === undefined) problem(`${ref} has no capital figure. Imported at zero — it will read as a settled account until someone corrects it.`)

    // The rate Swordfish billed, read off the client record it was filed under.
    const prefix = (r['Client Prefix'] ?? '').trim()
    const billedRate = rateForPrefix(prefix)
    if (billedRate === undefined) {
      commissionUnknown++
      problem(`${ref}: prefix "${prefix}" has no rate in the client configuration — commission left unresolved.`)
    }

    // What the mandate calls for. Reported, never applied: see rule 1 in the header.
    const schedule = scheduleFor(companyId)
    const expected = schedule && capital !== undefined ? rateForCapital(capital, schedule) : undefined
    if (expected !== undefined && billedRate !== undefined
      && Math.round(expected * 10000) !== Math.round(billedRate * 10000)) commissionDrift++

    // Prescription: Swordfish gives days remaining rather than the date.
    const days = num(r['Days To Prescription'])
    let prescriptionDate: string | null = null
    if (days !== undefined) {
      const d = new Date(`${today}T00:00:00Z`)
      d.setUTCDate(d.getUTCDate() + Math.round(days))
      prescriptionDate = d.toISOString().slice(0, 10)
    }

    const sfClerk = text(r['Assigned To'])
    let clerkId: string | null = null
    if (sfClerk && !NO_CLERK.has(clerkKey(sfClerk))) {
      const c = clerkByKey.get(clerkKey(sfClerk))
      if (c?.active) { clerkId = c.id; assignedToClerk++ }
      else if (c) inactiveClerks.set(sfClerk, (inactiveClerks.get(sfClerk) ?? 0) + 1)
      else unknownClerks.set(sfClerk, (unknownClerks.get(sfClerk) ?? 0) + 1)
    }

    const a: DebtorAccountRow = {
      id: newId(),
      company_id: companyId,
      handover_id: loadDate ? handoverByKey.get(`${companyId}|${loadDate}`)?.id ?? null : null,
      swordfish_reference: ref,
      account_number: ref,
      client_reference: text(r['Client Reference']),
      legacy_reference: text(r['Old Client Reference']) ?? text(r['Previous Swordfish Reference']),

      debtor_first_name: text(r['First Name']),
      debtor_surname: text(r['Surname']),
      /*
       * ONE COLUMN, TWO MEANINGS, AND THE KIND SAYS WHICH.
       *
       * THE FIRM, AFTER THE FIRST TEST IMPORT: "The Swordfish summary has no person/business
       * field, so a registration number in 'ID Number' (e.g. 2016/482913/07) is dropped as 'not 13
       * digits'. On import: if the value matches ^\d{4}/\d{6}/\d{2}$, store it as the company
       * registration number and mark the debtor as a business. The letter of demand needs
       * {{debtor_reg_no}}."
       *
       * The VALUE was in fact being stored -- three of the twenty test accounts carry one. What was
       * not was the KIND, and that is what the merge fields read: `{{debtor_reg_no}}` resolves only
       * where debtor_kind is 'company', so a letter of demand to a company printed nothing, and
       * `{{debtor_id_masked}}` masked a registration number as though it were somebody's identity.
       *
       * NORMALISED ON THE WAY IN, because a bureau writes K2016/482913/07 and the firm does not;
       * two spellings of one company must be one string or a lookup keyed on it misses.
       */
      debtor_id_number: normaliseRegistrationNumber(text(r['ID Number']))
        ?? text(r['ID Number']),
      debtor_kind: kindFromIdentity(text(r['ID Number'])) ?? 'individual',

      capital_handed_over: capital ?? 0,
      // At the opening position — the handover — capital outstanding is the capital handed over,
      // by definition. The payment ledger reduces it from there.
      capital_outstanding: capital ?? 0,
      // In duplum caps non-capital at the capital outstanding when the debt was handed over, so
      // the ceiling is that capital, not twice it — the *balance* may reach twice capital, which
      // is the same rule stated about a different number. Fixed here and never recalculated.
      in_duplum_ceiling: capital ?? 0,

      commission_rate: billedRate ?? null,
      commission_rate_expected: expected ?? null,
      commission_rate_source: schedule?.source ?? null,

      interest_rate_annual: num(r['Current Interest Rate']) ?? 24,
      // WHAT THE CLIENT TOLD US, and the fallback is the HANDOVER rather than today -- loadDate is
      // what handover_date below is set to, so an export with no Initial Interest Date lands on the
      // firm's own rule ("normally, interest starts occurring from the date of handover") instead of
      // on the day the file happened to be loaded. It is a record, not an instruction: on 63 of
      // these rows the client's date is up to 95 days BEFORE the handover, so nothing accrues from
      // it. See rule 2 in interestAccrual.ts.
      interest_from: isoDate(r['Initial Interest Date']) ?? loadDate,

      prescribed: r['Is Prescribed'] === 'Yes',
      prescription_date: prescriptionDate,
      last_interrupted_at: null,

      // See rule 2 in the header: the opening position is the handover.
      opening_as_at: loadDate,
      opening_capital: capital ?? 0,
      opening_fees: 0,
      opening_interest: 0,

      status: text(r['Status']) ?? 'Active',
      sub_status: text(r['Sub-status']),
      bucket: text(r['Account Bucket']),
      assigned_to: clerkId,
      diary_date: isoDate(r['Diary Date']) ?? null,

      in_duplum: r['In Duplum'] === 'Yes',
      write_off_reason: text(r['Write Off Reason']),
      handover_date: loadDate,
      handover_balance: num(r['Handover Balance']) ?? null,
      handover_interest: num(r['Interest Portion']) ?? null,
      handover_legal_fees: num(r['Legal Fee Portion']) ?? null,
      payments_to_date: num(r['Payments To Date']) ?? null,
      // Swordfish's closing position, kept so the replayed ledgers can be checked against the
      // system they came from. Never used as a balance — only to prove one.
      swordfish_balance_at_import: num(r['Current Balance']) ?? null,
      swordfish_fees_at_import: num(r['All Fees (inc VAT + FCC)']) ?? null,
      swordfish_assigned_to: text(r['Assigned To']),
      current_legal_stage: text(r['Current Legal Stage']),
      legal_stage_date: isoDate(r['Date of Current Legal Stage']) ?? null,
      last_action_at: isoDate(r['Last Action Date']) ?? null,
      last_payment_at: isoDate(r['Last Payment Date']) ?? null,
      source: 'swordfish',
      imported_at: nowIso,
    }
    debtorAccounts.push(a)
    accountByRef.set(ref, a)

    /*
     * Carry the diary date across as a real appointment.
     *
     * The date alone was never enough to work from — that is the whole reason diary_entries
     * exists. What can be recovered is carried: the day, and the agent's name as Swordfish
     * spelled it, so a leader handing the pile out can see whose it was. The owner is the clerk
     * the account went to, where the name matched an active user exactly; otherwise null, and the
     * name is flagged rather than guessed at (see `clerkKey`).
     *
     * Written as 'review' rather than a kind we cannot know, and marked 'swordfish' so nothing
     * in this firm is ever blamed for a date it did not choose.
     */
    if (a.diary_date) {
      diaryEntries.push({
        id: newId(),
        account_id: a.id,
        owner_id: clerkId,
        due_on: a.diary_date,
        kind: 'review',
        reason: text(r['Diary Note']) ?? text(r['Main Comment']) ?? null,
        state: 'open',
        source: 'swordfish',
        created_by_name: text(r['Assigned To']) ?? null,
      })
    }
  }

  /* --------------------------------------------------------------- payments */

  const payments: PaymentRow[] = []
  let orphanPayments = 0
  const paymentIdSeen = new Map<string, string>()
  let paymentsListedTwice = 0
  let paymentsSharingId = 0
  const listedTwiceExamples: string[] = []
  const sharedIdExamples: string[] = []
  const importDateCol = importDateHeading(exports.payments[0])
  let ptcWithoutImportDate = 0
  for (const p of exports.payments) {
    const acc = accountByRef.get((p['Swordfish Reference'] ?? '').trim())
    if (!acc) { orphanPayments++; continue }
    const when = isoDate(p['Payment Date'])
    const amount = num(p['Payment Amount'])
    if (!when || amount === undefined) {
      problem(`A payment on ${p['Swordfish Reference']} has no date or amount and was skipped.`)
      continue
    }
    const type = (p['Payment Type'] ?? '').trim()
    const reversed = isoDate(p['Reversal Date'])
    /*
     * WHICH SIDE OF THE CUT-OFF A PAYMENT FALLS ON IS DECIDED BY ITS IMPORT DATE, like its remittance (Raptor H23).
     * First for PTCs -- one paid in July and captured in October was remitted in October's cycle -- and then, with
     * Swordfish's own remittance beside Raptor's, for trust receipts too (Stephan: "can you make the trust payments
     * also work on the import date as well"): Swordfish's run for 20 Sep - 10 Oct carries receipts banked Friday
     * 18 Sep and none banked Friday 9 Oct. Never earlier than the payment itself -- a capture day before the money
     * moved is a typing slip in Swordfish, and the payment date is then the better witness. payment_cycle_day
     * reads captured_on the same way for an imported receipt of either kind.
     */
    const importedOn = importDateCol ? isoDate(p[importDateCol]) ?? null : null
    const isPtc = type === 'Client Direct'
    if (isPtc && !importedOn) ptcWithoutImportDate += 1
    const cycleDay = importedOn && importedOn > when ? importedOn : when
    /*
     * ONE SWORDFISH PAYMENT, ONCE (S24 · Raptor H22). THE FIRM, 4 Dec, the first real payments file: "account
     * payments, row 0: ... duplicate key value violates unique constraint account_payments_swordfish_id_idx". The
     * export carried the same "Payment Unique ID" on more than one line, the database (rightly) takes a Swordfish
     * payment once, and the whole run was thrown away on its first payment. The same run's own report already
     * showed it from the other side: accounts whose lines came to MORE than "Payments To Date", one of them by
     * exactly double. So it is settled here, per line, and SAID -- never left to the database to refuse:
     *
     *   - THE SAME PAYMENT WRITTEN TWICE (same id, account, date, amount, type and reversal) is one payment. The
     *     second line is left out, and counted.
     *   - THE SAME ID ON LINES THAT DIFFER is not one payment, and which line is right is the firm's question for
     *     Swordfish. Both are money on an account and both are kept; only the first keeps the id, because an id
     *     shared by two different payments identifies neither. Counted, with examples.
     */
    let swordfishId = text(p['Payment Unique ID'])
    if (swordfishId) {
      const sig = `${acc.id}|${when}|${amount}|${type}|${reversed ?? ''}`
      const seen = paymentIdSeen.get(swordfishId)
      if (seen === undefined) paymentIdSeen.set(swordfishId, sig)
      else if (seen === sig) {
        paymentsListedTwice += 1
        if (listedTwiceExamples.length < 10) listedTwiceExamples.push(`${acc.swordfish_reference} ${when} R${amount.toFixed(2)}`)
        continue
      } else {
        paymentsSharingId += 1
        if (sharedIdExamples.length < 10) sharedIdExamples.push(`${acc.swordfish_reference} ${when} R${amount.toFixed(2)} (id ${swordfishId})`)
        swordfishId = null
      }
    }
    payments.push({
      id: newId(),
      account_id: acc.id,
      received_at: `${when}T00:00:00Z`,
      amount,
      method: type || null,
      reference: text(p['Bank Reference']) ?? text(p['Voucher Number']),
      // "All Payments Incl Balances" drops the word Name from this heading. Both spellings are
      // read so a book half-migrated on the older export does not lose the depositor.
      depositor_name: text(p['Payment Depositor']) ?? text(p['Payment Depositor Name']),
      details: text(p['Payment Details']),
      // Only the newer export carries these two. The id makes a re-import idempotent; the
      // commission is the receipt fee as actually charged, which appears in no other report.
      swordfish_payment_id: swordfishId,
      receipt_fee_legacy: num(p['Payment Collection Commission']) ?? null,
      // The client took the money directly and owes us our share. Still a full payment on the
      // account; it settles in the month-end reconciliation rather than arriving in our trust
      // account. Read off Payment Type, which states it, rather than matched out of the free-text
      // details, which merely tend to mention it.
      paid_to_client: type === 'Client Direct',
      // No reversals in the migrated data, but a reversal is a fact about a payment and has to
      // survive the import if one ever appears in a later export.
      reversed_at: reversed ? `${reversed}T00:00:00Z` : null,
      reversal_reason: text(p['Reversal Reason']),
      source: 'swordfish',
      /*
       * THE LINE THE FIRM DREW, applied one receipt at a time.
       *
       * "If the payments come from Swordfish, they're already in there and they've already been
       * approved... except for the ones that doesn't fall in the next payment run."
       *
       * ON OR BEFORE the cut-off, because the cut-off is the last day of a cycle Swordfish paid:
       * a receipt dated that very day is inside it. Off by one here is a day of collections either
       * remitted twice or never.
       */
      paid_over_in_swordfish: cycleDay <= settledThrough,
      /* A settled receipt is approved as at the day it came in -- see PaymentRow. One after the
         cut-off is left for a person, which is the queue the firm expects to find. */
      approved_at: cycleDay <= settledThrough ? `${when}T00:00:00Z` : null,
      /* With no import date a PTC keeps the day of THIS import, which is what the column's default wrote before the
         import date was read (and is said in the report below); a trust receipt keeps its own payment date, so it
         runs on its bank day exactly as it did. */
      captured_on: importedOn ?? (isPtc ? today : when),
    })
  }

  if (ptcWithoutImportDate > 0) {
    problem(importDateCol
      ? `${ptcWithoutImportDate} payments to the client have nothing in "${importDateCol}". A PTC is remitted by the day `
        + 'it was captured; these carry the day of this import instead and will all be on that day\'s remittance.'
      : `The payments file has no import date column, and ${ptcWithoutImportDate} payments in it went to the client. `
        + 'A PTC is remitted by the day it was captured: without that column each carries the day of this import '
        + 'and all of them will be on one remittance. Export "All Payments Incl Balances" with the import date and read it again.')
  }

  if (paymentsListedTwice > 0) {
    problem(`${paymentsListedTwice} payment lines are the same Swordfish payment written twice (same Payment Unique ID, `
      + `account, date and amount). Each was imported ONCE: ${listedTwiceExamples.join('; ')}`
      + `${paymentsListedTwice > listedTwiceExamples.length ? ', and more' : ''}. If any of these really were two payments, `
      + 'say so before approving anything on those accounts.')
  }
  if (paymentsSharingId > 0) {
    problem(`${paymentsSharingId} payment lines carry a Payment Unique ID that an earlier, DIFFERENT line already has `
      + `(another account, date or amount). All were imported as payments, without the id: ${sharedIdExamples.join('; ')}`
      + `${paymentsSharingId > sharedIdExamples.length ? ', and more' : ''}. An id is meant to be one payment -- if the file `
      + 'went through Excel, long ids may have been rounded; export the payments as .csv and compare.')
  }

  /*
   * DO THE PAYMENT LINES ADD UP TO WHAT THE SUMMARY SAYS WAS PAID?
   *
   * THE FIRM, AFTER THE FIRST TEST IMPORT: "The real Swordfish exports fail one reconciliation
   * check. APM20070, APM20097 and GPS4/10080: payment lines don't sum to Payments To Date (off by
   * R400, R500 and R500). Find out why (reversals? different export dates?) before the real
   * migration."
   *
   * THEY FOUND IT BY HAND, BECAUSE NOTHING CHECKED IT. Two exports describe the same money -- the
   * summary's "Payments To Date" and every line in "All Payments Incl Balances" -- and the import
   * read both without ever asking whether they agreed. A balance is built from the LINES, so where
   * they are short the debtor is shown owing more than Swordfish says they do.
   *
   * REVERSALS ARE COUNTED IN, which is the first of the firm's own two hypotheses and the one that
   * can be tested from here: if a reversed payment is the cause, the sum INCLUDING it matches and
   * the sum excluding it does not. The report says which, so the answer is in the import's own
   * problems rather than in a spreadsheet somebody builds afterwards.
   *
   * THE OTHER HYPOTHESIS CANNOT BE TESTED FROM INSIDE ONE IMPORT. Two exports taken on different
   * days is a fact about the files, not about their contents -- a payment banked between the two
   * appears in one and not the other -- so the message names it as the thing to check.
   *
   * REPORTED, NEVER CORRECTED. IMPORTED HISTORY IS FROZEN AT WHAT WAS IMPORTED, and which of the
   * two figures is right is the firm's question for Swordfish.
   */
  {
    const lineTotal = new Map<string, number>()
    const lineTotalLive = new Map<string, number>()
    for (const p of payments) {
      lineTotal.set(p.account_id, (lineTotal.get(p.account_id) ?? 0) + p.amount)
      if (!p.reversed_at) {
        lineTotalLive.set(p.account_id, (lineTotalLive.get(p.account_id) ?? 0) + p.amount)
      }
    }
    const off: { ref: string; summary: number; lines: number; reversalsExplain: boolean }[] = []
    for (const a of debtorAccounts) {
      if (a.payments_to_date === null) continue
      const all = Math.round((lineTotal.get(a.id) ?? 0) * 100) / 100
      const live = Math.round((lineTotalLive.get(a.id) ?? 0) * 100) / 100
      const summary = Math.round(a.payments_to_date * 100) / 100
      /* A CENT EITHER WAY IS ROUNDING across two systems, not a missing payment. */
      if (Math.abs(all - summary) < 0.05) continue
      off.push({
        ref: a.swordfish_reference ?? a.account_number ?? '(no reference)',
        summary, lines: all,
        reversalsExplain: Math.abs(live - summary) < 0.05,
      })
    }
    if (off.length > 0) {
      const byReversal = off.filter((o) => o.reversalsExplain)
      if (byReversal.length > 0) {
        notes.push(
          `${byReversal.length} account${byReversal.length === 1 ? '' : 's'} differ from "Payments `
          + `To Date" by exactly their reversed payments, which is the explanation: the summary `
          + `counts live payments and the line export carries the reversals too.`,
        )
      }
      const unexplained = off.filter((o) => !o.reversalsExplain)
      if (unexplained.length > 0) {
        /*
         * A PROBLEM, NOT A NOTE. The firm's own rule is that a balance they cannot explain must not
         * reach a client statement or payover, and this is exactly that -- named account by account
         * with both figures, because "three accounts disagree" sends somebody hunting for which.
         */
        const named = unexplained.slice(0, 10)
          .map((o) => `${o.ref} (lines ${o.lines.toFixed(2)} against ${o.summary.toFixed(2)})`)
          .join(', ')
        problem(
          `${unexplained.length} account${unexplained.length === 1 ? '' : 's'} where the payment `
          + `lines do not add up to "Payments To Date", and reversals do not explain it: ${named}`
          + `${unexplained.length > 10 ? ', and more' : ''}. The usual cause is the two exports `
          + `being taken on different days, so a payment banked between them is in one and not the `
          + `other -- check the dates on the files before importing. The balance is built from the `
          + `LINES, so where they are short the debtor reads as owing more than Swordfish says.`,
        )
      }
    }
  }

  /*
   * SAY WHERE THE LINE FELL, BEFORE ANYBODY PRESSES IMPORT.
   *
   * This is the one number in the migration that cannot be checked afterwards by looking at the
   * data: both answers import cleanly, and the difference only shows up as a client paid twice or
   * a month never remitted. So the import states it in the firm's own terms -- how many receipts
   * it is treating as history and how many it is putting in front of a person -- rather than
   * leaving it to be discovered from a queue that is the wrong length.
   */
  const sum = (rows: PaymentRow[]) => Math.round(rows.reduce((t, r) => t + r.amount, 0) * 100) / 100
  const swordfish = payments.filter((p) => p.paid_over_in_swordfish)
  const raptors = payments.filter((p) => !p.paid_over_in_swordfish)
  const receipts: ReceiptSplit = {
    cleanBreak: !!options.cleanBreak,
    cutover: settledThrough,
    swordfish: { receipts: swordfish.length, amount: sum(swordfish) },
    raptor: { receipts: raptors.length, amount: sum(raptors) },
  }
  const settledCount = swordfish.length
  const toApprove = raptors.length
  if (payments.length > 0 && options.cleanBreak) {
    /*
     * WHAT SWORDFISH HAS NOT PAID OVER YET, as far as the firm's own rule can say: a cycle is paid on
     * the 11th of the month after it closes (settledThroughDefault), so receipts after that day and up
     * to the cut-over are still Swordfish's to pay. An ESTIMATE from the receipts' dates, and said to
     * be one -- Swordfish cannot report what it owes per client ("Swordfish can do nothing"). Reported
     * so the figure for "Held for Swordfish payovers" has something to be compared with; it is never
     * written anywhere. PTCs are left out: that money went to the client, not into trust.
     *
     * JUDGED AT THE CUT-OVER, not on import day, because that is the day the holding is captured
     * (with the bank's opening balance at its end). At the end of 10 Dec the 11 Dec run has not gone,
     * so 11 Oct - 10 Dec is still Swordfish's to pay -- two cycles, paid 11 Dec and 11 Jan.
     */
    const paidBy = settledThroughDefault(settledThrough)
    const stillOwed = swordfish.filter((p) => !p.paid_to_client && !p.reversed_at
      && p.received_at.slice(0, 10) > paidBy)
    notes.push(
      `Clean break at the end of ${settledThrough}: ${swordfish.length} receipts up to that day `
      + `(R${receipts.swordfish.amount.toFixed(2)}) are Swordfish's to pay over -- they come off the debtors' `
      + 'balances, but Raptor never splits them, never counts them as trust money it received, and no '
      + `payover run can claim them. ${toApprove} received after it (R${receipts.raptor.amount.toFixed(2)}) `
      + 'are Raptor\'s and need approving.',
    )
    if (stillOwed.length > 0) {
      notes.push(
        `Of Swordfish's, ${stillOwed.length} receipts into trust after ${paidBy} `
        + `(R${sum(stillOwed).toFixed(2)}) fall in cycles Swordfish has not yet paid over, going by the `
        + '11th-of-the-next-month rule. That money is still in the trust account and is Swordfish\'s '
        + 'to pay: capture it under Trust settings → Held for Swordfish payovers (with the opening '
        + 'balance at the cut-over), so the overview does not count it as anybody else\'s.',
      )
    }
    if (settledCount === 0) {
      problem(`Every receipt is dated after the cut-over (${settledThrough}), so the whole payment history `
        + 'will land in the approval queue as Raptor\'s. Approving it would pay the clients for money '
        + 'Swordfish has already remitted or will remit. Check the date before importing.')
    }
    /* Nothing after the cut-over is what an import ON the cut-over day looks like: no warning. */
  } else if (payments.length > 0) {
    notes.push(
      `${settledCount} receipts received up to ${settledThrough} (R${receipts.swordfish.amount.toFixed(2)}) `
      + 'are treated as already paid over in Swordfish: they stay out of the approval queue and no '
      + `payover run can claim them. ${toApprove} received after it `
      + `(R${receipts.raptor.amount.toFixed(2)}) need approving in Raptor.`,
    )
    /*
     * AND IT IS A WARNING WHEN NOTHING LANDS ON ONE SIDE, because both shapes are plausible and
     * both are usually wrong. Nothing to approve means the cut-off is later than the firm's last
     * payover and a month of collections will never be remitted; everything to approve means it is
     * earlier than the book goes back and the queue is about to offer years of settled history.
     */
    if (toApprove === 0) {
      problem(`Nothing was left to approve: every receipt is dated on or before ${settledThrough}. `
        + 'If Swordfish has not in fact paid over up to that day, this would leave those '
        + 'collections unremitted. Check the date before importing.')
    }
    if (settledCount === 0) {
      problem(`Every receipt is dated after ${settledThrough}, so the whole payment history will `
        + 'land in the approval queue. Approving it would pay the clients again for money '
        + 'Swordfish has already remitted. Check the date before importing.')
    }
  }

  /* ------------------------------------------------------------------- fees */

  const fees: FeeRow[] = []
  let orphanActions = 0
  let unbilledEvents = 0
  let quarantined = 0
  let quarantinedValue = 0
  const unmappedCharged = new Map<string, { n: number; total: number }>()

  /* Only ACTION_COLUMNS are read here: the worker keeps nothing else of the actions export (see ACTION_COLUMNS). */
  for (const a of exports.actions) {
    const acc = accountByRef.get((a['Swordfish Reference'] ?? '').trim())
    if (!acc) { orphanActions++; continue }
    const when = isoDate(a['Action Date'])
    if (!when) continue

    const name = (a['Action Name'] ?? '').trim()
    const excl = num(a['Action Cost (excl VAT)']) ?? 0
    const code = codeForLegacyName(name)

    // Most of what Swordfish records are audit events — a file uploaded, a sub-status changed.
    // They belong in the account's history but were never billable, so they import as fees of
    // zero rather than being dropped: the history is the point, not the money.
    if (!code && excl === 0) unbilledEvents++

    // A name nobody can classify keeps its history but not its money — a fee filed under a
    // guessed Annexure B item is a wrong statement waiting to be reissued.
    const held = isQuarantinedLegacyName(name)
    if (held) { quarantined++; quarantinedValue += excl }
    if (!code && excl > 0 && !held) {
      const cur = unmappedCharged.get(name) ?? { n: 0, total: 0 }
      cur.n++; cur.total += excl
      unmappedCharged.set(name, cur)
    }

    const cancelled = isoDate(a['Cancel Date']) ?? null
    fees.push({
      id: newId(),
      account_id: acc.id,
      annexure_item: null,
      tariff_effective_from: null,
      description: name || 'Action',
      amount_excl_vat: excl,
      vat_rate: num(a['Action VAT Rate']) ?? 15,
      vat_amount: num(a['Action VAT Charged']) ?? 0,
      // A held fee stays visible but out of the recoverable total until it is classified.
      counts_toward_fee_cap: !held,
      incurred_at: `${when}T00:00:00Z`,
      source: 'swordfish',
      payment_id: null,
      action_code: code ?? null,
      legacy_name: name || null,
      segments: Math.max(1, Math.round(num(a['SMS Count']) ?? 1)),
      // False for an action taken past the Annexure B ceiling, or one that was never chargeable.
      // Both are real history; neither is revenue.
      billed: excl > 0,
      expense_or_fee: text(a['Expense or Fee']),
      destination: text(a['Action Destination']),
      cancelled_at: cancelled,
      cancel_reason: text(a['Cancel Reason']),
      performed_by: text(a['User']),
      swordfish_action_id: text(a['Action ID']),
    })
  }
  for (const [name, v] of unmappedCharged) {
    problem(`${v.n} charged actions named "${name}" (R${v.total.toFixed(2)} excl VAT) have no catalogue entry. Imported at their charged price with no action code.`)
  }

  /* --------------------------------------------------------------- interest */

  const accruals: AccrualRow[] = []
  let orphanInterest = 0
  const seenPeriod = new Set<string>()
  for (const r of exports.interest) {
    const acc = accountByRef.get((r['Swordfish Reference'] ?? '').trim())
    if (!acc) { orphanInterest++; continue }
    const from = isoDate(r['Date From'])
    const to = isoDate(r['Date To'])
    if (!from || !to) continue
    const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86400000))
    // The unique key is (account, start, days). Concurrent accrual streams legitimately share a
    // start date — 804 accounts do — but an identical period twice would double-count.
    const key = `${acc.id}|${from}|${days}`
    if (seenPeriod.has(key)) {
      problem(`${r['Swordfish Reference']}: the period ${from}..${to} appears twice; the second was skipped.`)
      continue
    }
    seenPeriod.add(key)
    const amount = num(r['Interest Added']) ?? 0
    accruals.push({
      id: newId(),
      account_id: acc.id,
      accrued_on: from,
      days,
      opening_balance: 0,
      daily_rate: 0,
      amount_accrued: amount,
      // Swordfish's figure is already the recoverable one: it stops accruing at the in duplum
      // ceiling rather than accruing and then writing back. So the two are equal on import and
      // diverge only once Raptor's own engine starts accruing.
      amount_recoverable: amount,
      capitalised: true,
      source: 'swordfish',
    })
  }

  /* ----------------------------------------------------------------- report */

  const orphanMessage = (n: number, what: string) =>
    `${n} ${what} belong to accounts not in this import and were skipped.`
  for (const [n, what] of [[orphanPayments, 'payments'], [orphanActions, 'actions'], [orphanInterest, 'interest periods']] as const) {
    if (!n) continue
    // On a slice that is the rest of the book, which is the point of a slice, not a fault.
    ;(only ? notes : problems).push(orphanMessage(n, what))
  }
  if (unbilledEvents) notes.push(`${unbilledEvents} actions were audit events with no charge. Imported as history at zero.`)
  if (quarantined) notes.push(`${quarantined} fees totalling R${quarantinedValue.toFixed(2)} excl VAT are held out of the recoverable total pending classification.`)

  /*
   * A client the register puts on a scale but whose mandate we do not hold.
   *
   * The register gives the rates; only the mandate gives the capital boundaries between them.
   * Without those, an account's expected rate cannot be computed and the drift check is blind
   * for that client — so this names exactly which mandates are worth digging out of the filing
   * cabinet, rather than leaving the gap silent.
   */
  const scaledWithoutBands = companies.filter((c) => c.commission_rate === null && !c.commission_bands
    && [...registerRateByPrefix.keys()].some((p) => p.startsWith(c.code ?? '\u0000')))
  for (const c of scaledWithoutBands) {
    notes.push(`${c.name} is on a commission scale in the register but has no signed mandate on file, so the capital boundaries between its rates are unknown. Its accounts import at the rate they were billed and cannot be checked against a mandate.`)
  }

  const oddIds = debtorAccounts.filter((a) => a.debtor_id_number && !/^\d{13}$/.test(a.debtor_id_number)).length
  if (oddIds) notes.push(`${oddIds} accounts have something other than a 13-digit ID in the ID field. Imported as found — it is Swordfish's data, not a mapping fault.`)

  const chargedPerAccount = new Map<string, number>()
  for (const f of fees) chargedPerAccount.set(f.account_id, (chargedPerAccount.get(f.account_id) ?? 0) + f.amount_excl_vat)
  const ceiling = Math.max(0, ...chargedPerAccount.values())
  const feeCeilingHit = [...chargedPerAccount.values()].filter((v) => v >= ceiling * 0.75).length

  /* ------------------------------------------------- debtors per client */

  /*
   * The sixth export, applied last because it enriches accounts the other five built.
   *
   * It is matched on Swordfish Reference, and a row that matches nothing is REPORTED rather than
   * dropped in silence: a debtor whose account is missing means the two exports were taken at
   * different times, which is worth knowing before anybody works from the result.
   */
  const contacts: ContactRow[] = []
  const promises: PromiseRow[] = []
  const accountNotes: NoteRow[] = []

  if (exports.debtors?.length) {
    const d = readDebtorsPerClient(exports.debtors, now)
    problems.push(...d.problems)
    notes.push(...d.notes)

    let matched = 0
    let unmatched = 0
    for (const [ref, patch] of d.patches) {
      const account = accountByRef.get(ref)
      if (!account) { unmatched++; continue }
      matched++
      // Only overwrite where this export actually has something. A blank column here must not
      // erase a name the account summary supplied.
      for (const [k, v] of Object.entries(patch)) {
        if (v !== null && v !== undefined) (account as unknown as Record<string, unknown>)[k] = v
      }
      for (const c of d.contactsByRef.get(ref) ?? []) contacts.push({ ...c, account_id: account.id })
      for (const p of d.promisesByRef.get(ref) ?? []) promises.push({ ...p, account_id: account.id })
      for (const n of d.notesByRef.get(ref) ?? []) accountNotes.push({ ...n, account_id: account.id })
    }

    notes.push(`Debtor details matched ${matched.toLocaleString('en-ZA')} of ${d.stats.rows.toLocaleString('en-ZA')} rows.`)
    if (unmatched) {
      problems.push(
        `${unmatched} debtors in Debtors Per Client have no matching account in the Client Account `
        + `Summary. The two exports were probably taken at different times.`,
      )
    }
    const withoutDetails = debtorAccounts.length - matched
    if (withoutDetails > 0) {
      notes.push(`${withoutDetails.toLocaleString('en-ZA')} accounts got no debtor details — they are not in that export.`)
    }
  }

  /*
   * A NAME RAPTOR DOES NOT KNOW IS FLAGGED. The firm: "there's a user mentioned here that's not on
   * the system ... specifically valuable for old clerks that have already left the firm, or if we
   * forget to upload their details." Their accounts arrive unassigned for a team leader; their
   * history keeps their name as Swordfish wrote it (actions, notes, diary), so nothing they did is
   * lost or credited to somebody else.
   */
  const named = (m: Map<string, number>) => [...m].sort((x, y) => y[1] - x[1])
    .map(([n, k]) => `${n.replace(/\s+/g, ' ')} (${k})`).join(', ')
  if (unknownClerks.size > 0) {
    const n = [...unknownClerks.values()].reduce((x, y) => x + y, 0)
    problem(`${n} ${n === 1 ? 'account is' : 'accounts are'} with ${unknownClerks.size === 1 ? 'a Swordfish clerk who is' : `${unknownClerks.size} Swordfish clerks who are`} not a Raptor user: `
      + `${named(unknownClerks)}. Imported unassigned, with the clerk's name kept. Add them as users if they are still with the firm, then give the accounts to them.`)
  }
  if (inactiveClerks.size > 0) {
    const n = [...inactiveClerks.values()].reduce((x, y) => x + y, 0)
    problem(`${n} ${n === 1 ? 'account is' : 'accounts are'} with ${inactiveClerks.size === 1 ? 'a clerk whose' : 'clerks whose'} Raptor user is no longer active: `
      + `${named(inactiveClerks)}. Imported unassigned for a team leader to hand out.`)
  }
  if (assignedToClerk > 0) {
    notes.push(`${assignedToClerk.toLocaleString('en-ZA')} ${assignedToClerk === 1 ? 'account went to the clerk Swordfish had it' : 'accounts went to the clerk Swordfish had them'} with.`)
  }
  /* People named on imported actions who are not users: their history keeps their name. */
  const actors = new Set<string>()
  for (const f of fees) {
    const who = f.performed_by
    if (who && !NO_CLERK.has(clerkKey(who)) && !clerkByKey.has(clerkKey(who))) actors.add(who.replace(/\s+/g, ' '))
  }
  if (actors.size > 0) {
    notes.push(`Actions name ${actors.size} ${actors.size === 1 ? 'person who is not a Raptor user' : 'people who are not Raptor users'}: `
      + `${[...actors].sort().slice(0, 30).join(', ')}${actors.size > 30 ? ', …' : ''}. Their history is kept under their name.`)
  }

  /* THE JOINED CLIENTS ARE NOT WRITTEN -- they are in Raptor already. Kept in `companies` until here so every
     account's expected commission was read off the existing client's own mandate. */
  const joinedIds = new Set(joinedClients.map((j) => j.id))
  return {
    companies: companies.filter((c) => !joinedIds.has(c.id)),
    joinedClients,
    clientCodes,
    handovers,
    debtorAccounts,
    payments,
    fees,
    accruals,
    contacts,
    promises,
    accountNotes,
    diaryEntries,
    problems,
    notes,
    receipts,
    stats: {
      capital: debtorAccounts.reduce((t, a) => t + a.capital_handed_over, 0),
      paid: payments.reduce((t, p) => t + p.amount, 0),
      paidToClient: payments.filter((p) => p.paid_to_client).length,
      feesInclVat: fees.reduce((t, f) => t + f.amount_excl_vat + f.vat_amount, 0),
      interest: accruals.reduce((t, i) => t + i.amount_accrued, 0),
      commissionDrift,
      commissionUnknown,
      feeCeilingHit,
      freeBillableActions: fees.filter((f) => f.action_code && !f.billed).length,
      unbilledEvents,
    },
  }
}

/**
 * The tables an import writes, in dependency order. Exported so the writer and the wipe agree
 * about what an import consists of, rather than each keeping its own list.
 */
export const IMPORT_TABLES = [
  'companies', 'handovers', 'debtor_accounts', 'account_payments', 'account_fees',
  'account_interest_accruals', 'account_contacts', 'promises_to_pay', 'account_notes',
  'diary_entries',
] as const

/**
 * What a wipe clears, in reverse dependency order.
 *
 * Deliberately an explicit list rather than every table: profiles, teams and targets are
 * configuration a person set up by hand, and an import must never be the thing that deletes them.
 */
export const WIPE_TABLES = [
  'diary_entries',
  'account_documents', 'account_notes', 'promises_to_pay', 'account_contacts',
  'account_interest_accruals', 'account_fees', 'payment_allocations', 'account_payments',
  'debtor_accounts', 'handovers', 'notifications', 'activities', 'tasks', 'proposals',
  'deals', 'contacts', 'leads', 'companies',
] as const

/**
 * THE RUN, RECORDED WITH ITS BATCH (`swordfish_import_runs`, keyed on the same id every client, batch
 * and account of the run is stamped with).
 *
 * The cut-over is the one number in the migration that cannot be read back out of the data
 * afterwards: a receipt flagged `paid_over_in_swordfish` looks the same whether it was flagged by a
 * clean break at 10 December or by a "Swordfish has paid up to" line at 10 November, and the two mean
 * different things about who still owes a client that money. So the run keeps the date, the choice,
 * the count and amount each way, and the report as it was shown -- written BEFORE the first row, so
 * that even a half-import a failed discard leaves behind can be told apart from a finished one
 * (`completed_at`, stamped at the end; `discarded_at`, stamped by discard_import_batch).
 *
 * Figures as the plan computed them, nothing recalculated: this describes the import, it is not a
 * second opinion on it.
 */
export function importRunRecord(plan: ImportPlan, batch: string, wipedFirst: boolean) {
  return {
    id: batch,
    clean_break: plan.receipts.cleanBreak,
    cutover_on: plan.receipts.cutover,
    swordfish_receipts: plan.receipts.swordfish.receipts,
    swordfish_amount: plan.receipts.swordfish.amount,
    raptor_receipts: plan.receipts.raptor.receipts,
    raptor_amount: plan.receipts.raptor.amount,
    accounts: plan.debtorAccounts.length,
    clients: plan.companies.length,
    wiped_first: wipedFirst,
    report: { notes: plan.notes, problems: plan.problems },
  }
}

/**
 * THE SPLIT IN ONE SENTENCE, for the screen after the import and for a run read back later. Each mode
 * in its own words: a clean break hands receipts to SWORDFISH to pay over; the older line calls them
 * history Swordfish has already paid. The same figures either way.
 */
export function receiptSplitLine(r: ReceiptSplit): string {
  const each = (side: { receipts: number; amount: number }) =>
    `${side.receipts} ${side.receipts === 1 ? 'receipt' : 'receipts'} (R${side.amount.toFixed(2)})`
  return r.cleanBreak
    ? `Clean break at the end of ${r.cutover}: ${each(r.swordfish)} are Swordfish's to pay over; `
      + `${each(r.raptor)} after it are Raptor's.`
    : `Swordfish paid over up to ${r.cutover}: ${each(r.swordfish)} are history; `
      + `${each(r.raptor)} after it need approving in Raptor.`
}

/** A `swordfish_import_runs` row back as the split it recorded. */
export function runAsSplit(row: {
  clean_break: boolean; cutover_on: string
  swordfish_receipts: number; swordfish_amount: number | string
  raptor_receipts: number; raptor_amount: number | string
}): ReceiptSplit {
  return {
    cleanBreak: row.clean_break,
    cutover: row.cutover_on,
    swordfish: { receipts: row.swordfish_receipts, amount: Number(row.swordfish_amount) },
    raptor: { receipts: row.raptor_receipts, amount: Number(row.raptor_amount) },
  }
}

export function planRows(plan: ImportPlan): Record<(typeof IMPORT_TABLES)[number], object[]> {
  return {
    companies: plan.companies,
    handovers: plan.handovers,
    debtor_accounts: plan.debtorAccounts,
    account_payments: plan.payments,
    account_fees: plan.fees,
    account_interest_accruals: plan.accruals,
    account_contacts: plan.contacts,
    promises_to_pay: plan.promises,
    account_notes: plan.accountNotes,
    diary_entries: plan.diaryEntries,
  }
}

/**
 * WHAT "DELETE EVERYTHING FIRST" WOULD ACTUALLY DELETE, COUNTED BEFORE ANYBODY TICKS IT.
 *
 * THE FIRM, AFTER THE FIRST TEST IMPORT: "The 'Delete everything first' tickbox sits next to a
 * normal import. One wrong tick wipes every client, lead, deal, contact, task, activity and
 * account. Move it behind a 'Start over' link, say exactly what will be deleted ('1 client and 8
 * accounts')."
 *
 * A LIST OF TABLE NAMES IS NOT A WARNING. "every client, lead, deal, contact, task, activity and
 * account" is true of an empty database and of a live one, so it reads the same the day it costs
 * nothing and the day it costs the firm its book. Four real numbers do not.
 *
 * HEAD COUNTS, so this is four cheap round trips rather than four tables pulled into a browser --
 * and the only four the firm named, rather than all nineteen, because a reader counting rows in
 * `account_interest_accruals` has stopped reading.
 */
export interface WipeToll {
  clients: number
  accounts: number
  leads: number
  deals: number
}

/*
 * THE CLIENT IS PASSED IN rather than imported: this file is read by the QA layer, which cannot
 * resolve the browser's Supabase client at all -- the same split emailStyle and firmSettingsRow are
 * already in, for the same reason.
 */
export interface CountableDb {
  from(table: string): {
    select(columns: string, options: { count: 'exact'; head: true }):
      PromiseLike<{ count: number | null; error: unknown }>
  }
}

export async function countWhatAWipeWouldDelete(db: CountableDb): Promise<WipeToll> {
  const one = async (table: string): Promise<number> => {
    const { count, error } = await db.from(table).select('id', { count: 'exact', head: true })
    /* A COUNT THAT FAILED IS NOT A ZERO. Zero reads as "nothing to lose", which is the one thing
       this must never say wrongly, so an unreadable count comes back as -1 and the screen refuses
       to offer the wipe at all. */
    return error ? -1 : (count ?? 0)
  }
  const [clients, accounts, leads, deals] = await Promise.all([
    one('companies'), one('debtor_accounts'), one('leads'), one('deals'),
  ])
  return { clients, accounts, leads, deals }
}

/** The toll in the firm's own words: "1 client and 8 accounts". */
export function wipeTollLine(toll: WipeToll): string {
  const n = (count: number, one: string, many: string) =>
    `${count.toLocaleString('en-ZA')} ${count === 1 ? one : many}`
  const parts = [n(toll.clients, 'client', 'clients'), n(toll.accounts, 'account', 'accounts')]
  if (toll.leads > 0) parts.push(n(toll.leads, 'lead', 'leads'))
  if (toll.deals > 0) parts.push(n(toll.deals, 'deal', 'deals'))
  return parts.length === 2
    ? parts.join(' and ')
    : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

/** True where any count failed to come back. The screen must not offer a wipe it cannot describe. */
export function tollIsUnknown(toll: WipeToll): boolean {
  return toll.clients < 0 || toll.accounts < 0 || toll.leads < 0 || toll.deals < 0
}
