/**
 * THE SECTION 129 ON TWO PAGES, AND THE SUMMARY OF ACCOUNT WITH IT (Raptor · Handover 22, Stephan, 3 Dec).
 *
 *   "put that in a sentence rather than have like a little table thing ... let's try to put it in 2 pages"
 *   then: "in the what happens if you do not respond, put that in the column format and just do something else
 *   with the how to pay, like put it in a little block ... when you send out a section 129 ... the summary of account."
 *
 * So: the rights are ONE paragraph; the consequences are the column table; how to pay is one shaded block; and both
 * notices draw on TWO pages in the real PDF -- measured with a long name, an identity / registration number and a long
 * client name, which is the worst a real account does to the length. Then the runner: a covering email that asks for
 * the summary carries it BESIDE the notice, never instead of it, and never with blank fields on it.
 *
 * Run: node --import ./scripts/qa/tsresolve.mjs scripts/qa/check-s129-layout.mjs
 */
import { readFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import { letterToPdf } from '../../src/lib/letterPdf.ts'
import { A4_LETTERHEAD } from '../../src/lib/letterDocument.ts'

let pass = 0
const failures = []
const ok = (name, cond) => { if (cond) pass += 1; else failures.push(name) }
const stripped = (f) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const letters = JSON.parse(readFileSync('scripts/letters/letters.json', 'utf8'))
/* Invented, like every fixture here -- and long on purpose. */
const values = {
  today: '3 December 2026', case_number: 'LFT0001', account_number: 'ACC-778',
  debtor_name: 'Johannes Petrus Hendrik van der Westhuizen-Bezuidenhout', debtor_id_masked: '*******123456',
  debtor_reg_no: '2019/123456/07', client_name: 'Lord Farquad Test Holdings (Pty) Ltd t/a Farquad Finance',
  balance: 'R 12 450.00', respond_by: '17 December 2026', handover_date: '2 December 2026', paid_to_date: 'R 0.00',
  position_as_at: '3 December 2026', collector_name: 'Test Collector', collector_phone: '012 000 0000',
  collector_email: 'collector@example.co.za', firm_bank_name: 'Example Bank', firm_bank_holder: 'BF Trust Account',
  firm_bank_branch: '123456', firm_bank_account: '1111111111', firm_email: 'info@example.co.za',
  signatory_name: 'Signatory Name', signatory_title: 'Director', firm_name: 'Bredell Ferreira',
}
const letterhead = { bytes: new Uint8Array(readFileSync('public/letters/demand/letterhead.jpg')), type: 'jpg' }

for (const key of ['letter-s129-individual', 'letter-s129-company']) {
  const doc = letters[key]
  const json = JSON.stringify(doc)
  ok(`${key}: the rights are one paragraph, the bodies named in it`,
    /a debt counsellor registered with the National Credit Regulator \(0860 627 627/.test(json)
    && !/"Ombud with jurisdiction"/.test(json))
  ok(`${key}: ...with the ten business days in the same paragraph`, /National Consumer Tribunal, so that[^"]*10 \(ten\) business days/.test(json))
  ok(`${key}: what happens if they do not respond is in columns`, /"Credit bureau listing"/.test(json) && /"Summons"/.test(json))
  ok(`${key}: how to pay is one shaded block of the trust account`,
    /"BRANCH CODE\\n"/.test(json) && /"PAYMENT REFERENCE\\n"/.test(json) && !/"Proof of payment"/.test(json))
  ok(`${key}: ...still saying to pay nowhere else, and where proof goes`, /Do not pay any other account\. Email proof of payment to \{\{firm_email\}\}/.test(json))
  ok(`${key}: no forced page break`, !doc.blocks.some((b) => b.kind === 'pagebreak'))
  const pdf = await PDFDocument.load(await letterToPdf({ doc, page: A4_LETTERHEAD, values, filled: true, letterhead }))
  ok(`${key}: draws on two pages, at its longest (${pdf.getPageCount()})`, pdf.getPageCount() === 2)
}

/* ---------- the summary of account, beside the notice ---------- */

const step = stripped('api/_lib/workflow/step.ts')
ok('the runner reads the summary flag off the template', /attaches_statement, attaches_summary, seed_key'/.test(step))
const at = step.indexOf('if (chosen?.attaches_summary)')
ok('a template that asks for it gets the summary', at > 0)
const block = at > 0 ? step.slice(at, at + 1200) : ''
ok('...built by the one summary builder, from the notice\'s own position', /summaryOfAccount\(\{\s*breakdown: buildStatement\(balanceInput\)\.breakdown/.test(block))
ok('...ADDED to the files, after the notice', /files\.push\(\{\s*filename: letterFilename\('Summary of account'/.test(block)
  && step.indexOf("letterFilename(plan.template.attachment.key") < at)
ok('...only where every field on it is filled', /const gaps = unfilledFields\(summary,[\s\S]{0,80}if \(gaps\.length === 0\)/.test(block))
ok('...and left off -- not the notice held -- where one is not, with the account told', /summaryLeftOff = gaps/.test(block)
  && /The summary of account was left off/.test(step))

const schema = readFileSync('supabase/schema.sql', 'utf8')
ok('the column is in the schema, email only', /add column if not exists attaches_summary boolean not null default false/.test(schema)
  && /check \(attaches_summary = false or kind = 'email'\)/.test(schema))
ok('both section 129 covering emails ask for it',
  /set attaches_summary = true\s+where seed_key in \('email-s129-cover-individual', 'email-s129-cover-company'\)/.test(schema))

console.log(`\ncheck-s129-layout: ${pass} passed, ${failures.length} failed`)
for (const f of failures) console.log(`  ✗ ${f}`)
process.exit(failures.length ? 1 : 0)
