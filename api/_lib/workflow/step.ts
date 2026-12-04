import type { SupabaseClient } from '@supabase/supabase-js'
import { sendAsUser } from '../email/sendAsUser.js'
import { sendSms, toMsisdn } from '../sms/connectMobile.js'
import { accountMergeValues } from '../../../src/lib/accountMergeValues.js'
import { buildStatement, computeBalance } from '../../../src/lib/accountBalance.js'
import { statementDocument, unfilledFields } from '../../../src/lib/debtorStatement.js'
import { summaryOfAccount } from '../../../src/lib/accountSummaryLetter.js'
import { UNASSIGNED_MAILBOX } from '../../../src/lib/unassignedMailbox.js'
import { balanceInputFor } from '../../../src/lib/balanceInput.js'
import { balanceAccountFromRow, fetchLedgerRows } from '../../../src/lib/storedBalance.js'
import { planSend, type StepTemplate } from '../../../src/lib/workflowSend.js'
import { smsCost } from '../../../src/lib/smsSegments.js'
import { itemAmountFor, scheduleFor } from '../../../src/lib/annexureB.js'
import { letterToPdf, letterFilename } from '../../../src/lib/letterPdf.js'
import { emailBodyHtml } from '../../../src/lib/emailStyle.js'
import { emailRecipients, toLine } from '../../../src/lib/sendTo.js'
import type { LetterDocument } from '../../../src/lib/letterDocument.js'
import { brandFor, charterFor } from './fonts.js'
import { isBrand } from '../../../src/lib/brandFonts.js'
import { letterheadFor } from './letterhead.js'
import { siteOrigin } from './siteOrigin.js'
import { ARRANGEMENT_TITLE, arrangementDocument } from '../../../src/lib/arrangementDocument.js'
import { newToken, signingButtonHtml, signingLink } from '../../../src/lib/signingRules.js'
import { moneyZa } from './locale.js'
import { toSettings as toFirmSettings } from '../../../src/lib/firmSettingsRow.js'
import { notifyHeld } from './notify.js'
import { nextUnpaidFromRow } from '../../../src/lib/ptpSchedule.js'
import type { Arrangement } from '../../../src/lib/arrangements.js'
import { toSettlement } from '../../../src/lib/settlement.js'
import {
  chargeItemWith, type ChargeDb, type ChargeResult,
} from '../../../src/lib/chargeEngine.js'

import {
  disputeDaysPhrase, disputeWindow, noticeRespondBy,
} from '../../../src/lib/disputeWindow.js'
import { repaymentPlan, settlementLadder } from '../../../src/lib/repaymentPlan.js'
import { repaymentLetter, repaymentLetterRefusal } from '../../../src/lib/repaymentLetter.js'
import { sendingPaused } from '../sendingPaused.js'

/** The workflows whose sends are never charged, by what starts them. See planSend.paidUp. */
/** How long a claim on a step stands. Longer than a function can live (300 s), so only a dead pass outlasts it. */
export const CLAIM_MINUTES = 15

export const FREE_TRIGGERS = new Set(['settlement_accepted', 'settlement_countered', 'settlement_declined'])

/**
 * ONE STEP OF ONE RUN, DECIDED AND ACTED ON.
 *
 * Lifted out of the morning run because a person pressing "Send it now" on a held step has to
 * take exactly the same path -- the same guards, the same wording, the same fee, the same record.
 * Written twice, the button and the cron would drift, and the drift would show up as a debtor
 * charged differently depending on who happened to send the notice.
 *
 * WHAT IT DOES NOT DO IS DECIDE WHETHER IT MAY GO. `planSend` decides, and it is pure and
 * checked; this fetches what planSend needs, does what it says, and writes down what happened.
 * A release lifts one refusal inside planSend and nothing here changes at all.
 */
export interface DueStep {
  id: string
  node_id: string
  due_on: string
  /**
   * EVERY STATE, not only the two the morning run selects.
   *
   * The cron asks for pending and held; a release reads ONE step by its id, and that row may be
   * in any state at all -- which is exactly what the route has to check before it does anything.
   * Narrowed to the cron's two, the release route could not even ask "has this already gone?"
   * without the compiler calling the comparison unintentional.
   *
   * Only `!== 'held'` is read from it here, which is true of every value.
   */
  state: 'pending' | 'held' | 'sent' | 'cancelled' | 'failed' | 'skipped'
  /** The reason already on it, if it is already held. What a new reason is compared against. */
  note: string | null
  run_id: string
  /**
   * WHICH INSTALMENT OF THE ARRANGEMENT THIS STEP IS ABOUT -- 0 where it is about the run.
   *
   * READ FOR ONE THING ONLY: finding the message this one goes out behind. Two steps of a pair
   * share a date AND an instalment, and on a weekly arrangement two DIFFERENT instalments' steps
   * can share the date, so the date alone would pair an SMS with the wrong email.
   *
   * WHAT THE NOTICE QUOTES IS NOT THIS. {{ptp_amount}} and {{ptp_date}} come from nextUnpaid --
   * the earliest instalment not yet paid, decided on the morning the message goes -- which is the
   * one definition ptpSchedule argues is right on all five arrangement notices. A step dated off
   * instalment 3 while instalment 2 is still owed should quote the one the debtor owes.
   *
   * OPTIONAL BECAUSE THE RELEASE ROUTE READS ONE STEP BY ID and its select is the narrow one; an
   * absent column reads as 0, which is what every step planned before instalments existed is.
   */
  instalment_no?: number
  workflow_runs: { id: string; account_id: string; version_id: string; started_on: string }
}

export type StepOutcome = {
  result: 'sent' | 'held' | 'stillHeld' | 'failed' | 'skipped'
  note: string | null
  /** How many people were told, where this was news. */
  told?: number
}

export async function runOneStep(
  admin: SupabaseClient, step: DueStep, today: string,
  /**
   * WHO PRESSED THE BUTTON, WHERE ONE WAS PRESSED.
   *
   * Absent on the morning run, which is the ordinary case: nobody pressed anything, so
   * `needsRelease` steps stay held and `sent_by` stays null. Present on a release, where it does
   * two things -- lifts the one refusal in planSend that waits for a person, and puts a name
   * against the send. The second matters as much as the first: "who sent this section 129" is a
   * question asked long afterwards, and "the system" is not an answer.
   */
  releasedBy?: string,
  /**
   * THE FIRM'S CLOCK, AND WHETHER TO SEND AT ALL (prompt 10).
   *
   * `now` is the moment a send is stamped with -- the database's raptor_now(), which on staging is
   * the staging clock's day. `skipSends` is a staging clock JUMP: the step is decided exactly as it
   * would have been that morning, and if it would have gone it is recorded 'skipped' instead of
   * sent -- no message, no fee (nothing was sent, so nothing is chargeable under Annexure B).
   */
  options: { now?: Date; skipSends?: boolean } = {},
): Promise<StepOutcome> {
  const run = step.workflow_runs

  /*
   * HOLD IT, AND TELL SOMEBODY ONLY IF THIS IS NEWS.
   *
   * The reason goes on the step every time, because that is the record. The NOTIFICATION goes out
   * only when the reason is new or has changed -- CLAUDE.md's rule that a warning firing when
   * nothing is wrong is worse than no warning, and here the cost is exact: a section 129 waiting
   * for a person waits every morning until somebody releases it, so a daily notification would
   * teach the collector to clear the bell without reading it. On the one message that means a
   * statutory demand has not gone out.
   *
   * `account` and `debtorName` are passed in rather than read here because the early holds happen
   * before the account has been fetched -- and a hold that cannot name the account is still a
   * hold worth recording.
   */
  const hold = async (note: string, about?: {
    accountId: string; collectorId: string | null; debtorName: string | null; caseNumber: string | null
    stepLabel: string
  }): Promise<StepOutcome> => {
    const isNews = step.state !== 'held' || step.note !== note
    await admin.from('workflow_run_steps').update({ state: 'held', note }).eq('id', step.id)
    if (!isNews) return { result: 'stillHeld', note }
    const told = about ? await notifyHeld(admin, { ...about, reason: note }) : 0
    return { result: 'held', note, told }
  }

  /* ---------- everything planSend needs, in as few round trips as this will go ---------- */

  const [nodeRes, accountRes, firmRes, versionRes] = await Promise.all([
    admin.from('workflow_nodes')
      .select('id, phase_id, key, kind, label, description, day, deadline_days, deadline_unit, channel, template_id, template_company_id, after_minutes, needs_release, statutory, assign_to, x, y, ordinal, anchor, anchor_offset, anchor_unit')
      .eq('id', step.node_id).maybeSingle(),
    admin.from('debtor_accounts')
      .select('*, companies(name, account_owner_id)')
      .eq('id', run.account_id).maybeSingle(),
    admin.from('firm_settings').select('*').maybeSingle(),
    /* What started this run -- read for one thing: the client's answer to a settlement is never charged (below). */
    admin.from('workflow_versions').select('trigger_kind').eq('id', run.version_id).maybeSingle(),
  ])
  const nodeRow = nodeRes.data
  const account = accountRes.data
  const firm = firmRes.data
  if (!nodeRow) return hold('The step this run was built from is no longer in the workflow.')
  if (!account) return hold('The account this run belongs to could not be read.')
  if (!firm) {
    return hold('The firm’s own details have not been filled in, so a notice cannot be addressed.', {
      accountId: account.id as string, collectorId: (account.assigned_to as string) ?? null,
      debtorName: debtorNameOf(account), caseNumber: (account.case_number as string) ?? null,
      stepLabel: (nodeRow.label as string) ?? 'A workflow step',
    })
  }

  const node = toNode(nodeRow)

  const [contactsRes, collectorRes, liaisonRes, templatesRes, ledgerRes, priorRes, promiseRes,
    disputeRes, noticesRes, settlementRes, runToRes] = await Promise.all([
    admin.from('account_contacts').select('kind, value, is_primary, retired_at').eq('account_id', account.id),
    account.assigned_to
      ? admin.from('profiles').select('id, name, phone, email, whatsapp').eq('id', account.assigned_to).maybeSingle()
      : Promise.resolve({ data: null }),
    account.companies?.account_owner_id
      ? admin.from('profiles').select('id, name, phone, email, whatsapp').eq('id', account.companies.account_owner_id).maybeSingle()
      : Promise.resolve({ data: null }),
    admin.from('message_templates')
      .select('id, kind, subject, body, audience, name, attachment_id, attaches_schedule, attaches_statement, attaches_summary, seed_key')
      .in('id', [node.templateId, node.templateCompanyId].filter(Boolean) as string[]),
    fetchLedgerRows(admin, [account.id as string]),
    /* Did the step this one follows actually go? Only asked where the node says it follows one --
       `afterMinutes` is what carries that, and the handover SMS is the reason it exists. */
    node.afterMinutes === null
      ? Promise.resolve({ data: null })
      /* THE SAME DAY AND THE SAME INSTALMENT. The date alone was enough while every step was
         dated off the run; on a weekly arrangement the default three working days after
         instalment 1 and the reminder two working days before instalment 2 share a Thursday, and
         this SMS would then be waiting on the wrong email -- see slotOf in stepPairs.ts. */
      : admin.from('workflow_run_steps').select('state')
        .eq('run_id', step.run_id).eq('due_on', step.due_on)
        .eq('instalment_no', step.instalment_no ?? 0).neq('id', step.id)
        .order('state').limit(1).maybeSingle(),
    /*
     * THE LIVE ARRANGEMENT, WHICH IS WHAT {{ptp_amount}} AND {{ptp_date}} COME FROM.
     *
     * READ FOR EVERY STEP, NOT ONLY THE ARRANGEMENT'S OWN. A section 129 template does not quote
     * these fields, so on the collections sequence this row is fetched and unused -- one indexed
     * read against one account, against the alternative of the runner having to know which node
     * belongs to which sequence in order to decide what to load. Guessing that wrong is a notice
     * held on a placeholder it could have answered.
     *
     * `defaulted` COUNTS AS LIVE. It is the 48 hours the default letter promises, during which the
     * arrangement is still on its existing terms and a payment revives it -- so the letter and the
     * SMS that go out in that window must still be able to quote the instalment that was missed.
     */
    admin.from('promises_to_pay')
      .select('id, amount, due_on, arrangement, day_of_month, on_last_day, day_of_week, instalments_kept, total_promised')
      .eq('account_id', account.id).in('status', ['open', 'defaulted'])
      .order('created_at', { ascending: false }).limit(1).maybeSingle(),
    /*
     * THE OPEN DISPUTE, WHICH IS WHAT THE FOUR {{dispute_*}} FIELDS COME FROM.
     *
     * READ FOR EVERY STEP, for the same reason the arrangement above is: a section 129 does not
     * quote these fields and the read costs one indexed row, against the alternative of the runner
     * having to know which node belongs to which sequence before it can decide what to load.
     *
     * THE NEWEST OPEN ONE. A closed dispute is a finding already given, and a message about it
     * would quote a window that ran out; `alleged_on desc` rather than raised_at, because the
     * notice quotes the day the debtor SAID it and that is the date this is about.
     *
     * kind = 'dispute' AND NOT THE OTHER TWO. account_queries also carries 'help' -- an agent asking
     * a team leader -- and 'litigation'. Neither is something a debtor alleged, and merging either
     * into a notice would tell a debtor their account is disputed because a collector asked for
     * supervision.
     */
    admin.from('account_queries')
      .select('description, alleged_on, received_on')
      .eq('account_id', account.id).eq('kind', 'dispute').neq('status', 'closed')
      .order('alleged_on', { ascending: false, nullsFirst: false })
      .limit(1).maybeSingle(),
    /*
     * THE STATUTORY NOTICES ALREADY SENT ON THIS ACCOUNT, and their own periods, which is what the
     * dispute window is measured against.
     *
     * STATUTORY ONLY, and that is the filter that matters. A dispute message must not reset the
     * clock the section 129 started -- but nor may the dispute REQUEST become the notice the next
     * one is measured against, and it declares a ten-day period of its own. `statutory` is the
     * column that separates "a notice the Act or the mandate requires" from a letter the firm chose
     * to send, so it is the one asked here.
     *
     * ACROSS EVERY RUN ON THE ACCOUNT, not only this one: the demand and the dispute sequence are
     * two different runs by design, and the window belongs to the account rather than to a run.
     */
    admin.from('workflow_run_steps')
      .select('sent_at, workflow_nodes!inner(deadline_days, deadline_unit, statutory), workflow_runs!inner(account_id)')
      .eq('workflow_runs.account_id', account.id)
      .eq('workflow_nodes.statutory', true)
      .eq('state', 'sent'),
    /*
     * THE SETTLEMENT, WHICH IS WHAT THE THREE {{settlement_*}} FIELDS COME FROM -- read for every
     * step for the reason the arrangement and the dispute are. accountMergeValues answers them only
     * off an approved, unlapsed offer, so an unattended message quoting them on an account with
     * nothing agreed HOLDS rather than telling a debtor a figure the client never accepted.
     */
    admin.rpc('account_settlement', { p_account: account.id }),
    /*
     * WHO THE RUN'S EMAILS GO TO (Raptor H22): the addresses ticked when it was started. Read off the run HERE rather
     * than added to the five selects that build a DueStep -- a column one of them forgot would read as "nobody chose"
     * and quietly send a section 129's later notices to the primary alone, with nothing failing.
     */
    admin.from('workflow_runs').select('email_to').eq('id', run.id).maybeSingle(),
  ])

  const collector = collectorRes.data
  /*
   * THE MAILBOX THE MESSAGE LEAVES BY, and it is the collector's.
   *
   * The wording names them -- "{{collector_name}} will contact you" -- and invites a reply to
   * them, so a reply must land where they will see it. Sent from a firm-wide mailbox instead, a
   * debtor's answer arrives somewhere nobody is reading on behalf of this account.
   *
   * HELD, NEVER SENT FROM SOMEBODY ELSE'S NAME. An account with no collector, or a collector with
   * no connected mailbox, is a thing a team leader can put right in a minute; a statutory demand
   * signed by the wrong person is not.
   */
  /*
   * ...EXCEPT THE FIRM'S LEGAL MAILBOX, WHERE NOBODY HOLDS THE ACCOUNT (Stephan, 4 Nov: "we should have email address
   * like for people that are not assigned ... I think legal"). Not "somebody else's name": the message is signed by
   * The Pre-Legal Department (UNASSIGNED_NAME) and a reply lands in a mailbox the firm reads for exactly these. Until
   * legal@ is connected in Raptor, the step still holds -- and says what would let it go.
   */
  let senderId: string | null = collector?.id ?? null
  if (node.channel === 'email' && !senderId) {
    const { data: legal } = await admin.from('email_connections').select('user_id').ilike('email', UNASSIGNED_MAILBOX).maybeSingle()
    senderId = (legal?.user_id as string | undefined) ?? null
  }
  if (node.channel === 'email' && !senderId) {
    return hold(
      `Nobody is assigned to this account, and ${UNASSIGNED_MAILBOX} is not connected in Raptor, so there is no mailbox for the notice to go out from.`,
      about(account, node.label, null),
    )
  }

  const rows = (templatesRes.data ?? []) as TemplateRow[]
  const attachments = await lettersFor(admin, rows)
  const asStepTemplate = (id: string | null): StepTemplate | null => {
    const r = rows.find((t) => t.id === id)
    if (!r) return null
    return {
      id: r.id, kind: r.kind, subject: r.subject, body: r.body, audience: r.audience,
      /*
       * THE SCHEDULE FIRST, where the wording asks for one. A row carrying both is not a case the
       * library can produce -- the schedule is on two arrangement emails and neither names a letter
       * -- and if it ever were, the built one is the one that is about THIS account.
       *
       * Handed over as a document rather than as bytes, exactly like a stored letter, so everything
       * downstream is unchanged: planSend reads its merge fields, letterProblems refuses it if the
       * account cannot fill them, and the same code draws the PDF.
       */
      attachment: r.attaches_schedule && scheduleDoc
        ? { key: 'Payment arrangement schedule', doc: scheduleDoc }
        /* THE STATEMENT, BUILT FOR THIS ACCOUNT TODAY (message_templates.attaches_statement): the arrangement
           reminder carries it, so the debtor holds the figure as it stands two days before they pay. */
        : r.attaches_statement
          ? { key: 'Statement of account', doc: statementDocument(buildStatement(balanceInput), Number(account.capital_handed_over ?? 0), today, moneyZa) }
          : r.attachment_id
          ? (attachments.get(r.attachment_id) ?? null)
          : null,
    }
  }

  /*
   * THE ACCOUNT AS THE ARITHMETIC SEES IT, named once.
   *
   * The balance the notice quotes and the projection the repayment schedule is drawn from are the
   * SAME position -- written out twice they would eventually disagree, and the two people who would
   * compare them are the debtor holding the schedule and the collector reading the notice.
   */
  /*
   * THROUGH THE SAME ASSEMBLY AS THE ACCOUNT PAGE (S9, 19 Oct, the firm's go-ahead). This was a
   * hand-built copy -- its own ledger reader (`ledgersFor`) and its own position -- and it had
   * drifted from the page in four ways, every one of which put a different figure in a statutory
   * notice from the one on the debtor's account: no `annexure_item` / `payment_id`, so a receipt
   * fee raised as a fee row was counted twice; every cancelled fee dropped, so the imported promise
   * to pay -- the one cancelled fee that still stands -- went missing; rejected receipts left in as
   * payments; and no ended / prescription, so a settled or prescribed account kept accruing. Now the
   * ledgers are read with storedBalance's columns (fetchLedgerRows, the list's and the nightly job's
   * reader) and the position is balanceInputFor's, which is what AccountDetail builds. One
   * assembly, so the notice, the page, the list and the sort cannot disagree.
   */
  const ledgerRows = ledgerRes.get(account.id as string) ?? { payments: [], fees: [], accruals: [] }
  const balanceInput = balanceInputFor({ account: balanceAccountFromRow(account), ledgers: ledgerRows, today })
  const { accrueTo: _accrueTo, ...position } = balanceInput
  void _accrueTo
  const balance = computeBalance(balanceInput)

  /*
   * THE ACCOUNT'S OWN REPAYMENT SCHEDULE, where the wording being sent carries one.
   *
   * THE FIRM: "put it in the emails for this payment arrangement schedule... maybe it just goes out
   * automatically once the payment has been recorded." So the arrangement confirmation now leaves
   * with a page showing what the arrangement will cost, what it would cost paid faster, and how far
   * the debtor already is -- built here because it cannot be a stored template: its length is the
   * answer. See message_templates.attaches_schedule.
   *
   * NULL RATHER THAN A HOLD WHERE IT CANNOT BE BUILT. Three honest cases -- no arrangement on the
   * account, an offer that never clears it, one that outruns the horizon -- and in all three the
   * confirmation itself is still true and worth sending. Holding the step would stop a debtor being
   * told their arrangement is confirmed because an illustration of it could not be drawn.
   *
   * BUILT ONCE, whichever audience the node resolves to: the schedule is about the account and the
   * money, and there is no individual and company version of arithmetic.
   */
  const scheduleDoc = (() => {
    const promise = promiseRes.data
    if (!promise || !promise.arrangement || !promise.due_on) return null
    if (!(Number(promise.amount) > 0)) return null
    const recurring = {
      arrangement: promise.arrangement as 'once_off' | 'weekly' | 'monthly',
      dueOn: promise.due_on as string,
      dayOfMonth: (promise.day_of_month as number | null) ?? null,
      onLastDay: Boolean(promise.on_last_day),
      dayOfWeek: (promise.day_of_week as number | null) ?? null,
    }
    const plan = repaymentPlan({
      account: position, instalment: Number(promise.amount), schedule: recurring,
    })
    /* The same refusal the collector's own panel shows, so a schedule the screen would not offer is
       not one the runner quietly posts. */
    if (repaymentLetterRefusal(plan) !== null) return null
    return repaymentLetter({
      plan,
      /* A SCHEDULE HERE, NOT A SIMULATION, and it is the only caller that says so. This one rides
         with the CONFIRMATION -- the arrangement has been agreed and recorded, and a page headed
         "payment simulation" would read as the firm still weighing up what it had just agreed to.
         The calculator's copy goes out mid-negotiation and is the other one. */
      purpose: 'schedule',
      money: moneyZa,
      each: recurring.arrangement === 'weekly' ? 'a week' : 'a month',
      balanceToday: balance.balance,
      faster: settlementLadder({ account: position, schedule: recurring }, plan),
      paidSoFar: balance.payments,
    })
  })()

  /*
   * HOW LONG THE DEBTOR HAS, worked out before the merge because two fields come out of it.
   *
   * Computed even where there is no dispute -- disputeWindow is arithmetic on two dates and costs
   * nothing -- and then offered only where there is one, so the 'fresh' ten days of an account
   * with no demand cannot leak onto a notice that is not about a dispute at all.
   */
  const window = disputeWindow(today, noticeRespondBy(
    ((noticesRes.data ?? []) as unknown as NoticeStepRow[]).flatMap((r) => {
      /* A step with no sent_at is not a sent step, whatever its state column says. */
      const sentOn = r.sent_at ? r.sent_at.slice(0, 10) : null
      if (!sentOn) return []
      const n = oneOf(r.workflow_nodes)
      return [{
        sentOn,
        deadlineDays: n?.deadline_days ?? null,
        deadlineUnit: n?.deadline_unit ?? null,
      }]
    }),
  ))

  const values = accountMergeValues({
    account: {
      caseNumber: account.case_number ?? null,
      handoverDate: account.handover_date ?? account.opening_as_at ?? null,
      /* WHAT THE CLIENT HANDED US, which is neither the capital still outstanding nor the balance
         owed today. Left off, {{balance_handover}} stood unresolved on every notice the runner
         sent -- and on the summary-of-account email it is the first of the three figures. */
      capitalHandedOver: Number(account.capital_handed_over ?? 0),
      paymentsToDate: balance.payments,
      listingDate: account.listing_date ?? null,
      listingReference: account.listing_reference ?? null,
      bureausListed: account.bureaus_listed ?? null,
      debtorKind: account.debtor_kind === 'company' ? 'company' : 'individual',
      debtorTitle: account.debtor_title ?? null,
      debtorFirstName: account.debtor_first_name ?? null,
      debtorSurname: account.debtor_surname ?? null,
      accountNumber: account.account_number ?? null,
      clientReference: account.client_reference ?? null,
      capitalOutstanding: Number(account.capital_outstanding ?? 0),
      preferredLanguage: account.preferred_language ?? null,
    },
    balance: balance.balance,
    clientName: account.companies?.name ?? null,
    /* No one is at a keyboard, so the agent IS the collector -- see accountMergeValues. */
    agent: collector,
    collector,
    liaison: liaisonRes.data,
    debtorIdNumber: account.debtor_id_number ?? null,
    contacts: (contactsRes.data ?? []).map((c: ContactRow) => ({
      kind: c.kind, value: c.value, isPrimary: c.is_primary, retiredAt: c.retired_at,
    })),
    /*
     * MAPPED, NEVER CAST. The row is snake_case and FirmSettings is camelCase, so passing the
     * raw row through `as never` made `firmName` and `officeHours` undefined -- and every notice
     * held on "{{firm_name}} and {{firm_hours}}" while the firm's own details sat correctly in
     * the table. The cast silenced the compiler on the one thing it could have caught.
     */
    firm: toFirmSettings(firm as never),
    today,
    money: moneyZa,
    /* THE EARLIEST INSTALMENT NOT YET PAID, decided by ptpSchedule and nowhere else -- which on a
       default letter is the one that was MISSED, and is what makes "has not reached our trust
       account" a true sentence rather than a demand for money not yet owed. */
    nextInstalment: nextUnpaidFromRow(promiseRes.data),
    /*
     * AND HOW OFTEN IT FALLS -- "every week", "every month" -- which is what turns an amount and a
     * date into an arrangement. The firm's confirmation read "Amount: R 500,00 / Due: 4 October"
     * over a balance of R13 347,31, which describes a single payment.
     *
     * GATED ON THE INSTALMENT, exactly as the browser's copy is: the two answers come off the one
     * promise row, so a notice cannot quote a weekly instalment under a monthly frequency, and an
     * account with no arrangement answers null to both and holds the step.
     */
    settlement: (() => {
      const row = (settlementRes.data as Record<string, unknown>[] | null)?.[0]
      return row ? toSettlement(row) : null
    })(),
    arrangement: nextUnpaidFromRow(promiseRes.data)
      ? ((promiseRes.data?.arrangement as Arrangement | null) ?? null) : null,
    /*
     * WHAT A RECEIPT CONFIRMS: the newest unreversed payment, off the ledger the balance above it
     * already came from -- so the figure the debtor is thanked for and the balance under it cannot
     * disagree. balanceInputFor has already dropped the reversed and the rejected ones; the reader
     * orders by id, so they are put in date order here and the last is the newest.
     */
    paymentReceived: [...position.ledgers.payments].sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.amount ?? null,
    /*
     * THE DISPUTE, AND THE DATE ITS MESSAGES QUOTE.
     *
     * `daysLeft` ARRIVES AS A PHRASE, not a number: disputeDaysPhrase decides how a period reads,
     * singular included, and a second place deciding that is a template that says "6 business days
     * days".
     *
     * AND THE WINDOW IS COMPUTED ONCE FOR BOTH. `respondByOverride` and `daysLeft` come out of the
     * same disputeWindow call, so the count and the date cannot disagree -- which is the whole
     * point of the override: while a demand is running the debtor has what is LEFT of ITS period
     * and must be given ITS date, and two dates days apart under one heading is an ambiguity a
     * debtor is entitled to resolve in their own favour.
     *
     * NULL WHERE THERE IS NO DISPUTE, which leaves the placeholders standing and holds the step --
     * correct, because a dispute message merged against an account with no dispute on it would tell
     * a debtor they have until nothing to send their documents.
     */
    dispute: disputeRes.data
      ? {
        daysLeft: disputeDaysPhrase(window.days),
        allegedOn: disputeRes.data.alleged_on ?? null,
        receivedOn: disputeRes.data.received_on ?? null,
        summary: disputeRes.data.description ?? null,
      }
      : null,
    respondByOverride: disputeRes.data ? window.respondBy : null,
  })

  const contacts = (contactsRes.data ?? []) as ContactRow[]
  /* Every address this run's emails go to: the ones chosen at the start that are still live, else the primary. */
  const emailTo = emailRecipients(
    contacts.map((c) => ({ kind: c.kind, value: c.value, isPrimary: c.is_primary, retiredAt: c.retired_at })),
    (runToRes.data as { email_to?: string[] | null } | null)?.email_to,
  )
  const plan = planSend({
    node,
    individual: asStepTemplate(node.templateId),
    company: asStepTemplate(node.templateCompanyId),
    debtor: {
      kind: account.debtor_kind === 'company' ? 'company' : 'individual',
      email: pickContact(contacts, 'email'),
      mobile: pickContact(contacts, 'mobile') ?? pickContact(contacts, 'phone'),
    },
    values,
    dueOn: step.due_on,
    /* NO FEE ON A PAID ACCOUNT (S15) -- see planSend.paidUp. */
    paidUp: account.ended_as === 'paid_up' || account.ended_as === 'settled'
      /* NOR ON THE CLIENT'S ANSWER TO A SETTLEMENT (S22 · Raptor H20; Stephan chose free): a fee raised on the letter
         that quotes a fixed settlement figure would put a second number on the account the letter does not show. */
      || FREE_TRIGGERS.has(String((versionRes.data as { trigger_kind?: string } | null)?.trigger_kind ?? '')),
    /* Lifts the wait-for-a-person refusal and nothing else. Every other guard still applies to
       whoever pressed the button -- a release cannot supply a missing listing reference. */
    released: Boolean(releasedBy),
    afterStepSent: node.afterMinutes === null
      ? undefined
      /* A step skipped by a staging clock jump stands in for one sent: its pair was skipped with it,
         and holding the SMS on an email that was never going to go would be a hold nobody can clear. */
      : priorRes.data?.state === 'sent' || priorRes.data?.state === 'skipped',
  })

  if (!plan.can) return hold(plan.note ?? 'This step cannot go out yet.', about(account, node.label, collector?.id ?? null))

  /* ---------- it goes ---------- */

  /* A STAGING CLOCK JUMP: it would have gone today, and it does not. Recorded, not sent. */
  if (options.skipSends) {
    const note = 'Skipped (staging clock jump): it fell due on a day the clock jumped over, so it was not sent.'
    await admin.from('workflow_run_steps').update({ state: 'skipped', note }).eq('id', step.id)
    return { result: 'skipped', note }
  }

  /*
   * SENDING PAUSED (sendingPaused.ts; Stephan, 4 Dec, while the book is brought over). Recorded exactly as a
   * clock jump records one -- 'skipped', no message, no fee -- and NOT left pending: a step left waiting would
   * go the morning sending resumes, weeks late, quoting dates and notice periods that ran while nothing was
   * sent. That is the reason the firm restarts a sequence rather than resuming one (CLAUDE.md, tracing).
   * Asked here and not left to sendAsUser/sendSms, whose refusal would hold the step and notify the
   * collector every morning about a pause the firm chose.
   */
  if (await sendingPaused(admin)) {
    const note = 'Skipped (sending paused): it fell due while sending to clients and debtors was paused, so it was not sent.'
    await admin.from('workflow_run_steps').update({ state: 'skipped', note }).eq('id', step.id)
    return { result: 'skipped', note }
  }

  /*
   * ONE PASS SENDS A STEP, AND IT SAYS SO BEFORE IT SENDS (Raptor H22, code review).
   *
   * A step was read as pending, sent, and only THEN marked sent -- and building a PDF and handing it to a mail
   * server takes seconds. The morning timer, the nudge a hand-out fires from the browser, a release and a
   * second press of the same button all read the same row, so two of them overlapping each sent the notice:
   * two section 129s in the debtor's inbox, two item 1(a) fees on the account. Nothing stopped it but timing.
   *
   * THE CLAIM IS ONE UPDATE, so the database decides who has it: the row is stamped only where it is still
   * waiting AND nobody stamped it in the last quarter hour, and whoever gets no row back stands down. A function
   * lives five minutes at most (vercel.json), so a stamp older than fifteen is a pass that died, and the step
   * may be tried again -- a statutory notice stuck for ever behind a dead claim is the worse fault.
   *
   * THE REAL CLOCK, NOT THE FIRM'S: this is bookkeeping between two processes, and a staging clock standing in
   * July must not make every claim look three months stale.
   */
  const claimedAt = new Date()
  const stale = new Date(claimedAt.getTime() - CLAIM_MINUTES * 60_000).toISOString()
  const { data: mine, error: claimError } = await admin.from('workflow_run_steps')
    .update({ claimed_at: claimedAt.toISOString() })
    .eq('id', step.id).in('state', ['pending', 'held'])
    .or(`claimed_at.is.null,claimed_at.lt.${stale}`)
    .select('id')
  if (claimError) {
    /* Not sent, and not marked: a step nobody could claim is tried again by the next pass. */
    console.error(`[workflow] ${step.id}: could not be claimed: ${claimError.message}`)
    return { result: 'stillHeld', note: 'This step could not be claimed for sending, so nothing went out.' }
  }
  if ((mine ?? []).length === 0) {
    return { result: 'stillHeld', note: 'This step is already being sent.' }
  }

  const sentAt = (options.now ?? new Date()).toISOString()
  /* The account_emails row this send files, so the fee raised further down can correct the price
     written on it. Null on an SMS, and on an email whose filing failed. */
  let filedEmailId: string | null = null
  /*
   * CONFIRM AND ACCEPT, ON THE ARRANGEMENT CONFIRMATION (S9, 19 Oct). The firm: "once a promise
   * has been made and it's been captured ... they should just click here to confirm and accept."
   * A signing request in mode 'accept' holding the arrangement as a one-page document
   * (arrangementDocument). Accepting it is a signed document under item 4(b), charged once by the
   * signed-copy route when the debtor accepts -- never here, where nothing has been signed.
   *
   * BY EMAIL, OR BY SMS WHERE THERE IS NO EMAIL (the firm, 19 Oct: "If the debtor has no email
   * address, put it in the SMS"). Never both: the email's confirmation carries it where the debtor
   * has an address, and the SMS stays as short as it was -- a link is sixty-odd characters, which
   * is a second segment the debtor pays for under item 1(c).
   *
   * `sent_to` IS THE ADDRESS OR NUMBER THE LINK WENT TO, because that is now the acceptance's
   * identification: the debtor ticks and types nothing ("They don't even have to type the name.
   * They just tick the box and it's to the email address that was sent"), so what says who accepted
   * is that the one link sent to that address was used. signing_accept writes it into the document.
   *
   * NEVER STOPS THE CONFIRMATION. A request that will not save, or an arrangement that cannot be
   * stated, sends the message as it always went: the confirmation is the notice, the link is extra.
   */
  const chosen = rows.find((t) => t.id === plan.template?.id)
  const promiseRow = promiseRes.data as { id?: string } | null
  const debtorEmail = pickContact(contacts, 'email')
  const acceptLink = async (channel: 'email' | 'sms', sentTo: string): Promise<string | null> => {
    const origin = siteOrigin()
    if (!chosen?.seed_key?.startsWith(`${channel}-ptp-confirmed`) || !promiseRow?.id || !origin) return null
    if (channel === 'sms' && debtorEmail) return null
    const blocks = arrangementDocument(values)
    if (!blocks) return null
    const token = newToken()
    const paper = await letterheadFor(admin)
    const { error: reqError } = await admin.from('signing_requests').insert({
      token, account_id: account.id, title: ARRANGEMENT_TITLE, body: blocks, page_setup: paper.page,
      mode: 'accept', promise_id: promiseRow.id, signer_name: values.debtor_name ?? null,
      signer_email: debtorEmail, sent_to: sentTo,
    })
    return reqError ? null : signingLink(token, origin)
  }
  /* WHAT THE SMS SAYS AND WHAT IT COSTS, recounted where the link went into it: segments are counted
     on the text that leaves, or the quote is for words the debtor never paid for -- or the reverse. */
  let smsBody = plan.body ?? ''
  /* The summary-of-account fields this account could not fill, where one was asked for and left off (Raptor H22). */
  let summaryLeftOff: string[] | null = null
  let stepCharge = plan.charge
  if (node.channel === 'sms') {
    /* Not null: planSend already refused with `no_address` if there were no number, and this is
       past that. Named here rather than resolved twice, so the number that was sent to and the
       number that is recorded cannot be different ones. */
    const number = pickContact(contacts, 'mobile') ?? pickContact(contacts, 'phone') ?? ''
    const smsUrl = await acceptLink('sms', number)
    if (smsUrl) {
      smsBody = `${smsBody.replace(/\s+$/, '')} Confirm and accept: ${smsUrl}`
      if (stepCharge) {
        const { segments } = smsCost(smsBody)
        stepCharge = { ...stepCharge, segments, rand: itemAmountFor(stepCharge.item, segments, 0, scheduleFor(step.due_on)) }
      }
    }
    try {
      /* It THROWS on a refusal -- SmsError -- rather than returning a flag, so the catch below is
         the whole error path. `reference` is what the provider quotes back on the delivery
         report, so a DLR can be matched to the step that sent it, not only to the account. */
      await sendSms({ to: toMsisdn(number) ?? number, text: smsBody, reference: step.id })
    } catch (e) {
      /* THE PROVIDER REFUSED, which is not something a collector fixes by filling in a field.
         `failed` rather than `held`, so it reads as a fault rather than as waiting on somebody. */
      const why = e instanceof Error ? e.message : String(e)
      await admin.from('workflow_run_steps').update({ state: 'failed', note: why }).eq('id', step.id)
      return { result: 'failed', note: why }
    }
    await admin.from('sms_messages').insert({
      account_id: account.id, direction: 'outbound', msisdn: number,
      body: smsBody, segments: stepCharge?.segments ?? 1,
      /* The same reference the provider was given, so its delivery report finds this row. */
      reference: step.id, sent_at: sentAt,
      /* AND AS A REAL KEY BESIDE IT. `reference` is text the provider echoes back and could be
         anything; this is the foreign key, which is what a query joins on and what survives the
         day the provider changes what it echoes. */
      workflow_step_id: step.id,
    })
  } else {
    /*
     * THE NOTICE IS DRAWN HERE, not fetched: a PDF built at the moment of sending quotes the
     * balance and the dates as they are TODAY, which is what the covering email says it does.
     * Charter's four faces are fetched from the deployment's own origin -- see fonts.ts -- and a
     * failure falls back to Times rather than refusing, because a notice in the wrong serif went
     * out and a notice that would not attach did not.
     *
     * ON THE FIRM'S OWN PAPER, WHICH IT WAS NOT. This drew on A4_LETTERHEAD -- the page setup that
     * RESERVES forty-three millimetres at the top FOR a letterhead -- and passed no letterhead to
     * fill it. Every notice the morning run has sent went out with the firm's logo missing and a
     * hole where it should have been, which is what the firm sent back: "fix it with the
     * letterhead". The page now comes WITH the picture, because letterheads.ts's margins are the
     * only thing keeping body text off the footer block drawn into the image.
     */
    const files = []
    if (plan.template?.attachment) {
      const paper = await letterheadFor(admin)
      const bytes = await letterToPdf({
        doc: plan.template.attachment.doc,
        page: paper.page,
        filled: true,
        values,
        letterhead: paper.image,
        charter: await charterFor(),
        /* The statement on the arrangement reminder is set in the brand faces (brandFonts.ts). */
        brand: isBrand(plan.template.attachment.doc.defaults.font) ? await brandFor() : null,
      })
      files.push({
        filename: letterFilename(plan.template.attachment.key, values.case_number ?? null),
        content: Buffer.from(bytes),
        contentType: 'application/pdf',
      })
    }
    /*
     * THE SUMMARY OF ACCOUNT, BESIDE THE NOTICE (Raptor H22). Stephan: "when you send out a section 129, that the
     * statement should be accompanying that. Not necessarily a statement, but maybe the summary of account." Built for
     * this account TODAY from the same position the notice quotes (balanceInput), so the balance on the notice and the
     * balance on the summary are one figure. ADDED, never instead: the notice is the statutory document and goes
     * whatever happens here -- a summary the account cannot fill (braces on a page about money) is left off, and the
     * note on the account says so, rather than holding a section 129 for an enclosure.
     */
    if (chosen?.attaches_summary) {
      const summary = summaryOfAccount({
        breakdown: buildStatement(balanceInput).breakdown,
        handedOver: Number(account.capital_handed_over ?? 0), asAt: today, money: moneyZa,
      })
      const gaps = unfilledFields(summary, values as Record<string, string>)
      if (gaps.length === 0) {
        const paper = await letterheadFor(admin)
        const bytes = await letterToPdf({
          doc: summary, page: paper.page, filled: true, values, letterhead: paper.image,
          charter: await charterFor(), brand: isBrand(summary.defaults.font) ? await brandFor() : null,
        })
        files.push({
          filename: letterFilename('Summary of account', values.case_number ?? null),
          content: Buffer.from(bytes),
          contentType: 'application/pdf',
        })
      } else {
        summaryLeftOff = gaps
      }
    }
    /* The link, under the firm's wording and in the text too so the filed email keeps it. */
    let bodyText = plan.body ?? ''
    let acceptHtml = ''
    const emailUrl = debtorEmail ? await acceptLink('email', debtorEmail) : null
    if (emailUrl) {
      bodyText = `${bodyText.replace(/\s+$/, '')}\n\nPlease confirm and accept this arrangement here:\n${emailUrl}`
      acceptHtml = signingButtonHtml(emailUrl, 'Confirm and accept')
    }
    const sent = await sendAsUser(admin, senderId!, {
      /* ONE email to everybody chosen, so one item 1(a) fee, not one per address (Raptor H22). */
      to: toLine(emailTo),
      subject: plan.subject ?? '',
      /* THE FIRM'S PARAGRAPHING. A blank line is a paragraph and a single newline is a line --
         emailBodyHtml is the one place that is decided, and it escapes, which matters on a
         debtor called "Smit & Seun". The button is the one piece of markup added after it. */
      bodyHtml: emailBodyHtml(bodyText) + acceptHtml,
      attachments: files,
    })
    if (!sent.ok) {
      await admin.from('workflow_run_steps').update({ state: 'failed', note: sent.error }).eq('id', step.id)
      return { result: 'failed', note: sent.error }
    }

    /*
     * FILED AS THE ACCOUNT'S OWN CORRESPONDENCE.
     *
     * The firm, on an account whose handover had gone out: the Emails tab read "No email with
     * this debtor yet" while the same account carried an R25 charge under item 1(a) for sending
     * one. Every by-hand send writes this row; the workflow did not, so a notice the firm has
     * billed for was nowhere in the account's correspondence.
     *
     * ON THE ACCOUNT, NOT ON A MAILBOX. account_emails is keyed by account and readable by anyone
     * signed in -- which is what makes it survive a reallocation, where a copy sitting only in
     * the sender's own mailbox does not. That is the whole difference between the two, and this
     * is the side that outlives whoever happened to be holding the file.
     *
     * THE MESSAGE ID IS RECORDED so the debtor's reply threads onto this message rather than
     * arriving as an unrelated one; the mailbox the message LEFT BY is recorded for the reason
     * sendAsUser gives about somebody leaving the firm.
     *
     * NEVER FAILS THE SEND. The message has gone and the fee is about to be raised; a red error
     * after a debtor has in fact been written to would be false.
     */
    const { data: filed, error: fileError } = await admin.from('account_emails').insert({
      account_id: account.id,
      direction: 'out',
      debtor_address: pickContact(contacts, 'email'),
      our_address: sent.from,
      subject: plan.subject ?? '',
      body: bodyText,
      message_id: sent.messageId,
      /*
       * WHICH NOTICE THIS WAS, so a bounce can find its way back to it.
       *
       * THE FIRM: "if someone had the wrong email address and a workflow already started, then we
       * need to get the right email address and send the workflow again." emailSync already
       * recognises a bounce and refuses to charge the debtor for it -- what it could not do was
       * tell the WORKFLOW, because the send recorded no step. The bounce quotes the Message-ID,
       * the Message-ID finds this row, and this column names the notice that never arrived.
       */
      workflow_step_id: step.id,
      sent_by: senderId ?? collector?.id ?? null,
      /* The workflow did this, not a person -- and it says so, because "sent by Itumeleng" on a
         notice nobody typed would be wrong about who to ask. */
      sent_by_name: 'Workflow',
      /*
       * THE TARIFF PRICE FOR NOW, CORRECTED BELOW ONCE THE FEE IS ACTUALLY RAISED.
       *
       * The row is filed here because the message has just gone and losing the record of it is
       * worse than any figure on it; the charge cannot happen yet, because it needs the send to
       * have succeeded. So this is the best number available at this line -- and it is not always
       * the true one, which is what `filedEmailId` is for.
       */
      charged_excl_vat: stepCharge?.rand ?? 0,
    }).select('id').maybeSingle()
    if (fileError) {
      console.error(`[workflow] ${step.id}: the notice went but was not filed: ${fileError.message}`)
    }
    filedEmailId = (filed?.id as string) ?? null
  }

  /*
   * THE FEE IS RAISED AFTER THE PROVIDER ACCEPTED, and in that order for the reason
   * api/_lib/sms/send.ts gives: a fee for a message that never left is worse than a message with
   * no fee. The first is a charge the firm cannot justify; the second is a bookkeeping gap.
   *
   * ON THE ACCOUNT, WHICH IS THE ONLY PLACE FEES ARE RAISED. A workflow runs on an account and on
   * nothing else, so there is no lead or deal this could reach -- said out loud because the next
   * person here will be looking at a campaign over a list.
   */
  /*
   * THROUGH THE CHARGE ENGINE, WHICH IS WHAT EVERY OTHER FEE IN RAPTOR GOES THROUGH.
   *
   * THE FIRM: "I also sent the section 129 number. It doesn't record the fees associated." The fee
   * WAS recorded -- and it was recorded wrong, in four ways at once, because this wrote the row by
   * hand instead of asking chargeItemWith:
   *
   *   NO VAT. `vat_amount` was never set, so it took the column default of nought while
   *     `vat_rate` said 15. Every notice the workflow sent charged R25.00 where the same email sent
   *     by hand charges R28.75. The firm's own money, on every message, since the runner was built.
   *   NO IN DUPLUM CEILING. recoverableFee trims the fee that crosses the line and writes
   *     everything after it at nought, not billed -- s103(5), and this ignored it.
   *   NO MONTHLY CAP. Item 1(c) is ten SMSs a month; this would have raised an eleventh.
   *   NO TARIFF DATE. `tariff_effective_from` was null, so a fee could not be read back against the
   *     schedule it was priced on.
   *
   * THE ENGINE PRICES IT TOO, so plan.charge.rand is now only the QUOTE the step drawer shows. The
   * two agree -- both call itemAmountFor on scheduleFor(the action's date) -- and where they differ
   * it is because a cap bit, which is the engine being right.
   *
   * THE FEE IS STILL RAISED AFTER THE PROVIDER ACCEPTED, and in that order for the reason
   * api/_lib/sms/send.ts gives: a fee for a message that never left is worse than a message with
   * no fee. The first is a charge the firm cannot justify; the second is a bookkeeping gap.
   *
   * ON THE ACCOUNT, WHICH IS THE ONLY PLACE FEES ARE RAISED. A workflow runs on an account and on
   * nothing else, so there is no lead or deal this could reach -- said out loud because the next
   * person here will be looking at a campaign over a list.
   */
  let fee: ChargeResult | null = null
  if (stepCharge) {
    fee = await chargeItemWith(admin as unknown as ChargeDb, {
      accountId: account.id as string,
      itemId: stepCharge.item,
      /* The catalogue code the timeline draws an icon from, and what reconciliation groups on. It
         was null on every workflow fee, which is why they had no icon. */
      actionCode: node.channel === 'sms' ? 'sms' : 'email_out',
      description: node.label,
      /* SEGMENTS ARE THE QUANTITY. One row at the segment rate, not one row per segment -- a
         statement is read by a debtor. Null on an email, which is priced per message, so one. */
      quantity: stepCharge.segments ?? 1,
      /* THE ACTION'S OWN MOMENT, not when the sweep happened to run: the engine prices on
         scheduleFor(at), so a fee stamped with the cron's clock would eventually be priced on one
         schedule and dated into another. */
      at: new Date(sentAt),
      createdBy: releasedBy ?? null,
      /* WHICH FEES THE RUNNER RAISED stays answerable. The engine stamps 'raptor' by default,
         which is right for a person doing something; these are the sweep, and losing that would
         make "what did the workflow charge this month" a question nothing can answer. */
      source: 'workflow',
    })
  }

  /*
   * AND THE FILED EMAIL IS TOLD WHAT IT ACTUALLY COST.
   *
   * IT WAS WRITTEN WITH THE TARIFF PRICE, which is what the schedule says an email is worth and
   * not always what the account was charged. The engine can lawfully return less or nothing at
   * all: in duplum caps the non-capital at the capital outstanding, and item 1(c) caps SMSs at
   * ten a month. On an account already at its ceiling every workflow email read R25.00 in the
   * account's own email list while the ledger beside it recorded R0.00 -- two figures about one
   * message, and the one on the screen was the wrong one.
   *
   * THE LEDGER IS THE TRUTH and this makes the list agree with it. Only where they differ, so the
   * ordinary send is one write as before.
   */
  if (filedEmailId && fee && fee.exclVat !== (stepCharge?.rand ?? 0)) {
    await admin.from('account_emails')
      .update({ charged_excl_vat: fee.exclVat })
      .eq('id', filedEmailId)
  }

  await admin.from('workflow_run_steps')
    .update({ state: 'sent', sent_at: sentAt, sent_by: releasedBy ?? null, note: null })
    .eq('id', step.id)

  /*
   * AND IT GOES ON THE ACCOUNT'S OWN TIMELINE.
   *
   * The firm, looking at an account whose handover had gone out: "I don't see that there's any
   * charges for any SMS nor any notes for the workflow that has gone out."
   *
   * The charges WERE raised -- items 1(a) and 1(c), correctly -- but the only trace of any of it
   * was a fee row and a tick inside the workflow panel. The collector's timeline, which is the
   * thing somebody actually reads before picking up the telephone, said nothing had happened.
   *
   * SAME TABLE AND SAME SOURCE AS EVERYTHING ELSE, so the collector reads one timeline rather
   * than two -- the reason the by-hand debtor note was put there too.
   *
   * AND IT SAYS NOTHING ABOUT MONEY, which is the firm's standing rule for a note and was already
   * law for a call: "don't have to say about the charges in the notes, it's on the transaction
   * list." See check-calls.mjs, where the same instruction is recorded and asserted.
   *
   * THE FIRM SAID IT AGAIN, LOOKING AT A WORKFLOW'S OWN NOTES: "here in the notes you don't have
   * to mention all the charges that were made." Every line on the timeline read "Confirmation of
   * arrangement SMS sent to 0832573344. R4.03 raised under item 1c." -- which is one event
   * written twice, because the fee is already its own line on the same timeline and its own row
   * on Transactions.
   *
   * THE FEE IS NOT LOST AND WAS NEVER ONLY HERE. chargeItemWith wrote it to account_fees before
   * this line runs; the statement draws it as a `fee` line and a refused one as `fee-no-charge`,
   * so "nothing was charged, the ceiling is reached" is still answerable -- on the page that
   * exists to answer it.
   */
  /* The same fallback the SMS send itself uses, or the note names a number the message did not
     go to on an account whose only number is filed as a landline. */
  const toWhom = node.channel === 'sms'
    ? (pickContact(contacts, 'mobile') ?? pickContact(contacts, 'phone'))
    : (emailTo.length ? toLine(emailTo) : null)
  await admin.from('account_notes').insert({
    account_id: account.id,
    body: `${node.label} sent${toWhom ? ` to ${toWhom}` : ''}.`
      + (summaryLeftOff ? ` The summary of account was left off: this account has no ${summaryLeftOff.join(', ')}.` : ''),
    author_name: 'Workflow',
    created_by: releasedBy ?? null,
    source: 'workflow',
  })

  /*
   * AND THE ACCOUNT COUNTS AS WORKED.
   *
   * `last_action_at` is what the client-facing narrative reads to decide whether anybody has been
   * in touch, and what "Gone quiet" and "never worked" are filtered on. The firm: "the status is
   * not correct -- it says no contact attempt has been made yet, however the handover messages
   * already went out."
   *
   * Two notices to a debtor is a contact attempt by any reading, so the account is stamped. Dated
   * with the ACTION rather than with now, for the same reason the fee is.
   */
  await admin.from('debtor_accounts')
    /*
     * THE FIRM'S DATE, NOT THE SERVER'S. last_action_at is a DATE, and sentAt is a UTC timestamp:
     * an action at one in the morning in Johannesburg is eleven the previous night in UTC, so
     * casting it would file the work under yesterday. `today` is already the firm's own day --
     * the runner computes it once for exactly this reason.
     */
    .update({ last_action_at: today })
    .eq('id', account.id)

  /* The run is over when nothing is waiting. Checked here rather than on a timer, because the
     step that just went is the only thing that can have changed the answer. */
  const { data: left } = await admin.from('workflow_run_steps')
    .select('id').eq('run_id', step.run_id).in('state', ['pending', 'held', 'failed']).limit(1)
  if ((left ?? []).length === 0) {
    await admin.from('workflow_runs').update({ state: 'finished' }).eq('id', step.run_id)
  }

  return { result: 'sent', note: null }
}

/** What a notification needs to name the account, gathered once rather than at each hold. */
function about(account: Record<string, unknown>, stepLabel: string, collectorId: string | null) {
  return {
    accountId: account.id as string,
    collectorId: collectorId ?? ((account.assigned_to as string) ?? null),
    debtorName: debtorNameOf(account),
    caseNumber: (account.case_number as string) ?? null,
    stepLabel,
  }
}

/**
 * What the debtor is called, in a sentence somebody reads off a bell without opening anything.
 *
 * A COMPANY IS NOT A "FIRST NAME". The book holds a company's registered name in the surname
 * field -- there is nowhere else for it to go -- so joining the two parts is right either way,
 * and for a company the first part is simply empty.
 */
function debtorNameOf(account: Record<string, unknown>): string | null {
  const name = [account.debtor_first_name, account.debtor_surname]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean).join(' ')
  return name || null
}

/* ---------------------------------------------------------------- the gathering */

interface ContactRow {
  kind: string; value: string | null; is_primary: boolean | null; retired_at: string | null
}
/**
 * A SENT STATUTORY STEP AND THE PERIOD ITS NODE DECLARED, which is what the dispute window is
 * measured against. The embedded node comes back as an object on a !inner join, and PostgREST types
 * it as unknown, so it is named here rather than cast at the call site.
 */
interface NoticeStepRow {
  sent_at: string | null
  /*
   * ONE OR MANY, AND THE CODE MUST NOT CARE WHICH. PostgREST returns a single OBJECT for a
   * many-to-one embed like a step's node, while the untyped client infers an array -- so a type that
   * commits to either is wrong somewhere, and a cast would be a guess about the shape rather than a
   * statement about it. `oneOf` below reads both, which also survives the day this becomes a
   * to-many join.
   */
  workflow_nodes: NoticeNode | NoticeNode[] | null
}
interface NoticeNode {
  deadline_days: number | null
  deadline_unit: 'calendar' | 'business' | null
}
const oneOf = (v: NoticeNode | NoticeNode[] | null): NoticeNode | null =>
  (Array.isArray(v) ? (v[0] ?? null) : v)
interface TemplateRow {
  id: string; kind: 'sms' | 'email' | 'call_script' | 'letter'
  subject: string | null; body: string
  audience: 'individual' | 'company' | null
  name: string; attachment_id: string | null
  /** The library's own key, where the row was seeded: how the arrangement confirmation is known. */
  seed_key?: string | null
  /** True where this wording carries the account's own repayment schedule. See the column's own
      comment: it is built per account, so there is no template to point `attachment_id` at. */
  attaches_schedule: boolean | null
  attaches_statement: boolean | null
  /** A one-page summary of account BESIDE the template's own letter (Raptor H22, the section 129 covering emails). */
  attaches_summary?: boolean | null
}

/** The primary live contact of a kind, never a retired one -- the same rule as the address. */
function pickContact(contacts: ContactRow[], kind: string): string | null {
  const live = contacts.filter((c) => c.kind === kind && !c.retired_at)
  const pick = live.find((c) => c.is_primary) ?? live[0]
  return (pick?.value ?? '').trim() || null
}

/** The notices these templates post, read once and parsed once. */
async function lettersFor(admin: SupabaseClient, rows: TemplateRow[]) {
  const ids = [...new Set(rows.map((r) => r.attachment_id).filter(Boolean))] as string[]
  const out = new Map<string, { key: string; doc: LetterDocument }>()
  if (ids.length === 0) return out
  const { data } = await admin.from('message_templates').select('id, name, body, seed_key').in('id', ids)
  for (const row of data ?? []) {
    try {
      out.set(row.id, { key: (row.seed_key as string) ?? (row.name as string), doc: JSON.parse(row.body as string) })
    } catch {
      /* A notice whose JSON will not parse is one planSend must refuse rather than one this
         should throw over -- left out of the map, the step holds with "cannot be sent". */
    }
  }
  return out
}

/** The row PostgREST hands back, in the shape workflowBuilder describes. */
function toNode(r: Record<string, unknown>) {
  return {
    id: r.id as string,
    phaseId: (r.phase_id as string) ?? null,
    key: r.key as string,
    kind: r.kind as never,
    label: r.label as string,
    description: (r.description as string) ?? null,
    day: r.day as number,
    deadlineDays: (r.deadline_days as number) ?? null,
    deadlineUnit: (r.deadline_unit as never) ?? null,
    channel: (r.channel as never) ?? null,
    templateId: (r.template_id as string) ?? null,
    templateCompanyId: (r.template_company_id as string) ?? null,
    afterMinutes: (r.after_minutes as number) ?? null,
    needsRelease: Boolean(r.needs_release),
    statutory: Boolean(r.statutory),
    assignTo: (r.assign_to as string) ?? null,
    x: (r.x as number) ?? null,
    y: (r.y as number) ?? null,
    ordinal: (r.ordinal as number) ?? 0,
    /* Which clock dated the step. Nothing here READS it -- what a notice quotes is the earliest
       unpaid instalment, decided by nextUnpaid on the morning it goes -- but the mapper lists
       every column by hand, and CLAUDE.md's standing hazard is the one it leaves out. */
    anchor: (r.anchor as never) ?? 'run',
    anchorOffset: (r.anchor_offset as number) ?? null,
    anchorUnit: (r.anchor_unit as never) ?? null,
  }
}
