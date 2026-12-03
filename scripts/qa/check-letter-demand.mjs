/**
 * THE LETTER OF DEMAND BUILDER'S RULES (S13 · Raptor · Handover 16, Ryno, 3 Nov) -- src/lib/letterOfDemand.ts,
 * and the server's "send from the central mailbox".
 *
 * AND ONE LETTER, MADE IN TWO PLACES (Raptor · Handover 22, Stephan, 3 Dec: "they should look exactly the same
 * and have the same format and everything"; he chose the identical letter): the builder's letter and the one the
 * collections workflow attaches (scripts/letters/letters.json) are both letterFormat.ts's demandLetter(), and
 * differ only in where the debtor pays.
 *
 * Held here: the balance as typed; what is missing before a download and before a send; what an account fills
 * in and what it leaves alone; clients ranked as you type; and who may send from the firm's central mailbox, on
 * the screen and on the server alike.
 *
 * Run: node --import ./scripts/qa/tsresolve.mjs scripts/qa/check-letter-demand.mjs
 */
import { readFileSync } from 'node:fs'

const L = await import('../../src/lib/letterOfDemand.ts')
const F = await import('../../src/lib/letterFormat.ts')
const { planLetter } = await import('../../src/lib/letterLayout.ts')
const { A4_LETTERHEAD } = await import('../../src/lib/letterDocument.ts')

let pass = 0
const failures = []
const check = (name, got, want) => {
  const g = JSON.stringify(got); const w = JSON.stringify(want)
  if (g === w) pass += 1
  else failures.push(`${name}\n      expected ${w}\n      got      ${g}`)
}
const ok = (name, v) => check(name, !!v, true)

const TODAY = new Date('2026-11-03T08:00:00+02:00')
const full = (o = {}) => ({
  ...L.freshLetter(TODAY), debtor: 'Karoo Haulage', client: 'Sample Client', ref: 'KAROO', amount: 'R106,000.00', ...o,
})

/* ------------------------------------------- money and dates ------------------------------------------- */
check('amounts are read however they are typed', ['R106,000.00', '106000', '  R 1 234.50 ', '', 'abc', '-'].map(L.parseAmount), [106000, 106000, 1234.5, null, null, null])
check('...and written as Ryno wrote them', L.formatAmount(106000), 'R106,000.00')
check('the balance is what is typed, or nothing', [L.amountDue({ amount: 'R200' }), L.amountDue({ amount: '' })], [200, null])
check('the date is the firm\'s, as the letter prints it', L.letterDate(new Date('2026-11-02T23:30:00Z')), '3 November 2026')
check('a new letter is dated today and due seven days on', [L.freshLetter(TODAY).date, L.freshLetter(TODAY).deadline], ['3 November 2026', '10 November 2026'])

/* ------------------------------------------- what is missing ------------------------------------------- */
check('a complete letter is missing nothing', L.missingFor(full()), [])
check('a blank letter is missing what only a person can say, in the form\'s words', L.missingFor(L.freshLetter(TODAY)),
  ['Debtor', 'Client', 'Payment reference', 'Outstanding balance'])
check('nothing goes to a debtor with a gap in it', L.sendBlockers(full({ deadline: ' ' })), ['Payment deadline'])
check('the file is named for the debtor and the date, safely', L.fileName({ debtor: 'A/B: "C"', date: '3 November 2026' }), 'Letter of Demand - AB C - 3 November 2026.pdf')
ok('the covering email says for whom, how much and by when', /on behalf of Sample Client, for R106,000\.00\. Payment is due by 10 November 2026\./.test(L.coveringEmail(full()).body))

/* ------------------------------------------- from an account ------------------------------------------- */
{
  const d = { id: 'a1', companyId: 'c1', accountNumber: 'SCL/00042', clientReference: 'INV-7781', debtorFirstName: null, debtorSurname: 'Karoo Haulage (Pty) Ltd',
    debtorKind: 'company', capitalHandedOver: 106000, balance: 112450.5 }
  const before = full({ amount: 'R1', deadline: '1 December 2026' })
  const after = L.fillFromAccount(before, d)
  check('an account fills the debtor, the reference and the link', [after.debtor, after.ref, after.accountId], ['Karoo Haulage (Pty) Ltd', 'SCL/00042', 'a1'])
  check('...and the balance Raptor worked out, over anything typed', after.amount, 'R112,450.50')
  check('...and leaves the client, the date and the deadline alone', [after.client, after.date, after.deadline], ['Sample Client', '3 November 2026', '1 December 2026'])
  check('no balance worked out yet: the capital handed over', L.fillFromAccount(before, { ...d, balance: null }).amount, 'R106,000.00')
  check('...and neither: what was typed stays', L.fillFromAccount(before, { ...d, balance: null, capitalHandedOver: null }).amount, 'R1')
  check('a person\'s name is first name and surname', L.debtorDisplayName({ debtorFirstName: 'Piet', debtorSurname: 'Smit', accountNumber: 'X' }), 'Piet Smit')
  check('a reference matches the account number or the client\'s reference exactly', [L.matchesReference(d, ' scl/00042 '), L.matchesReference(d, 'INV-7781'), L.matchesReference(d, 'SCL'), L.matchesReference(d, '')], [true, true, false, false])
}

/* ------------------------------------------- clients as you type ------------------------------------------- */
{
  const all = [{ name: 'Northbank Properties', code: 'NBP' }, { name: 'Bank of Nort', code: null }, { name: 'Karoo North', code: 'EN' }, { name: 'Sample Client', code: 'SCL' }]
  check('a name starting with it first, then a word starting with it, then anywhere', L.rankClients(all, 'nort').map((c) => c.name), ['Northbank Properties', 'Bank of Nort', 'Karoo North'])
  check('...the code counts', L.rankClients(all, 'scl').map((c) => c.name), ['Sample Client'])
  check('...nothing typed, nothing offered', L.rankClients(all, '  '), [])
}

/* ------------------------------------------- who sends from the central mailbox ------------------------------------------- */
check('the central mailbox: an Administrator and the client liaisons, nobody else',
  ['Administrator', 'Liaison', 'Liaison Manager', 'Agent', 'Sales Representative', 'Sales Manager', null].map(L.maySendFromCentral),
  [true, true, true, false, false, false, false])
{
  const src = readFileSync(new URL('../../api/_lib/email/send.ts', import.meta.url), 'utf8')
  const central = readFileSync(new URL('../../api/_lib/centralMailbox.ts', import.meta.url), 'utf8')
  ok('the server asks the same rule before it sends as the central mailbox', /if \(!maySendFromCentral\(\(me as \{ role\?: string \} \| null\)\?\.role\)\) \{\s*return \{ error:/.test(central))
  ok('...sends as the central mailbox only when asked', /if \(mailbox === 'central'\) \{\s*const central = await centralMailboxFor\(admin, caller\.id\)/.test(src))
  ok('...and files the Sent copy under the mailbox it went from', /user_id: senderId, folder: copy\.folder/.test(src))
  const status = readFileSync(new URL('../../api/_lib/email/status.ts', import.meta.url), 'utf8')
  ok('the status check names the central mailbox only to those who may use it', /req\.query\.mailbox === 'central'\) \{\s*const central = await centralMailboxFor\(admin, caller\.id\)/.test(status))
}

/* ------------------------------------------- one letter, made in two places ------------------------------------------- */
{
  const letters = JSON.parse(readFileSync(new URL('../letters/letters.json', import.meta.url), 'utf8'))
  const auto = letters['letter-demand-company']
  const built = L.demandDocument(full(), { signatoryName: 'Stephan Ferreira', signatoryTitle: 'Head of Legal' })
  const kinds = (d) => d.blocks.map((b) => (b.kind === 'heading' ? `h${b.level}` : b.kind))
  /* All but the workflow's last line, "Delivery: Email with SMS notification": the builder's letter may be downloaded
     and handed over, so it does not say how it went. */
  check('the builder\'s letter is the workflow\'s, block for block', kinds(built), kinds(auto).slice(0, -1))
  ok('...the workflow\'s ending on how it was delivered', /^Delivery: Email with SMS notification/.test(auto.blocks.at(-1).spans[0].text))
  check('...in the same type, with the same foot', [built.defaults, /\| Page \{\{page\}\}$/.test(built.runningFoot)], [auto.defaults, /\| Page \{\{page\}\}$/.test(auto.runningFoot)])
  check('...set in the firm\'s simplified format', auto.defaults, F.FORMAT_DEFAULTS)
  const headings = (d) => d.blocks.filter((b) => b.kind === 'heading').map((b) => [b.spans[0].text, b.spans[0].size, !!b.numbered])
  check('the four sections under the one title, on both', [headings(auto), headings(built)], Array(2).fill([
    ['LETTER OF DEMAND', F.TITLE_PT, false], ['Outstanding debt and demand', F.SECTION_PT, true], ['How to resolve this matter', F.SECTION_PT, true],
    ['Consequences of non-payment', F.SECTION_PT, true], ['Payment instructions', F.SECTION_PT, true],
  ]))
  const tile = (d) => { const t = d.blocks.find((b) => b.kind === 'table'); return [t.widths, t.rows[0][0].fill, t.rows[0][1].fill ?? null, t.rows[0][0].spans.map((x) => x.size), t.rows[0][0].spans[0].text.trim(), t.rows[0][2].spans[0].text.trim()] }
  check('the amount and the deadline in two shaded tiles, on both', [tile(auto), tile(built)], Array(2).fill([[49, 2, 49], F.TILE_FILL, null, [8, 16], 'OUTSTANDING BALANCE', 'PAYMENT DEADLINE']))
  ok('no boxed grid and no rule to sign on, on either', [auto, built].every((d) => !d.blocks.some((b) => b.kind === 'signature' || (b.kind === 'table' && b.borders === 'all'))))
  /* THE WORDS ARE THE SAME WORDS: every block the two do not fill differently is identical. */
  const same = (i) => JSON.stringify(auto.blocks[i]) === JSON.stringify(built.blocks[i])
  const fixed = auto.blocks.map((b, i) => [b, i]).filter(([b, i]) => i < built.blocks.length && !JSON.stringify(b).includes('{{')).map(([, i]) => i)
  /* ...bar the two the caller words: the interest the agreement provides for, and where to pay. */
  check('every sentence that carries no detail is word for word the same, bar the interest and where to pay',
    [fixed.length >= 12, fixed.filter((i) => !same(i)).map((i) => auto.blocks[i].spans?.[0]?.text?.slice(0, 40) ?? auto.blocks[i].kind)],
    [true, ['The outstanding balance is due and payab', 'Pay only into our designated trust accou']])
  const text = L.documentText(built)
  ok('the builder\'s letter says what the form says', ['The Directors / Karoo Haulage', 'Sample Client', 'R106,000.00', '10 November 2026', 'Our reference: KAROO', 'Quote KAROO in all correspondence'].every((x) => text.includes(x)))
  ok('...signed by Settings\' signatory, as the workflow\'s is', /Stephan Ferreira\nHead of Legal \| Bredell Ferreira\nDuly authorised agent of Sample Client/.test(text))
  ok('...and by the firm where Settings names nobody', /Bredell Ferreira\nDuly authorised agent of Sample Client/.test(L.documentText(L.demandDocument(full()))))
  ok('a gap prints in [brackets]', /Our reference: \[Reference\]/.test(L.documentText(L.demandDocument(full({ ref: '' })))) && /\[Amount\]/.test(L.documentText(L.demandDocument(full({ amount: '' })))))
  /* WHERE THE DEBTOR PAYS is the one difference (Stephan, 3 Dec): the trust account on Raptor's own, the client on a letter written as a service. */
  const autoText = L.documentText(auto)
  ok('the workflow\'s letter is paid into the trust account', /Pay only into our designated trust account/.test(autoText) && /\{\{firm_bank_account\}\}/.test(autoText))
  ok('the builder\'s is paid to the client, and names no account of the firm\'s', /Pay directly into the creditor’s bank account/.test(text) && /Pay to · Sample Client/.test(text) && !/trust account|Branch code|Account number/.test(text))
  ok('...and claims no interest rate or handover history nobody typed', !/2% per month|handed over|Paid since/.test(text))
  /* A ruler of the check's own (check-letter-pdf): every character the same width, a little wider than Helvetica runs. */
  const measure = (t, size) => t.length * size * 0.19
  const pagesOf = (doc) => planLetter(doc, A4_LETTERHEAD, { measure, filled: false, values: {} }).pages.length
  check('two pages each, as the specimen is', [pagesOf(auto), pagesOf(built)], [2, 2])
  const page = readFileSync(new URL('../../src/pages/letters/LetterOfDemandPage.tsx', import.meta.url), 'utf8')
  ok('the builder draws its PDF with the collections notices\' renderer, from that document', /letterPdfBytes\(\{ doc, scope: 'collections', values: \{\}, filled: false, letterhead \}\)/.test(page) && /demandDocument\(s, firm\)/.test(page))
  ok('...on the letterhead the builder carries where Settings has none', readFileSync(new URL('../../public/letters/demand/letterhead.jpg', import.meta.url)).subarray(0, 2).toString('hex') === 'ffd8' && /url: '\/letters\/demand\/letterhead\.jpg'/.test(page))
  const build = readFileSync(new URL('../letters/build.mjs', import.meta.url), 'utf8')
  const lib = readFileSync(new URL('../../src/lib/letterOfDemand.ts', import.meta.url), 'utf8')
  ok('both are the one function', /out\['letter-demand-company'\] = F\.demandLetter\(\{/.test(build) && /return demandLetter\(\{/.test(lib))
}

console.log(`\ncheck-letter-demand: ${pass} passed, ${failures.length} failed`)
for (const f of failures) console.log(`  ✗ ${f}`)
process.exit(failures.length ? 1 : 0)
