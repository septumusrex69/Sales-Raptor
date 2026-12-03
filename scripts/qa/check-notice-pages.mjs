/**
 * EVERY NOTICE IN THE ONE FORMAT, ON THE PAGES IT SHOULD TAKE (Raptor · Handover 22, Stephan, 3 Dec).
 *
 *   "let's go through all of the letters and then we try to simplify and unify all of them."
 *
 * check-letters holds what each notice is made of. This holds what only the real PDF can show, drawn with a long
 * name, a long client and every field filled -- the worst a real account does to the length:
 *  - a demand is two pages and never three; a confirmation or an answer to an offer is one;
 *  - "How to pay" is never a heading at the foot of one page with the bank details at the top of the next. That
 *    happened on the deemed-undisputed notice, and the fix is in the layout (letterLayout: a heading asks for the
 *    paragraph that keeps with the block under it, and a kept-together table's first unit is all of it), so it is
 *    held here on the page text rather than on the code.
 *
 * Run: node --import ./scripts/qa/tsresolve.mjs scripts/qa/check-notice-pages.mjs
 */
import { readFileSync } from 'node:fs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { letterToPdf } from '../../src/lib/letterPdf.ts'
import { planLetter } from '../../src/lib/letterLayout.ts'
import { A4_LETTERHEAD } from '../../src/lib/letterDocument.ts'

let pass = 0
const failures = []
const ok = (name, cond) => { if (cond) pass += 1; else failures.push(name) }

const letters = JSON.parse(readFileSync('scripts/letters/letters.json', 'utf8'))
/* Invented, like every fixture here -- and long on purpose. */
const values = {
  today: '3 December 2026', case_number: 'LFT0001', account_number: 'ACC-778',
  debtor_name: 'Johannes Petrus Hendrik van der Westhuizen-Bezuidenhout', debtor_id_masked: '*******123456',
  debtor_reg_no: '2019/123456/07', client_name: 'Lord Farquad Test Holdings (Pty) Ltd t/a Farquad Finance',
  balance: 'R 12 450.00', respond_by: '17 December 2026', handover_date: '2 December 2026', paid_to_date: 'R 0.00',
  position_as_at: '3 December 2026', collector_name: 'Test Collector', collector_phone: '012 000 0000',
  collector_email: 'collector@example.co.za', firm_bank_name: 'Example Bank', firm_bank_holder: 'BF Trust Account',
  firm_bank_branch: '123456', firm_bank_account: '1111111111', firm_email: 'info@example.co.za', firm_phone: '012 000 0000',
  signatory_name: 'Signatory Name', signatory_title: 'Director', firm_name: 'Bredell Ferreira',
  listing_date: '25 January 2027', bureaus_listed: 'TransUnion, Experian, XDS, Compuscan', listing_reference: 'BF-LST-000123',
  settlement_amount: 'R 8 000.00', settlement_expiry: '31 December 2026', ptp_amount: 'R 1 500.00', ptp_date: '30 November 2026',
  dispute_alleged_date: '10 November 2026',
}
/* Helvetica, the face the format prints in (letterPdf's standard faces), so the plan read here is the plan drawn. */
const faces = await PDFDocument.create()
const regular = await faces.embedFont(StandardFonts.Helvetica)
const boldFace = await faces.embedFont(StandardFonts.HelveticaBold)
const measure = (text, sizePt, bold) => (bold ? boldFace : regular).widthOfTextAtSize(text, sizePt) / (72 / 25.4)
const letterhead = { bytes: new Uint8Array(readFileSync('public/letters/demand/letterhead.jpg')), type: 'jpg' }

const ONE_PAGE = (k) => /^letter-(paid-up|settlement)-/.test(k)
const notices = Object.keys(letters).filter((k) => !/aod|affordability/.test(k))
ok('all twenty-three notices are here to be measured', notices.length === 23)

for (const key of notices) {
  const doc = letters[key]
  const pdf = await PDFDocument.load(await letterToPdf({ doc, page: A4_LETTERHEAD, values, filled: true, letterhead }))
  const want = ONE_PAGE(key) ? 1 : 2
  ok(`${key}: draws on ${want} page${want === 1 ? '' : 's'} at its longest (${pdf.getPageCount()})`, pdf.getPageCount() === want)

  /* Where the heading and the bank details landed, read off the plan the PDF is drawn from. */
  const plan = planLetter(doc, A4_LETTERHEAD, { measure, filled: true, values })
  /* The plan draws a word at a time, so a page is read as its words in order. */
  const pages = plan.pages.map((p) => p.ops.filter((o) => o.op === 'text').map((o) => o.text).join(' '))
  const pageOf = (re) => pages.findIndex((t) => re.test(t))
  const heading = pageOf(/\d\. How to pay /)
  /* The confirmations ask for no money, and the letter of demand words its own payment section (check-letter-demand). */
  if ((ONE_PAGE(key) && heading < 0) || key === 'letter-demand-company') continue
  ok(`${key}: "How to pay" is on the page its bank details are on`,
    heading >= 0 && heading === pageOf(/ BANK /) && heading === pageOf(/Pay only into our legal practitioner trust account\./))
}

console.log(`\ncheck-notice-pages: ${pass} passed, ${failures.length} failed`)
for (const f of failures) console.log(`  ✗ ${f}`)
process.exit(failures.length ? 1 : 0)
