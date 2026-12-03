import { writeFileSync, readFileSync } from 'node:fs'
import { aod } from './aod.mjs'
import { affordability } from './affordability.mjs'
import {
  t, p, h, cell, row, headerStrip, addressee, howToPay, signOff, whereItStands, paidSoFar,
} from './blocks.mjs'

const DEFAULTS = { font: '"Charter", "Bitstream Charter", Georgia, serif', size: 10.5, colour: '#1f2937', lineHeight: 1.45 }
const doc = (blocks) => ({ defaults: DEFAULTS, blocks })

/** The account's own figures, on every notice. `middle` is what the third timeline row says. */
const standing = (interest) => ([
  paidSoFar(),
  { kind: 'table', borders: 'rows', widths: [40, 60], rows: [
    row('Creditor', '{{client_name}}'),
    row('Account number', '{{account_number}}'),
    row('Our case reference', '{{case_number}}'),
    row('Position as at', '{{position_as_at}}'),
    row(cell([t('Total outstanding balance', { bold: true })]), cell([t('{{balance}}', { bold: true })])),
  ] },
  p([t(interest, { size: 9 })]),
])

const INTEREST_NCA = 'Interest accrues on the overdue amount at 2% per month, the maximum rate for '
  + 'incidental credit agreements under the National Credit Act, and will not exceed the limits '
  + 'set by Section 103(5) of the Act.'
const INTEREST_GROWS = 'Interest accrues on the overdue amount at 2% per month until the account '
  + 'is paid in full, so the amount owing grows every month this remains unresolved.'

const out = {}

/* ------------------------------------------------- letter of demand (company), day 1 */
out['letter-demand-company'] = doc([
  headerStrip(), ...addressee('company'),
  h(1, 'LETTER OF DEMAND — FINAL NOTICE BEFORE LIQUIDATION PROCEEDINGS, AND NOTICE OF THE '
    + 'PERSONAL LIABILITY OF DIRECTORS AND SURETIES'),
  p('Dear Sirs / Madams — we act on behalf of {{client_name}}, the creditor, and are duly '
    + 'authorised to issue this demand. It is addressed to the company and to each of its '
    + 'directors. This is a formal legal demand. Please read all of it.'),
  h(2, 'The debt', { numbered: true }),
  p('The company is indebted to the creditor as set out below, and the amount is due and payable in full.'),
  whereItStands('This notice issued'),
  ...standing('Interest accrues on the overdue amount at 2% per month, as provided for in the '
    + 'agreement, until the account is paid in full.'),
  h(2, 'Demand', { numbered: true }),
  p('We demand payment of {{balance}} by {{respond_by}}. A company that keeps incurring debts it '
    + 'has no reasonable prospect of paying may be carrying on business recklessly, which Section '
    + '22 of the Companies Act 71 of 2008 prohibits. The directors should consider the company’s '
    + 'position with that in mind.'),
  h(2, 'How the company may deal with us', { numbered: true }),
  { kind: 'list', ordered: false, items: [
    [t('Settle the account. ', { bold: true }), t('Payment of {{balance}} settles the account in '
      + 'full. A settlement figure to the intended date of payment is available on request.')],
    [t('Propose a payment arrangement. ', { bold: true }), t('Send it in writing with amounts and '
      + 'dates, together with the company’s latest management accounts or bank statements. '
      + 'Nothing is agreed until we confirm it in writing.')],
    [t('Dispute the debt. ', { bold: true }), t('If there is any dispute regarding this matter, '
      + 'tell us in writing with the grounds and supporting documents. We will investigate and '
      + 'give a written finding.')],
  ] },
  p([t('Sureties. ', { bold: true }), t('Where any person has signed as surety and co-principal '
    + 'debtor for the company’s obligations, this demand is also directed at that person, and '
    + 'the creditor may proceed against every surety personally.')]),
  p('Where the National Credit Act applies to the agreement, this is also a notice in terms of '
    + 'Section 129(1)(a) of that Act, and the company may refer the agreement to an ADR agent, an '
    + 'ombud with jurisdiction or a consumer court within 10 (ten) business days of delivery.'),
  h(2, 'What happens if the company does not respond', { numbered: true }),
  p([t('WHAT FOLLOWS IF WE DO NOT HEAR FROM THE COMPANY', { bold: true })]),
  p('If the company has not paid by {{respond_by}}, our client’s attorneys will be instructed '
    + 'to take the following steps:'),
  { kind: 'table', borders: 'all', widths: [30, 70], rows: [
    row(cell([t('Credit bureau listing', { bold: true })]),
      'Reported to the registered credit bureaus against the company’s registration number, '
      + 'where suppliers and lenders who assess the company can see it.'),
    row(cell([t('Statutory demand', { bold: true })]),
      'Our client’s attorneys serve a demand on the company in terms of Section 345 of the '
      + 'Companies Act 61 of 1973. If it is not paid within three weeks, the company is deemed '
      + 'unable to pay its debts.'),
    row(cell([t('Liquidation', { bold: true })]),
      'An application is brought in the High Court for the company to be wound up. Control of the '
      + 'company and its assets passes from the directors to a liquidator.'),
    row(cell([t('Directors held liable', { bold: true })]),
      'An application is brought under Section 424 of that Act for an order declaring every '
      + 'director who allowed the company to trade recklessly personally liable for its debts.'),
    row(cell([t('Sureties sued', { bold: true })]),
      'Every person who signed as surety is sued in their personal capacity, and their personal '
      + 'assets may be attached and sold.'),
    row(cell([t('Legal costs', { bold: true })]),
      'Reasonable legal and collection costs are claimed and added to what is owed.'),
  ] },
  p('The company can still avoid this. Pay, or contact {{collector_name}} on {{collector_phone}} '
    + 'or {{collector_email}} with a written proposal, before {{respond_by}}, quoting reference '
    + '{{case_number}}.'),
  ...howToPay(),
  ...signOff('We would prefer to resolve this matter without an application to court, and '
    + 'appreciate the company’s cooperation in doing so.'),
])

/* ------------------------------------------------- letter of demand (individual)
 * Raptor H22, 3 Dec. Ryno, looking at Attach a letter: "there is no Letter of demand for individuals and
 * also [no] section 129 notice for companies." The day-1 pair had been written one each way -- a person
 * got the section 129, a company the demand -- which leaves nothing to send a PERSON whose debt is not a
 * credit agreement (a medical account, a services invoice), and nothing for a small COMPANY the Act does
 * cover.
 *
 * SET OUT AS RYNO'S LETTER OF DEMAND (COMPANY) IS, NOT AS THE OTHER NOTICES ARE. He redrew the company
 * demand in the library on 3 Dec -- Arial, the two figures in tiles, four numbered sections over two pages
 * -- and the two demands sit next to each other in the picker, so this one follows his layout rather than
 * the Charter house style. It is the one notice check-letters does not ask Charter of. (His company
 * version lives in the database; the one above in this file is the earlier draft.)
 *
 * WHAT A PERSON IS TOLD IS THE SECTION 129's LIST, NOT THE COMPANY's: listing, summons, judgment,
 * execution, an emoluments order. Nothing about liquidation, directors or sureties. */
const DEMAND_DEFAULTS = { font: 'Arial, Helvetica, sans-serif', size: 10, colour: '#1f2937', lineHeight: 1.4 }
const small = (text, over = {}) => t(text, { size: 9, ...over })
const step = (label, text) => row(cell([small(label, { bold: true })]), cell([small(text)]))
out['letter-demand-individual'] = {
  defaults: DEMAND_DEFAULTS,
  runningFoot: '{{case_number}} | Page {{page}}',
  blocks: [
    p('{{today}} | Our reference: {{case_number}} | Account: {{account_number}}', { spacing: { after: 2 } }),
    p([t('{{debtor_name}}', { bold: true })], { spacing: { after: 0.5 } }),
    /* A paragraph of its own, so documentWithoutOptional takes the whole line out for the 97% of the
       book with no identity number on file. */
    p('Identity number: {{debtor_id_masked}}', { spacing: { after: 0.5 } }),
    p('By email, with notification by SMS', { spacing: { after: 4 } }),
    { kind: 'heading', level: 1, spans: [t('LETTER OF DEMAND', { size: 18 })], spacing: { after: 1.5 } },
    p([t('Formal demand for payment before possible credit bureau listing and legal action', { bold: true })],
      { spacing: { after: 4 } }),
    p('Dear {{debtor_name}}'),
    p('We act on behalf of {{client_name}} and are duly authorised to issue this formal demand to you.'),
    { kind: 'heading', level: 2, numbered: true, spans: [t('Outstanding debt and demand', { size: 12 })] },
    { kind: 'table', borders: 'none', widths: [49, 2, 49], keepTogether: true, rows: [[
      cell([t('OUTSTANDING BALANCE\n', { bold: true, size: 8 }), t('{{balance}}', { bold: true, size: 16 })],
        { fill: '#f1f3f5' }),
      cell(''),
      cell([t('PAYMENT DEADLINE\n', { bold: true, size: 8 }), t('{{respond_by}}', { bold: true, size: 16 })],
        { fill: '#f1f3f5' }),
    ]], spacing: { after: 1.5 } },
    { kind: 'table', borders: 'rows', widths: [42, 58], rows: [
      row('Creditor', '{{client_name}}'),
      row('Account handed over', '{{handover_date}}'),
      row('Paid since handover', '{{paid_to_date}}'),
    ] },
    p('The outstanding balance is due and payable in full. We demand payment by the deadline above. '
      + 'Interest accrues at 2% per month in terms of the agreement until payment in full. A settlement '
      + 'figure for the intended payment date is available on request.'),
    { kind: 'heading', level: 2, numbered: true, spans: [t('How to resolve this matter', { size: 12 })] },
    p([t('Settle the account: ', { bold: true }),
      t('Pay the full outstanding amount using the banking details in section 4.')]),
    p([t('Propose a payment arrangement: ', { bold: true }),
      t('Tell us in writing what you can afford and when, with proof of income for the last three months '
        + 'and a breakdown of your expenses. No arrangement is binding until confirmed by us in writing.')]),
    p([t('Dispute the debt: ', { bold: true }),
      t('Submit your reasons and supporting documents in writing. We will investigate and provide a '
        + 'written finding.')]),
    p('Where the National Credit Act applies, this is also a notice under section 129(1)(a). You may refer '
      + 'the agreement to a debt counsellor, alternative dispute resolution agent, consumer court or ombud '
      + 'with jurisdiction, as applicable. Please respond within 10 business days of delivery. Statutory '
      + 'enforcement requirements remain applicable.'),
    { kind: 'pagebreak' },
    { kind: 'heading', level: 2, numbered: true, spans: [t('Consequences of non-payment', { size: 12 })] },
    p('If payment is not received by {{respond_by}} and no alternative resolution is agreed, the creditor '
      + 'may instruct its attorneys to pursue the following steps, where legally applicable:'),
    { kind: 'table', borders: 'rows', widths: [26, 74], rows: [
      step('Credit bureau listing',
        'Report your default to registered credit bureaus, subject to applicable requirements.'),
      step('Summons', 'Issue a summons and have it served on you at your home or your place of work.'),
      step('Judgment',
        'Ask the court for judgment against you for the outstanding balance, plus interest. A judgment is '
        + 'recorded against your name.'),
      step('Your possessions',
        'After judgment, a warrant of execution allows the sheriff to attach and sell movable or immovable '
        + 'property.'),
      step('Your salary',
        'After judgment, the court may grant an emoluments attachment order, under which your employer '
        + 'deducts from your salary before you are paid.'),
      step('Legal costs', 'Claim reasonable legal and collection costs to the extent legally recoverable.'),
    ] },
    { kind: 'heading', level: 2, numbered: true, spans: [t('Payment instructions', { size: 12 })] },
    p([small('Pay only into our designated trust account. Payments are verified on the day received.')],
      { spacing: { after: 1.5 } }),
    { kind: 'table', borders: 'rows', widths: [32, 68], rows: [
      row('Bank / account name', '{{firm_bank_name}} / {{firm_bank_holder}}'),
      row('Branch code', '{{firm_bank_branch}}'),
      row('Account number', '{{firm_bank_account}}'),
      row('Payment reference', cell([t('{{case_number}}', { bold: true })])),
      row('Proof of payment', '{{firm_email}} (on the day of payment)'),
    ] },
    p([t('Contact: ', { bold: true }),
      t('{{collector_name}} | {{firm_phone}} | {{collector_email}}\nQuote {{case_number}} in all '
        + 'correspondence. We prefer to resolve this matter without court proceedings.')]),
    p([t('Yours faithfully')], { keepWithNext: true, spacing: { after: 4 } }),
    p([small('{{signatory_name}}', { bold: true }),
      small('\n{{signatory_title}} | {{firm_name}}\nDuly authorised agent of {{client_name}}')]),
    p([small('Delivery: Email with SMS notification. Proof of sending is retained on file.')]),
  ],
}

/* ------------------------------------------------- section 129 (company)
 * The other half of the same request. The section 129 (individual) said again to a company: the same
 * statutory notice, the same ten and twenty business days, the same Section 103(5) ceiling -- addressed to
 * the directors, identified by registration number, asking for management accounts rather than proof of
 * income, and with a company's consequences (its assets; no emoluments order).
 *
 * NOT THE DEMAND's LIST. Liquidation and Section 424 belong to the letter of demand; this notice says
 * only what Section 130 leads to. */
out['letter-s129-company'] = doc([
  headerStrip(), ...addressee('company'),
  h(1, 'NOTICE IN TERMS OF SECTION 129(1)(a) READ WITH SECTION 130 OF THE NATIONAL CREDIT ACT 34 OF 2005'),
  p('Dear Sirs / Madams — we act on behalf of {{client_name}}, the creditor, and are duly authorised '
    + 'to issue this notice. This is a formal legal notice. Please read all of it.'),
  h(2, 'The company’s default', { numbered: true }),
  /* One line, where the individual notice has two: "The Directors" above the name costs a line the
     person's notice does not spend, and that line was the delivery note alone on a fourth page. */
  p('The company is in default under its agreement, and the full balance is due and payable.'),
  paidSoFar(),
  whereItStands('This notice issued'),
  { kind: 'table', borders: 'rows', widths: [40, 60], rows: [
    row('Creditor', '{{client_name}}'),
    row('Account number', '{{account_number}}'),
    row('Our case reference', '{{case_number}}'),
    row('Position as at', '{{position_as_at}}'),
    row(cell([t('Total outstanding balance', { bold: true })]), cell([t('{{balance}}', { bold: true })])),
  ] },
  p([t(INTEREST_NCA, { size: 9 })]),
  h(2, 'What the company may do — its rights under Section 129(1)(a)', { numbered: true }),
  p('The National Credit Act entitles the company to refer this agreement to any of the bodies below, '
    + 'so that the parties may resolve any dispute or agree a plan to bring the payments up to date.'),
  { kind: 'table', borders: 'rows', widths: [34, 66], rows: [
    row(cell([t('Debt counsellor', { bold: true })]),
      'Registered with the National Credit Regulator. 0860 627 627 · www.ncr.org.za'),
    row(cell([t('Ombud with jurisdiction', { bold: true })]),
      'National Financial Ombud Scheme South Africa, credit division. 0860 800 900 · www.nfosa.co.za'),
    row(cell([t('ADR agent or consumer court', { bold: true })]),
      'An alternative dispute resolution agent accredited in terms of the Act, the consumer court of '
      + 'the company’s province, or the National Consumer Tribunal.'),
  ] },
  p('If the company intends to make such a referral it must do so within 10 (ten) business days of the '
    + 'date this notice is delivered.'),
  h(2, 'The company may also deal with us directly', { numbered: true }),
  p('The company does not have to make a referral. It may resolve this matter with us on any of the '
    + 'following bases:'),
  { kind: 'list', ordered: false, items: [
    [t('Settle the account. ', { bold: true }), t('Payment of {{balance}} settles the account in '
      + 'full. A settlement figure to the intended date of payment is available on request.')],
    [t('Propose a payment arrangement. ', { bold: true }), t('Send it in writing with amounts and '
      + 'dates, together with the company’s latest management accounts or bank statements. '
      + 'Nothing is agreed until we confirm it in writing.')],
    [t('Dispute the debt. ', { bold: true }), t('If the amount is wrong, or the company is not liable, '
      + 'tell us in writing with the grounds and supporting documents. We will give a written finding.')],
  ] },
  p('The company may also bring the agreement up to date. At any time before the creditor has cancelled '
    + 'the agreement the company may reinstate it by paying all amounts that are overdue, together with '
    + 'the creditor’s permitted default charges and the reasonable costs of enforcement to the date '
    + 'of payment.'),
  /* NOTHING ABOUT SURETIES, which the demand has twice. A surety is a debtor in their own right and gets
     their own notice; and with it this one ran to a fourth page holding nothing but the signature. */
  h(2, 'What happens if the company does not respond', { numbered: true }),
  p('Once the company has not responded within 10 (ten) business days of delivery, and has been in '
    + 'default for at least 20 (twenty) business days, the creditor may approach a court in terms of '
    + 'Section 130 to enforce the agreement. That may result in:'),
  { kind: 'table', borders: 'all', widths: [30, 70], rows: [
    row(cell([t('Credit bureau listing', { bold: true })]),
      'Reported to the registered credit bureaus against the company’s registration number.'),
    row(cell([t('Summons', { bold: true })]),
      'Issued and served on the company at its registered office or its principal place of business.'),
    row(cell([t('Judgment', { bold: true })]),
      'Granted against the company for the full {{balance}}, plus interest, and recorded against its name.'),
    row(cell([t('The company’s assets', { bold: true })]),
      'A warrant of execution allows the sheriff to attach and sell the company’s movable or '
      + 'immovable property.'),
    row(cell([t('Legal costs', { bold: true })]),
      'Reasonable legal and collection costs are claimed and added to what is owed.'),
  ] },
  p('The company can avoid all of this. Contact {{collector_name}} on {{collector_phone}} or '
    + '{{collector_email}} before {{respond_by}}, quoting reference {{case_number}}. We would rather '
    + 'agree something workable than litigate.'),
  ...howToPay(),
  ...signOff('We intend to settle this matter amicably and appreciate the company’s cooperation in '
    + 'doing the same.'),
])

/* ------------------------------------------------- final notice, day 12 */
const finalNotice = (who) => doc([
  headerStrip(), ...addressee(who),
  h(1, 'FINAL NOTICE BEFORE CREDIT BUREAU LISTING AND LEGAL ACTION'),
  p(who === 'individual'
    ? 'Dear {{debtor_name}} — we act on behalf of {{client_name}}, the creditor. We sent you a '
      + 'notice in terms of Section 129(1)(a) of the National Credit Act, and a reminder. The '
      + 'period for responding has ended, and we have received no payment, no payment arrangement '
      + 'and no dispute from you.'
    : 'Dear Sirs / Madams — we act on behalf of {{client_name}}, the creditor. We sent the company '
      + 'a letter of demand, and a reminder. The date for payment has passed, and we have received '
      + 'no payment, no written proposal and no dispute from the company.'),
  h(2, 'Where the account stands', { numbered: true }),
  whereItStands('This notice issued'),
  ...standing(INTEREST_GROWS),
  h(2, 'What happens in 20 business days', { numbered: true }),
  p([t('UNLESS THE ACCOUNT IS PAID OR AN ARRANGEMENT IS AGREED', { bold: true })]),
  p('If we have not heard ' + (who === 'individual' ? 'from you' : 'from the company')
    + ' by {{respond_by}}, 20 business days from the date of this notice, the following will follow.'),
  { kind: 'table', borders: 'all', widths: [30, 70], rows: who === 'individual' ? [
    row(cell([t('Credit bureau listing', { bold: true })]),
      'Your default is reported to the registered credit bureaus and appears on your credit '
      + 'profile, where every credit provider who assesses you can see it.'),
    row(cell([t('Legal action', { bold: true })]),
      'One of our attorneys proceeds with legal action against you to enforce the agreement.'),
    row(cell([t('Summons and judgment', { bold: true })]),
      'Summons is issued and served on you, and judgment may be granted against you for the full '
      + '{{balance}}, plus interest.'),
    row(cell([t('Enforcement', { bold: true })]),
      'A warrant of execution allows the sheriff to attach and sell your movable or immovable '
      + 'property, or an attachment order is granted against your salary.'),
    row(cell([t('Legal costs', { bold: true })]),
      'Reasonable legal and collection costs are added to what you already owe.'),
  ] : [
    row(cell([t('Credit bureau listing', { bold: true })]),
      'The company’s default is reported to the registered credit bureaus against its '
      + 'registration number, where suppliers, lenders and landlords who assess it can see it.'),
    row(cell([t('Statutory demand', { bold: true })]),
      'Our attorneys serve a demand in terms of Section 345 of the Companies Act 61 of 1973. If '
      + 'it is not met within three weeks, the company is deemed unable to pay its debts.'),
    row(cell([t('Liquidation', { bold: true })]),
      'An application is brought in the High Court to wind the company up, and control of its '
      + 'assets passes to a liquidator.'),
    row(cell([t('Directors held liable', { bold: true })]),
      'An order is sought declaring every director who allowed the company to trade recklessly '
      + 'personally liable for its debts.'),
    row(cell([t('Sureties sued', { bold: true })]),
      'Every person who signed as surety is sued in their personal capacity.'),
    row(cell([t('Legal costs', { bold: true })]),
      'Reasonable legal and collection costs are added to what is owed.'),
  ] },
  h(2, 'What this means', { numbered: true }),
  { kind: 'list', ordered: false, items: who === 'individual' ? [
    [t('The amount you owe grows. ', { bold: true }), t('Once the matter is in court, the legal '
      + 'costs, the sheriff’s fees and the interest are added to the {{balance}} you owe '
      + 'today. What you end up paying is substantially more than the amount in this notice.')],
    [t('A judgment goes onto your name. ', { bold: true }), t('It is granted for the full balance '
      + 'plus those costs, and it stays on record and can be enforced for many years.')],
    [t('The listing follows you. ', { bold: true }), t('It appears on your credit profile, where '
      + 'every credit provider who assesses you can see it, and it makes it harder to get a loan, '
      + 'a credit account, a vehicle or a home loan.')],
    [t('Paying later does not erase the listing. ', { bold: true }), t('The record is updated to '
      + 'show the account was settled, but it remains on your profile for the period the credit '
      + 'bureau rules allow.')],
  ] : [
    [t('What is owed grows. ', { bold: true }), t('Once the matter is in court, the legal costs '
      + 'and the interest are added to the {{balance}} owing today.')],
    [t('The listing follows the company. ', { bold: true }), t('It affects the company’s '
      + 'ability to obtain credit terms, finance and leases.')],
    [t('The directors are exposed personally. ', { bold: true }), t('An order under Section 424 '
      + 'makes a director who allowed reckless trading liable for the company’s debts.')],
    [t('Every surety is exposed personally. ', { bold: true }), t('Their own assets may be '
      + 'attached and sold.')],
  ] },
  h(2, 'How to stop this', { numbered: true }),
  { kind: 'list', ordered: false, items: [
    [t('Pay in full. ', { bold: true }), t('Payment of {{balance}} settles the account and stops '
      + 'every step above.')],
    [t('Arrange payment. ', { bold: true }), t('Contact {{collector_name}} and agree an amount and '
      + 'date. Once confirmed in writing, the listing and the handover are put on hold for as long '
      + 'as it is kept to.')],
    [t('Dispute the debt. ', { bold: true }), t('If there is any dispute regarding this matter '
      + 'that has not yet been raised with us, tell us in writing now, with the reasons.')],
  ] },
  ...howToPay(),
  ...signOff('This is the last step before the file leaves our office. We would still rather '
    + 'agree something workable.'),
])
out['letter-final-notice-individual'] = finalNotice('individual')
out['letter-final-notice-company'] = finalNotice('company')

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
const paidUp = (who) => doc([
  headerStrip('By email'), ...addressee(who),
  h(1, 'CONFIRMATION THAT THE ACCOUNT IS PAID UP AND CLOSED'),
  p((who === 'individual' ? 'Dear {{debtor_name}}' : 'Dear Sirs / Madams')
    + ' — we act on behalf of {{client_name}}, the creditor. We confirm that the account set out '
    + 'below has been paid up and that our file on it is closed.'),
  { kind: 'table', borders: 'rows', widths: [40, 60], rows: [
    row('Creditor', '{{client_name}}'),
    row('Account number', '{{account_number}}'),
    row('Our case reference', '{{case_number}}'),
    row(cell([t('Amount still owing', { bold: true })]), cell([t('Nothing', { bold: true })])),
  ] },
  h(2, 'What this means', { numbered: true }),
  { kind: 'list', ordered: false, items: [
    [t('Nothing further is payable. ', { bold: true }), t('No further payment is owed to '
      + '{{client_name}} or to us on this account, and no further step will be taken on it.')],
    [t('Keep this letter. ', { bold: true }), t(who === 'individual'
      ? 'It is your proof that the account is paid up, now or in years from now.'
      : 'It is the company’s proof that the account is paid up.')],
    [t('The credit bureaus. ', { bold: true }), t('If a default was reported on this account, the '
      + 'record is corrected to show that it was paid up. Payment does not remove a listing; it '
      + 'changes what it says. Allow 20 business days for the bureaus to reflect it.')],
  ] },
  p('If a credit provider still shows this account as unpaid after that, send them this letter and '
    + 'contact us on {{firm_phone}} or at {{firm_email}}, quoting {{case_number}}, and we will take it '
    + 'up with the bureaus directly.'),
  ...signOff('Thank you for settling the account.', 'Sent by email.'),
])
out['letter-paid-up-individual'] = paidUp('individual')
out['letter-paid-up-company'] = paidUp('company')

/* ------------------------------------------------- settlement confirmation (S15) */
/*
 * THE LETTER FOR A SETTLEMENT THE CLIENT AGREED. Stephan, told the paid-up letter would not go on one
 * (it would say "paid up" of a debt settled for less): "yes make settlement letter". It quotes the
 * amount accepted -- the one figure it exists to record -- and says the debt is extinguished. Its words
 * follow the covering emails the firm already had for it, so the email and the letter say one thing.
 * Email only and never charged, for the paid-up letter's reasons.
 */
const settled = (who) => doc([
  headerStrip('By email'), ...addressee(who),
  h(1, 'CONFIRMATION OF FULL AND FINAL SETTLEMENT'),
  p((who === 'individual' ? 'Dear {{debtor_name}}' : 'Dear Sirs / Madams')
    + ' — we act on behalf of {{client_name}}, the creditor. {{client_name}} accepted the amount below '
    + 'in full and final settlement of this account. That amount has been received in our trust account, '
    + 'and our file is closed.'),
  { kind: 'table', borders: 'rows', widths: [40, 60], rows: [
    row('Creditor', '{{client_name}}'),
    row('Account number', '{{account_number}}'),
    row('Our case reference', '{{case_number}}'),
    row(cell([t('Accepted in full and final settlement', { bold: true })]), cell([t('{{settlement_amount}}', { bold: true })])),
    row(cell([t('Amount still owing', { bold: true })]), cell([t('Nothing', { bold: true })])),
  ] },
  h(2, 'What this means', { numbered: true }),
  { kind: 'list', ordered: false, items: [
    [t('The debt is extinguished. ', { bold: true }), t('The difference between the balance that was '
      + 'owing and the amount accepted is written off. Neither the creditor nor this firm can revive the '
      + (who === 'individual' ? 'claim against you arising from this account.'
        : 'claim arising from this account against the company, or against any surety for it.'))],
    [t('Keep this letter. ', { bold: true }), t(who === 'individual'
      ? 'It is your proof of the settlement.' : 'It is the company’s proof of the settlement.')],
    [t('The credit bureaus. ', { bold: true }), t('A settled account does not read on a credit profile '
      + 'in the same way as a paid-up account. If a default was reported, the record will reflect that the '
      + 'account was settled for less than the full balance. Allow 20 business days for the bureaus to '
      + 'reflect the update.')],
  ] },
  p('If a credit provider shows this account as still owing after that, send them this letter and contact '
    + 'us on {{firm_phone}} or at {{firm_email}}, quoting {{case_number}}, and we will take it up with the '
    + 'bureaus directly.'),
  ...signOff('Thank you for settling the account.', 'Sent by email.'),
])
out['letter-settlement-individual'] = settled('individual')
out['letter-settlement-company'] = settled('company')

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
const settlementAnswer = (who, answer) => {
  const you = who === 'individual' ? 'you' : 'the company'
  const dear = who === 'individual' ? 'Dear {{debtor_name}}' : 'Dear Sirs / Madams'
  const lapse = 'If the full amount is not received by then, the offer lapses and the full balance is owing again, '
    + 'with interest, as if no offer had been made.'
  if (answer === 'declined') {
    return doc([
      headerStrip('By email'), ...addressee(who),
      h(1, 'YOUR SETTLEMENT OFFER WAS NOT ACCEPTED'),
      p(`${dear} — we act on behalf of {{client_name}}, the creditor. We put ${who === 'individual' ? 'your' : 'the company’s'} `
        + 'offer to settle this account to {{client_name}}, and it has not been accepted.'),
      { kind: 'table', borders: 'rows', widths: [40, 60], rows: [
        row('Creditor', '{{client_name}}'),
        row('Our case reference', '{{case_number}}'),
        row(cell([t('Outstanding today', { bold: true })]), cell([t('{{balance}}', { bold: true })])),
      ] },
      h(2, `What ${you} can still do`, { numbered: true }),
      { kind: 'list', ordered: false, items: [
        [t('Pay the balance. ', { bold: true }), t('Payment of {{balance}} settles the account in full.')],
        [t('Propose a payment arrangement. ', { bold: true }), t('Send it in writing with amounts and dates. '
          + 'Nothing is agreed until we confirm it in writing.')],
        [t('Make a new offer. ', { bold: true }), t('A higher offer may be put to the creditor again.')],
      ] },
      ...howToPay(),
      ...signOff('We look forward to hearing from ' + (who === 'individual' ? 'you.' : 'the company.'), 'Sent by email.'),
    ])
  }
  const countered = answer === 'countered'
  return doc([
    headerStrip('By email'), ...addressee(who),
    h(1, countered ? 'SETTLEMENT COUNTER-OFFER FROM THE CREDITOR' : 'YOUR SETTLEMENT OFFER HAS BEEN ACCEPTED'),
    p(countered
      ? `${dear} — we act on behalf of {{client_name}}, the creditor. {{client_name}} could not accept the amount `
        + `${who === 'individual' ? 'you' : 'the company'} offered, but will accept the amount below in full and final `
        + 'settlement of this account.'
      : `${dear} — we act on behalf of {{client_name}}, the creditor. {{client_name}} has accepted `
        + `${who === 'individual' ? 'your' : 'the company’s'} offer to settle this account for the amount below, in full `
        + 'and final settlement.'),
    { kind: 'table', borders: 'rows', widths: [40, 60], rows: [
      row('Creditor', '{{client_name}}'),
      row('Our case reference', '{{case_number}}'),
      row(cell([t(countered ? 'The creditor will accept' : 'Accepted in full and final settlement', { bold: true })]),
        cell([t('{{settlement_amount}}', { bold: true })])),
      row(cell([t('To be paid in full by', { bold: true })]), cell([t('{{settlement_expiry}}', { bold: true })])),
    ] },
    h(2, 'What happens now', { numbered: true }),
    { kind: 'list', ordered: false, items: [
      [t('One payment, in full. ', { bold: true }), t('Pay {{settlement_amount}} into our trust account by '
        + '{{settlement_expiry}}, using {{case_number}} as the reference. A part payment does not settle the account.')],
      ...(countered ? [[t('Paying is your acceptance. ', { bold: true }), t('There is nothing to sign: payment of '
        + 'the full amount by that date accepts this offer.')]] : []),
      [t('Then the account is closed. ', { bold: true }), t('When the payment is received, the rest of the balance '
        + 'is written off, the account is closed, and we send a letter confirming the settlement.')],
      [t('If it is not paid in time. ', { bold: true }), t(lapse)],
    ] },
    ...howToPay(),
    ...signOff(countered ? 'We hope this allows the account to be settled.' : 'Thank you for your offer.', 'Sent by email.'),
  ])
}
for (const who of ['individual', 'company']) {
  for (const answer of ['accepted', 'countered', 'declined']) {
    out[`letter-settlement-${answer}-${who}`] = settlementAnswer(who, answer)
  }
}

/* ------------------------------------------------- listing notice, day 39 */
const listing = (who) => doc([
  headerStrip(), ...addressee(who),
  h(1, who === 'individual'
    ? 'NOTICE OF CREDIT BUREAU LISTING, AND OF THE PREPARATION OF YOUR FILE FOR LEGAL ACTION'
    : 'NOTICE OF CREDIT BUREAU LISTING, AND OF THE PREPARATION OF THE FILE FOR LEGAL ACTION'),
  p((who === 'individual' ? 'Dear {{debtor_name}}' : 'Dear Sirs / Madams')
    + ' — we act on behalf of {{client_name}}, the creditor. Our final notice gave '
    + (who === 'individual' ? 'you' : 'the company')
    + ' 20 business days to pay the account or agree an arrangement. That period has ended without '
    + 'a payment, an arrangement or a dispute, and the default has now been reported to the credit '
    + 'bureaus.'),
  h(2, 'The listing', { numbered: true }),
  p([t('THE DEFAULT HAS BEEN REPORTED TO THE CREDIT BUREAUS', { bold: true })]),
  p('This is the record of what was submitted, and the reference to quote if it is queried with a bureau.'),
  { kind: 'table', borders: 'rows', widths: [36, 64], rows: [
    row(cell([t('DATE LISTED', { bold: true })]), '{{listing_date}}'),
    row(cell([t('BUREAUS', { bold: true })]), '{{bureaus_listed}}'),
    row(cell([t(who === 'individual' ? 'IDENTITY NUMBER' : 'REGISTRATION NUMBER', { bold: true })]),
      who === 'individual' ? '{{debtor_id_masked}}' : '{{debtor_reg_no}}'),
    row(cell([t('AMOUNT LISTED', { bold: true })]), '{{balance}}'),
    row(cell([t('LISTING REFERENCE', { bold: true })]), '{{listing_reference}}'),
  ] },
  p(who === 'individual'
    ? 'The listing appears on your credit profile, where every credit provider who assesses you '
      + 'can see it. It remains there for the period the credit bureau rules allow. If you believe '
      + 'it is wrong, you may dispute it with us or directly with the bureau, quoting the listing '
      + 'reference above. A bureau must investigate a disputed record.'
    : 'The listing appears against the company’s registration number, where suppliers, lenders '
      + 'and landlords who assess it can see it. If the company believes it is wrong, it may '
      + 'dispute it with us or directly with the bureau, quoting the listing reference above. A '
      + 'bureau must investigate a disputed record.'),
  h(2, 'The file is being prepared for legal action', { numbered: true }),
  p(who === 'individual'
    ? 'Your file is now being prepared for one of our attorneys to proceed against you to enforce '
      + 'the agreement. Once summons is issued, the legal costs and the sheriff’s fees are '
      + 'added to the {{balance}} you owe today, a judgment may be granted against your name, and '
      + 'it may be enforced by attachment of your property or of your salary.'
    : 'The file is now being prepared for one of our attorneys to proceed against the company, '
      + 'beginning with a demand in terms of Section 345 of the Companies Act, followed by an '
      + 'application to wind the company up, an application to hold directors who allowed reckless '
      + 'trading personally liable, and action against every surety personally.'),
  h(2, 'It is still cheaper to settle now', { numbered: true }),
  { kind: 'list', ordered: false, items: [
    [t('Pay in full. ', { bold: true }), t('Payment of {{balance}} settles the account and stops '
      + 'the legal steps. The record at the bureaus is then updated to show the account as settled.')],
    [t('Arrange payment. ', { bold: true }), t('Speak to {{collector_name}} and agree an amount and '
      + 'date. Once confirmed in writing, the file is held for as long as it is kept to.')],
    [t('Dispute it. ', { bold: true }), t('If there is any dispute regarding this matter, tell us '
      + 'in writing with the reasons, and we will investigate and give a written finding.')],
  ] },
  p([t('Settling does not remove the listing, but it does stop the costs growing and shows every '
    + 'future credit provider that the account was paid.', { size: 9 })]),
  ...howToPay(),
  ...signOff('Even at this stage we would rather agree something workable than litigate.'),
])
out['letter-listing-individual'] = listing('individual')
out['letter-listing-company'] = listing('company')

/* ------------------------------------------------- intended summons, day 49 */
const summons = (who) => doc([
  headerStrip(), ...addressee(who),
  h(1, who === 'individual'
    ? 'NOTICE OF INTENDED SUMMONS — YOUR FILE HAS BEEN HANDED TO OUR ATTORNEYS'
    : 'NOTICE OF INTENDED LEGAL PROCEEDINGS — THE FILE HAS BEEN HANDED TO OUR ATTORNEYS'),
  p((who === 'individual' ? 'Dear {{debtor_name}}' : 'Dear Sirs / Madams')
    + ' — we act on behalf of {{client_name}}, the creditor. Every step short of court has now '
    + 'been taken, and the file has been handed to one of our attorneys with instructions to '
    + (who === 'individual' ? 'issue summons.' : 'proceed against the company, its directors and its sureties.')),
  h(2, 'Where this matter stands', { numbered: true }),
  ...standing(INTEREST_GROWS),
  { kind: 'table', borders: 'rows', widths: [36, 64], rows: [
    row(cell([t('LISTED WITH THE BUREAUS', { bold: true })]), '{{listing_date}}'),
    row(cell([t('LISTING REFERENCE', { bold: true })]), '{{listing_reference}}'),
  ] },
  h(2, 'What the attorneys are instructed to do', { numbered: true }),
  { kind: 'table', borders: 'all', widths: [30, 70], rows: who === 'individual' ? [
    row(cell([t('Summons', { bold: true })]),
      'Issued and served on you by the sheriff at your home or your place of work.'),
    row(cell([t('Judgment', { bold: true })]),
      'May be granted for the full {{balance}}, plus interest, and recorded against your name.'),
    row(cell([t('Your possessions', { bold: true })]),
      'A warrant of execution allows the sheriff to attach and sell your movable or immovable property.'),
    row(cell([t('Your salary', { bold: true })]),
      'An emoluments attachment order requires your employer to deduct before you are paid.'),
    row(cell([t('Legal costs', { bold: true })]),
      'The attorney’s fees, the sheriff’s fees and the court costs are added to what you '
      + 'owe, and they are recoverable from you.'),
  ] : [
    row(cell([t('Statutory demand', { bold: true })]),
      'Served in terms of Section 345 of the Companies Act 61 of 1973. If it is not met within '
      + 'three weeks, the company is deemed unable to pay its debts.'),
    row(cell([t('Liquidation', { bold: true })]),
      'An application to the High Court to wind the company up. Control of its assets passes to a '
      + 'liquidator.'),
    row(cell([t('Directors held liable', { bold: true })]),
      'An order under Section 424 declaring every director who allowed reckless trading personally '
      + 'liable for the company’s debts.'),
    row(cell([t('Sureties sued', { bold: true })]),
      'Every surety is sued in their personal capacity and their personal assets may be attached.'),
    row(cell([t('Legal costs', { bold: true })]),
      'Added to what is owed and recoverable from the company.'),
  ] },
  h(2, 'There is still a short window', { numbered: true }),
  p(who === 'individual'
    ? 'If you pay {{balance}} into our trust account before summons is issued, the matter ends '
      + 'there, without court costs. If you cannot pay it all at once, call {{collector_name}} '
      + 'today on {{collector_phone}} and say what you can do. An arrangement confirmed in writing '
      + 'holds the file, but only if it is agreed before summons is issued.'
    : 'Payment of {{balance}} into our trust account, before the attorneys act, ends the matter '
      + 'without legal costs. Otherwise send {{collector_name}} a written proposal today on '
      + '{{collector_email}}, with amounts, dates and the company’s latest management '
      + 'accounts. An arrangement confirmed in writing holds the file, but only if it is agreed '
      + 'before proceedings begin.'),
  ...howToPay(),
  ...signOff('Even now we would rather resolve this than litigate.'),
])
out['letter-summons-individual'] = summons('individual')
out['letter-summons-company'] = summons('company')

/* ------------------------------------------------- the acknowledgements of debt
 * Their own module: nine pages each, with a consent to judgment annexed, and almost no block in
 * common with the eight notices above -- those are demands and this is an agreement somebody
 * signs. See aod.mjs. */
out['letter-aod-individual'] = aod('individual')
out['letter-aod-company'] = aod('company')

/* ------------------------------------------------- the affordability assessments
 * Their own module too, and for the opposite reason to the AoD's: these are the only two documents
 * in the library that ASK rather than say. Every money line is a merge field backed by a signing
 * blank, and the two totals work themselves out. See affordability.mjs. */
out['letter-affordability-individual'] = affordability('individual')
out['letter-affordability-company'] = affordability('company')

/* The section 129 was built and verified first. */
out['letter-s129-individual'] = JSON.parse(readFileSync(new URL('./s129.json', import.meta.url), 'utf8'))

writeFileSync(new URL('./letters.json', import.meta.url), JSON.stringify(out, null, 1))
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(34), v.blocks.length, 'blocks')
