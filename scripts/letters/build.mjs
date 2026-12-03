import { writeFileSync, readFileSync } from 'node:fs'
import { aod } from './aod.mjs'
import { affordability } from './affordability.mjs'
import * as F from '../../src/lib/letterFormat.ts'
import * as N from './notices.mjs'

const out = {}

/* ------------------------------------------------- letter of demand (company), day 1 */
/*
 * IN THE FIRM'S FORMAT (Raptor · Handover 22, Stephan, 3 Dec, with the specimen "Letter of Demand Refined"):
 * "currently it's just a little bit too busy. Let's simplify things." Two pages where there were three, and
 * the wording is the specimen's. The pieces are src/lib/letterFormat.ts, which the builder under Clients
 * draws with too -- "they should look exactly the same". The other notices keep the old blocks until the
 * firm has looked at each ("we're going to look at the rest of the letters"). The letter itself is
 * F.demandLetter: one function, so the builder's cannot differ from this one.
 */
out['letter-demand-company'] = F.demandLetter({
  date: '{{today}}', reference: '{{case_number}}', account: '{{account_number}}',
  debtor: '{{debtor_name}}', delivery: 'By email, with notification by SMS',
  client: '{{client_name}}', balance: '{{balance}}', deadline: '{{respond_by}}',
  facts: [
    { label: 'Account handed over', value: '{{handover_date}}' },
    { label: 'Paid since handover', value: '{{paid_to_date}}' },
  ],
  interest: 'Interest accrues at 2% per month in terms of the agreement until payment in full. A settlement '
    + 'figure for the intended payment date is available on request.',
  payment: {
    intro: 'Pay only into our designated trust account. Payments are verified on the day received.',
    rows: [
      { label: 'Bank / account name', value: '{{firm_bank_name}} / {{firm_bank_holder}}' },
      { label: 'Branch code', value: '{{firm_bank_branch}}' },
      { label: 'Account number', value: '{{firm_bank_account}}' },
      { label: 'Payment reference', value: '{{case_number}}', strong: true },
      { label: 'Proof of payment', value: '{{firm_email}} (on the day of payment)' },
    ],
  },
  contact: '{{collector_name}} | {{firm_phone}} | {{collector_email}}',
  signatory: { name: '{{signatory_name}}', role: '{{signatory_title}} | {{firm_name}}' },
  deliveryNote: 'Delivery: Email with SMS notification. Proof of sending is retained on file.',
})

/* ------------------------------------------------- every other notice
 * In the one format since Raptor H22 (Stephan, 3 Dec: "go through all of the letters and then we try to simplify
 * and unify all of them"). See notices.mjs. */
for (const who of ['individual', 'company']) {
  out[`letter-final-notice-${who}`] = N.finalNotice(who)
  out[`letter-paid-up-${who}`] = N.paidUp(who)
  out[`letter-settlement-${who}`] = N.settled(who)
  for (const answer of ['accepted', 'countered', 'declined']) out[`letter-settlement-${answer}-${who}`] = N.settlementAnswer(who, answer)
  out[`letter-listing-${who}`] = N.listing(who)
  out[`letter-summons-${who}`] = N.summons(who)
  out[`letter-ptp-default-${who}`] = N.ptpDefault(who)
  out[`letter-dispute-undisputed-${who}`] = N.deemedUndisputed(who)
}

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

/* The section 129 was built and verified first (s129.json, kept as the record of what it said). Since Raptor H22
   it is drawn in the simplified format from letterFormat.ts, word for word in its law, with a company version
   beside it as the other notices have. */
out['letter-s129-individual'] = F.section129Letter('individual')
out['letter-s129-company'] = F.section129Letter('company')

writeFileSync(new URL('./letters.json', import.meta.url), JSON.stringify(out, null, 1))
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(34), v.blocks.length, 'blocks')
