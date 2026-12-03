/**
 * EVERY OTHER NOTICE, IN THE ONE FORMAT (Raptor · Handover 22, Stephan, 3 Dec).
 *
 * The letter of demand was simplified first, then the section 129, and of the rest: "let's go through all of the
 * letters and then we try to simplify and unify all of them." So each notice here is drawn from the same pieces as
 * those two (src/lib/letterFormat.ts): one line of date and references, who it is to, a short title with one line
 * under it, numbered sections, the two things the reader must not miss in two shaded tiles, facts as ruled rows,
 * what follows as the column table, a choice as a paragraph that opens with its name in bold, where to pay as one
 * shaded block, and the plain sign-off.
 *
 * WHAT WAS SIMPLIFIED, AND WHAT WAS NOT. The boxed grids, the capital-letter banners, the four-row header strip,
 * the signature rule and the "Note on delivery" line are gone; a bulleted "what this means" that repeated the table
 * above it is one paragraph. What a notice ASSERTS is the old notice's, in its own words: the periods (20 business
 * days, 48 hours), the steps that follow, the listing record, the sections of the Companies Acts, what paying does
 * and does not do to a listing. The figures each notice quotes are the same merge fields as before.
 *
 * The identity / registration number stays a paragraph of its own under the name, because that is the block
 * documentWithoutOptional removes where the book has no number (97% of it).
 */
import * as F from '../../src/lib/letterFormat.ts'

const small = (text) => F.para([{ text, size: 9 }])
const bold = (text, rest) => F.para([{ text, bold: true }, { text: rest }])

/** The top of every notice: the reference line, who it is to and how it went, and the number that identifies them. */
const head = (who, delivery = 'By email, with notification by SMS') => [
  F.referenceLine(['{{today}}', 'Our reference: {{case_number}}', 'Account: {{account_number}}']),
  F.addressee([who === 'company' ? 'The Directors / {{debtor_name}}' : '{{debtor_name}}', delivery]),
  F.para(who === 'company' ? 'Registration number: {{debtor_reg_no}}' : 'Identity number: {{debtor_id_masked}}',
    { spacing: { after: 4 } }),
]
const dear = (who) => F.para(who === 'company' ? 'Dear Sirs / Madams' : 'Dear {{debtor_name}}')
const sign = () => F.signOff({ name: '{{signatory_name}}', role: '{{signatory_title}} | {{firm_name}}', agentOf: '{{client_name}}' })
const pay = () => [F.section('How to pay'), ...F.payBlock()]
const notice = (blocks) => F.formatted(blocks, '{{case_number}} | Page {{page}}')
/** Who to speak to, said once at the foot of a notice that asks for something. */
const CONTACT = 'Contact {{collector_name}} on {{collector_phone}} or {{collector_email}}, quoting reference {{case_number}}.'

const INTEREST_GROWS = 'Interest accrues on the overdue amount at 2% per month until the account '
  + 'is paid in full, so the amount owing grows every month this remains unresolved.'

/* ------------------------------------------------- final notice, day 12 */
export const finalNotice = (who) => {
  const co = who === 'company'
  return notice([
    ...head(who),
    ...F.title('FINAL NOTICE', 'Before credit bureau listing and legal action'),
    dear(who),
    F.para(co
      ? 'We act on behalf of {{client_name}}, the creditor. We sent the company a letter of demand, and a reminder. '
        + 'The date for payment has passed, and we have received no payment, no written proposal and no dispute '
        + 'from the company.'
      : 'We act on behalf of {{client_name}}, the creditor. We sent you a notice in terms of Section 129(1)(a) of '
        + 'the National Credit Act, and a reminder. The period for responding has ended, and we have received no '
        + 'payment, no payment arrangement and no dispute from you.'),
    F.section('Where the account stands'),
    F.tiles({ label: 'Outstanding balance', value: '{{balance}}' }, { label: 'Respond by', value: '{{respond_by}}' }),
    F.facts([
      { label: 'Creditor', value: '{{client_name}}' },
      { label: 'Account handed to us', value: '{{handover_date}}' },
      { label: 'Paid since handover', value: '{{paid_to_date}}' },
      { label: 'Position as at', value: '{{position_as_at}}' },
    ], [42, 58]),
    F.para(INTEREST_GROWS),
    F.section(co ? 'What happens if the company does not respond' : 'What happens if you do not respond'),
    F.para(`If we have not heard ${co ? 'from the company' : 'from you'} by {{respond_by}}, 20 business days from the `
      + 'date of this notice, and the account is not paid and no arrangement is agreed, the following will follow:',
    { keepWithNext: true }),
    F.steps(co ? [
      { step: 'Credit bureau listing', text: 'The company’s default is reported to the registered credit bureaus '
        + 'against its registration number, where suppliers, lenders and landlords who assess it can see it.' },
      { step: 'Statutory demand', text: 'Our attorneys serve a demand in terms of Section 345 of the Companies Act '
        + '61 of 1973. If it is not met within three weeks, the company is deemed unable to pay its debts.' },
      { step: 'Liquidation', text: 'An application is brought in the High Court to wind the company up, and control '
        + 'of its assets passes to a liquidator.' },
      { step: 'Directors held liable', text: 'An order is sought declaring every director who allowed the company to '
        + 'trade recklessly personally liable for its debts.' },
      { step: 'Sureties sued', text: 'Every person who signed as surety is sued in their personal capacity.' },
      { step: 'Legal costs', text: 'Reasonable legal and collection costs are added to what is owed.' },
    ] : [
      { step: 'Credit bureau listing', text: 'Your default is reported to the registered credit bureaus and appears '
        + 'on your credit profile, where every credit provider who assesses you can see it.' },
      { step: 'Legal action', text: 'One of our attorneys proceeds with legal action against you to enforce the agreement.' },
      { step: 'Summons and judgment', text: 'Summons is issued and served on you, and judgment may be granted against '
        + 'you for the full {{balance}}, plus interest.' },
      { step: 'Enforcement', text: 'A warrant of execution allows the sheriff to attach and sell your movable or '
        + 'immovable property, or an attachment order is granted against your salary.' },
      { step: 'Legal costs', text: 'Reasonable legal and collection costs are added to what you already owe.' },
    ]),
    /* ONE PARAGRAPH where there were four bullets under a heading of their own: each said again, at length, a row
       of the table above it. What only the bullets said is kept -- the amount grows, a judgment stays, and paying
       later changes a listing without removing it. */
    F.para(co
      ? 'Once the matter is in court, the legal costs and the interest are added to the {{balance}} owing today. The '
        + 'listing affects the company’s ability to obtain credit terms, finance and leases, and the directors and '
        + 'every surety are exposed personally.'
      : 'Once the matter is in court, the legal costs, the sheriff’s fees and the interest are added to the '
        + '{{balance}} you owe today. A judgment stays on record and can be enforced for many years. Paying later '
        + 'does not erase a listing: the record is updated to show the account was settled, but it remains on your '
        + 'profile for the period the credit bureau rules allow.'),
    F.section('How to stop this'),
    F.option('Pay in full', 'Payment of {{balance}} settles the account and stops every step above.'),
    F.option('Arrange payment', 'Contact {{collector_name}} and agree an amount and date. Once confirmed in writing, '
      + 'the listing and the handover are put on hold for as long as it is kept to.'),
    F.option('Dispute the debt', 'If there is any dispute regarding this matter that has not yet been raised with us, '
      + 'tell us in writing now, with the reasons.'),
    ...pay(),
    F.para(`This is the last step before the file leaves our office. We would still rather agree something workable. ${CONTACT}`),
    ...sign(),
  ])
}

/* ------------------------------------------------- paid-up confirmation (S15) */
/*
 * THE LETTER A DEBTOR KEEPS. Stephan, 28 Oct (Raptor · Handover 14): a letter goes to "a guy who's paid
 * up his account, even though if that is a small balance" -- by email, never an SMS, which is "a waste
 * of money". So it is sent when an account is closed as paid up, AND when Ready to close waives a
 * balance under R50 (closed as settled): to the debtor both are paid. Which is why it quotes NO
 * figure -- the few rand waived are never mentioned, and a "paid since handover" line would read R0 on
 * an account the debtor paid to the client direct. What it must say is the thing it is kept for: the
 * account is closed and nothing further is owing.
 */
export const paidUp = (who) => {
  const co = who === 'company'
  return notice([
    ...head(who, 'By email'),
    ...F.title('ACCOUNT PAID UP AND CLOSED', 'Confirmation that nothing further is owing'),
    dear(who),
    F.para('We act on behalf of {{client_name}}, the creditor. We confirm that the account set out below has been '
      + 'paid up and that our file on it is closed.'),
    F.tiles({ label: 'Amount still owing', value: 'Nothing' }, { label: 'Our file', value: 'Closed' }),
    F.facts([{ label: 'Creditor', value: '{{client_name}}' }], [42, 58]),
    F.section('What this means'),
    F.option('Nothing further is payable', 'No further payment is owed to {{client_name}} or to us on this account, '
      + 'and no further step will be taken on it.'),
    F.option('Keep this letter', co ? 'It is the company’s proof that the account is paid up.'
      : 'It is your proof that the account is paid up, now or in years from now.'),
    F.option('The credit bureaus', 'If a default was reported on this account, the record is corrected to show that '
      + 'it was paid up. Payment does not remove a listing; it changes what it says. Allow 20 business days for the '
      + 'bureaus to reflect it.'),
    F.para('If a credit provider still shows this account as unpaid after that, send them this letter and contact us '
      + 'on {{firm_phone}} or at {{firm_email}}, quoting {{case_number}}, and we will take it up with the bureaus '
      + 'directly.'),
    F.para('Thank you for settling the account.'),
    ...sign(),
  ])
}

/* ------------------------------------------------- settlement confirmation (S15) */
/*
 * THE LETTER FOR A SETTLEMENT THE CLIENT AGREED. Stephan, told the paid-up letter would not go on one
 * (it would say "paid up" of a debt settled for less): "yes make settlement letter". It quotes the
 * amount accepted -- the one figure it exists to record -- and says the debt is extinguished. Its words
 * follow the covering emails the firm already had for it, so the email and the letter say one thing.
 * Email only and never charged, for the paid-up letter's reasons.
 */
export const settled = (who) => {
  const co = who === 'company'
  return notice([
    ...head(who, 'By email'),
    ...F.title('FULL AND FINAL SETTLEMENT', 'Confirmation that the account is settled and closed'),
    dear(who),
    F.para('We act on behalf of {{client_name}}, the creditor. {{client_name}} accepted the amount below in full and '
      + 'final settlement of this account. That amount has been received in our trust account, and our file is closed.'),
    F.tiles({ label: 'Accepted in full and final settlement', value: '{{settlement_amount}}' },
      { label: 'Amount still owing', value: 'Nothing' }),
    F.facts([{ label: 'Creditor', value: '{{client_name}}' }], [42, 58]),
    F.section('What this means'),
    F.option('The debt is extinguished', 'The difference between the balance that was owing and the amount accepted '
      + 'is written off. Neither the creditor nor this firm can revive the '
      + (co ? 'claim arising from this account against the company, or against any surety for it.'
        : 'claim against you arising from this account.')),
    F.option('Keep this letter', co ? 'It is the company’s proof of the settlement.' : 'It is your proof of the settlement.'),
    F.option('The credit bureaus', 'A settled account does not read on a credit profile in the same way as a paid-up '
      + 'account. If a default was reported, the record will reflect that the account was settled for less than the '
      + 'full balance. Allow 20 business days for the bureaus to reflect the update.'),
    F.para('If a credit provider shows this account as still owing after that, send them this letter and contact us '
      + 'on {{firm_phone}} or at {{firm_email}}, quoting {{case_number}}, and we will take it up with the bureaus '
      + 'directly.'),
    F.para('Thank you for settling the account.'),
    ...sign(),
  ])
}

/* ------------------------------------------------- the client's answer to an offer (S22 · Raptor H20) */
/*
 * THE DEBTOR IS TOLD WHAT THE CLIENT SAID. Stephan, 18 Nov: "once it's been approved, an email goes out to the
 * debtor ... your settlement has been accepted, or your settlement has been rejected, or a counter offer was made."
 * Three letters, each sent by its own one-step workflow the moment the liaison records the client's answer, by
 * email only and never charged (step.ts: a fee on top of a fixed settlement figure would muddy the figure).
 *
 * ACCEPTED AND COUNTER QUOTE {{settlement_amount}} AND {{settlement_expiry}}, which answer only off an approved,
 * unlapsed offer -- exactly the moment these go. A COUNTER IS ACCEPTED BY PAYING IT (Stephan's choice, same day):
 * no second round of yes, so the letter says paying in full by the date is the acceptance.
 *
 * DECLINED QUOTES NO OFFER FIGURE -- nothing on the account answers a declined amount, and the debtor knows what
 * they offered. It says what is owing now and what they can still do.
 */
export const settlementAnswer = (who, answer) => {
  const co = who === 'company'
  if (answer === 'declined') {
    return notice([
      ...head(who, 'By email'),
      ...F.title('SETTLEMENT OFFER NOT ACCEPTED', 'The full balance remains owing'),
      dear(who),
      F.para(`We act on behalf of {{client_name}}, the creditor. We put ${co ? 'the company’s' : 'your'} offer to `
        + 'settle this account to {{client_name}}, and it has not been accepted.'),
      F.facts([
        { label: 'Creditor', value: '{{client_name}}' },
        { label: 'Outstanding today', value: '{{balance}}', strong: true },
      ], [42, 58]),
      F.section(`What ${co ? 'the company' : 'you'} can still do`),
      F.option('Pay the balance', 'Payment of {{balance}} settles the account in full.'),
      F.option('Propose a payment arrangement', 'Send it in writing with amounts and dates. Nothing is agreed until '
        + 'we confirm it in writing.'),
      F.option('Make a new offer', 'A higher offer may be put to the creditor again.'),
      ...pay(),
      F.para(`We look forward to hearing from ${co ? 'the company' : 'you'}.`),
      ...sign(),
    ])
  }
  const countered = answer === 'countered'
  return notice([
    ...head(who, 'By email'),
    ...(countered
      ? F.title('SETTLEMENT COUNTER-OFFER', 'From the creditor, open until the date below')
      : F.title('SETTLEMENT OFFER ACCEPTED', 'In full and final settlement, if paid by the date below')),
    dear(who),
    F.para(countered
      ? `We act on behalf of {{client_name}}, the creditor. {{client_name}} could not accept the amount `
        + `${co ? 'the company' : 'you'} offered, but will accept the amount below in full and final settlement of this account.`
      : `We act on behalf of {{client_name}}, the creditor. {{client_name}} has accepted ${co ? 'the company’s' : 'your'} `
        + 'offer to settle this account for the amount below, in full and final settlement.'),
    F.tiles({ label: countered ? 'The creditor will accept' : 'Accepted in full and final settlement', value: '{{settlement_amount}}' },
      { label: 'To be paid in full by', value: '{{settlement_expiry}}' }),
    F.section('What happens now'),
    F.option('One payment, in full', 'Pay {{settlement_amount}} into our trust account by {{settlement_expiry}}, using '
      + '{{case_number}} as the reference. A part payment does not settle the account.'),
    ...(countered ? [F.option('Paying is your acceptance', 'There is nothing to sign: payment of the full amount by '
      + 'that date accepts this offer.')] : []),
    F.option('Then the account is closed', 'When the payment is received, the rest of the balance is written off, the '
      + 'account is closed, and we send a letter confirming the settlement.'),
    F.option('If it is not paid in time', 'If the full amount is not received by then, the offer lapses and the full '
      + 'balance is owing again, with interest, as if no offer had been made.'),
    ...pay(),
    /* No closing line on the counter-offer: it has one more step than the acceptance, and the line it took was the
       one that put the signature alone on a second page. */
    ...(countered ? [] : [F.para('Thank you for your offer.')]),
    ...sign(),
  ])
}

/* ------------------------------------------------- listing notice, day 39 */
export const listing = (who) => {
  const co = who === 'company'
  return notice([
    ...head(who),
    ...F.title('NOTICE OF CREDIT BUREAU LISTING',
      co ? 'And of the preparation of the file for legal action' : 'And of the preparation of your file for legal action'),
    dear(who),
    F.para(`We act on behalf of {{client_name}}, the creditor. Our final notice gave ${co ? 'the company' : 'you'} 20 `
      + 'business days to pay the account or agree an arrangement. That period has ended without a payment, an '
      + 'arrangement or a dispute, and the default has now been reported to the credit bureaus.'),
    F.section('The listing'),
    F.tiles({ label: 'Amount listed', value: '{{balance}}' }, { label: 'Date listed', value: '{{listing_date}}' }),
    F.facts([
      { label: 'Bureaus', value: '{{bureaus_listed}}' },
      { label: 'Listing reference', value: '{{listing_reference}}', strong: true },
      { label: 'Creditor', value: '{{client_name}}' },
    ], [42, 58]),
    F.para(co
      ? 'This is the record of what was submitted. The listing appears against the company’s registration number, '
        + 'where suppliers, lenders and landlords who assess it can see it. If the company believes it is wrong, it '
        + 'may dispute it with us or directly with the bureau, quoting the listing reference above. A bureau must '
        + 'investigate a disputed record.'
      : 'This is the record of what was submitted. The listing appears on your credit profile, where every credit '
        + 'provider who assesses you can see it. It remains there for the period the credit bureau rules allow. If '
        + 'you believe it is wrong, you may dispute it with us or directly with the bureau, quoting the listing '
        + 'reference above. A bureau must investigate a disputed record.'),
    F.section('The file is being prepared for legal action'),
    F.para(co
      ? 'The file is now being prepared for one of our attorneys to proceed against the company, beginning with a '
        + 'demand in terms of Section 345 of the Companies Act, followed by an application to wind the company up, an '
        + 'application to hold directors who allowed reckless trading personally liable, and action against every '
        + 'surety personally.'
      : 'Your file is now being prepared for one of our attorneys to proceed against you to enforce the agreement. '
        + 'Once summons is issued, the legal costs and the sheriff’s fees are added to the {{balance}} you owe '
        + 'today, a judgment may be granted against your name, and it may be enforced by attachment of your property '
        + 'or of your salary.'),
    F.section('It is still cheaper to settle now'),
    F.option('Pay in full', 'Payment of {{balance}} settles the account and stops the legal steps. The record at the '
      + 'bureaus is then updated to show the account as settled.'),
    F.option('Arrange payment', 'Speak to {{collector_name}} and agree an amount and date. Once confirmed in writing, '
      + 'the file is held for as long as it is kept to.'),
    F.option('Dispute it', 'If there is any dispute regarding this matter, tell us in writing with the reasons, and we '
      + 'will investigate and give a written finding.'),
    small('Settling does not remove the listing, but it does stop the costs growing and shows every future credit '
      + 'provider that the account was paid.'),
    ...pay(),
    F.para(`Even at this stage we would rather agree something workable than litigate. ${CONTACT}`),
    ...sign(),
  ])
}

/* ------------------------------------------------- intended summons, day 49 */
export const summons = (who) => {
  const co = who === 'company'
  return notice([
    ...head(who),
    ...(co ? F.title('NOTICE OF INTENDED LEGAL PROCEEDINGS', 'The file has been handed to our attorneys')
      : F.title('NOTICE OF INTENDED SUMMONS', 'Your file has been handed to our attorneys')),
    dear(who),
    F.para('We act on behalf of {{client_name}}, the creditor. Every step short of court has now been taken, and the '
      + 'file has been handed to one of our attorneys with instructions to '
      + (co ? 'proceed against the company, its directors and its sureties.' : 'issue summons.')),
    F.section('Where this matter stands'),
    F.tiles({ label: 'Outstanding balance', value: '{{balance}}' }, { label: 'Listed with the bureaus', value: '{{listing_date}}' }),
    F.facts([
      { label: 'Creditor', value: '{{client_name}}' },
      { label: 'Paid since handover', value: '{{paid_to_date}}' },
      { label: 'Position as at', value: '{{position_as_at}}' },
      { label: 'Listing reference', value: '{{listing_reference}}' },
    ], [42, 58]),
    F.para(INTEREST_GROWS),
    F.section('What the attorneys are instructed to do'),
    F.steps(co ? [
      { step: 'Statutory demand', text: 'Served in terms of Section 345 of the Companies Act 61 of 1973. If it is not '
        + 'met within three weeks, the company is deemed unable to pay its debts.' },
      { step: 'Liquidation', text: 'An application to the High Court to wind the company up. Control of its assets '
        + 'passes to a liquidator.' },
      { step: 'Directors held liable', text: 'An order under Section 424 declaring every director who allowed reckless '
        + 'trading personally liable for the company’s debts.' },
      { step: 'Sureties sued', text: 'Every surety is sued in their personal capacity and their personal assets may be attached.' },
      { step: 'Legal costs', text: 'Added to what is owed and recoverable from the company.' },
    ] : [
      { step: 'Summons', text: 'Issued and served on you by the sheriff at your home or your place of work.' },
      { step: 'Judgment', text: 'May be granted for the full {{balance}}, plus interest, and recorded against your name.' },
      { step: 'Your possessions', text: 'A warrant of execution allows the sheriff to attach and sell your movable or immovable property.' },
      { step: 'Your salary', text: 'An emoluments attachment order requires your employer to deduct before you are paid.' },
      { step: 'Legal costs', text: 'The attorney’s fees, the sheriff’s fees and the court costs are added to what you '
        + 'owe, and they are recoverable from you.' },
    ]),
    F.section('There is still a short window'),
    F.para(co
      ? 'Payment of {{balance}} into our trust account, before the attorneys act, ends the matter without legal '
        + 'costs. Otherwise send {{collector_name}} a written proposal today on {{collector_email}}, with amounts, '
        + 'dates and the company’s latest management accounts. An arrangement confirmed in writing holds the file, '
        + 'but only if it is agreed before proceedings begin.'
      : 'If you pay {{balance}} into our trust account before summons is issued, the matter ends there, without '
        + 'court costs. If you cannot pay it all at once, call {{collector_name}} today on {{collector_phone}} and '
        + 'say what you can do. An arrangement confirmed in writing holds the file, but only if it is agreed before '
        + 'summons is issued.'),
    ...pay(),
    F.para('Even now we would rather resolve this than litigate.'),
    ...sign(),
  ])
}

/* ------------------------------------------------- default on a payment arrangement */
/* Seeded by SQL until now (schema.sql); drawn here since the format became one, so it cannot drift from the rest. */
export const ptpDefault = (who) => {
  const co = who === 'company'
  return notice([
    ...head(who),
    ...F.title('DEFAULT ON PAYMENT ARRANGEMENT', 'The arrangement has lapsed, and can be revived within 48 hours'),
    dear(who),
    F.para(`We act on behalf of {{client_name}}, the creditor. The payment due in terms of ${co ? 'the company’s' : 'your'} `
      + 'arrangement has not reached our trust account, and the arrangement has lapsed.'),
    F.section('The payment that was missed'),
    F.tiles({ label: 'Amount due', value: '{{ptp_amount}}' }, { label: 'Date it was due', value: '{{ptp_date}}' }),
    F.facts([
      { label: 'Received', value: 'Nothing' },
      { label: 'Paid so far', value: '{{paid_to_date}}' },
      { label: 'Still outstanding', value: '{{balance}}', strong: true },
    ], [42, 58]),
    small('Our records were checked on the date of this letter and no payment had reached our trust account.'),
    F.section('What this means'),
    F.para(co
      ? 'While the company kept to the arrangement we held the collection steps on the account. That hold has now '
        + 'fallen away, and the collection process continues from the point at which it was paused. Depending on '
        + 'where the account stood, the next steps are the final notice, the reporting of the company’s default to '
        + 'the credit bureaus against its registration number, and the handover of the file to one of our attorneys, '
        + 'beginning with a demand in terms of Section 345 of the Companies Act 61 of 1973. Interest continues to '
        + 'accrue at 2% per month on the amount outstanding.'
      : 'While you kept to the arrangement we held the collection steps on your account. That hold has now fallen '
        + 'away, and the collection process continues from the point at which it was paused. Depending on where your '
        + 'account stood, the next steps are the final notice, the reporting of your default to the credit bureaus, '
        + 'and the handover of your file to one of our attorneys to enforce the agreement. Interest continues to '
        + 'accrue at 2% per month on the amount outstanding.'),
    F.section(co ? 'How the company’s payments are reported' : 'How your payments are reported'),
    F.para(co
      ? 'The company’s payment record on this account is reported to the registered credit bureaus against its '
        + 'registration number. That is not only whether it pays, but how it pays:'
      : 'Your payment record on this account is reported to the registered credit bureaus. That is not only whether '
        + 'you pay, but how you pay:', { keepWithNext: true }),
    F.steps([
      { step: 'Missed payment', text: 'Reported to the registered credit bureaus and counted against the profile.' },
      { step: 'Short payment', text: 'A payment of less than the agreed amount is reported as a payment not met.' },
      { step: 'Late payment', text: 'Reported as late, even where the full amount arrives afterwards.' },
      { step: 'Slow paying', text: 'An arrangement that takes more than six instalments to settle the account is '
        + 'reported as slow paying, which every credit provider who assesses you can see.' },
    ]),
    small(co
      ? 'Suppliers, lenders and landlords who assess the company see this record. The shorter the arrangement, the better it reads.'
      : 'Paying the agreed amount on the agreed date is what keeps a profile clean. The shorter the arrangement, the better the record reads.'),
    F.section(co ? 'The company has 48 hours to revive the arrangement' : 'You have 48 hours to revive the arrangement'),
    bold('Payment of the missed {{ptp_amount}} must reach our trust account within 48 hours of the date of this letter.',
      ' If it does, the arrangement continues on its existing terms and no further step is taken.'),
    F.option('Pay the missed {{ptp_amount}} within 48 hours', `Use reference {{case_number}}, and email proof of payment on the day ${co ? 'the company pays' : 'you pay'}.`),
    co ? F.option('Or send {{collector_name}} a written proposal today', 'With amounts and dates, so that a new arrangement can be confirmed in writing.')
      : F.option('Or speak to {{collector_name}} today', 'About what you can realistically manage, so that a new arrangement can be put in place and confirmed in writing.'),
    F.option('Or settle the account', 'Payment of {{balance}} ends the matter.'),
    F.para(co
      ? 'If the 48 hours pass without payment, the hold on the account falls away for good and we proceed with the '
        + 'steps above: the company’s default is reported to the registered credit bureaus against its registration '
        + 'number, and the file goes to our attorneys to recover the full amount owing.'
      : 'If the 48 hours pass without payment, the hold on your account falls away for good and we proceed with the '
        + 'steps above: your default is reported to the registered credit bureaus, and the process under the Section '
        + '129 notice continues, through our attorneys and the courts, to recover the full amount owing.'),
    ...pay(),
    F.para(`We look forward to hearing from ${co ? 'the company' : 'you'} before the next step is taken.`),
    ...sign(),
  ])
}

/* ------------------------------------------------- a dispute alleged and never put in writing */
export const deemedUndisputed = (who) => {
  const co = who === 'company'
  return notice([
    ...head(who),
    ...F.title('ACCOUNT DEEMED UNDISPUTED', 'No written dispute was received'),
    dear(who),
    F.para(`We act on behalf of {{client_name}}, the creditor. On {{dispute_alleged_date}} ${co ? 'the company' : 'you'} `
      + 'told us that this account was disputed. We asked for that dispute in writing. Nothing has reached us.'),
    F.section('What we asked for, and what we received'),
    F.para('We asked for the dispute in writing, with any documents supporting it, so that we could investigate it and '
      + 'give a written finding.'),
    F.facts([
      { label: 'Dispute alleged on', value: '{{dispute_alleged_date}}' },
      { label: 'We asked for', value: 'The grounds in writing, with supporting documents' },
      { label: 'Due by', value: '{{respond_by}}' },
      { label: 'Received', value: 'Nothing, as at the date of this letter', strong: true },
    ], [42, 58]),
    F.section('The account is deemed undisputed'),
    F.para('Because nothing was received by {{respond_by}}, we deem this account to be undisputed and we proceed with '
      + 'the steps set out in our notice: the reporting of the default to the registered credit bureaus, and the '
      + 'enforcement of the agreement through our attorneys and the courts. The balance outstanding is {{balance}}, '
      + 'and interest continues to accrue at 2% per month.'),
    F.section('This does not close the door'),
    F.para(`If ${co ? 'the company sends' : 'you send'} us the dispute in writing, with the documents supporting it, we `
      + 'will investigate it and give a written finding, whatever stage the account has reached. What it cannot do is '
      + 'undo steps already taken. That is why the time to raise it was before {{respond_by}}, and why it is still '
      + 'better raised today than next month. Send it to {{collector_email}}, quoting case reference {{case_number}}.'),
    ...pay(),
    F.para(`We would still rather resolve this with ${co ? 'the company' : 'you'} than proceed.`),
    ...sign(),
  ])
}
