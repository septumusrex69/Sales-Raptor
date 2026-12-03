/**
 * INCOME AND DRAWINGS, IN A REAL BROWSER.
 *
 * check-business-income holds the SQL and the predicates. What only a browser sees: that an
 * Administrator -- who has everything else -- is NOT shown Income ("not even for an administrator"),
 * that the address alone does not open it, that it appears once the tick is granted and its parts add
 * to its total on the page, and that Drawings sends draw_from_trust what was typed and refuses in the
 * box what the database would refuse.
 *
 * Run: node scripts/qa/e2e/business-income.mjs
 */
import { OUT, PORT, chromium, makeRunner, signedInPage, startServer, stopServer } from './harness.mjs'
import { PROFILE } from './fixtures.mjs'

const t = makeRunner('business-income')
const ADMIN = { ...PROFILE, name: 'Stephan', role: 'Administrator', team_id: null }
const OWNER = { ...ADMIN, grants: ['business.income'] }

const INCOME = [
  { company_id: 'c1', company_name: 'Kestrel Insurance', interest: 0, costs: 115, commission: 177,
    commission_vat: 26.55, credit_taken: 7, charges_raised: 115, bank_interest: 0, other: 3, total: 443.55 },
  { company_id: 'c2', company_name: 'Rinda Roo', interest: 10, costs: 0, commission: 0,
    commission_vat: 0, credit_taken: 0, charges_raised: 0, bank_interest: 0, other: 0, total: 10 },
  { company_id: null, company_name: null, interest: 0, costs: 0, commission: 0,
    commission_vat: 0, credit_taken: 0, charges_raised: 0, bank_interest: 12.34, other: 0, total: 12.34 },
]
/* Staging's months, 13 Oct (check-income-trend holds the arithmetic): an empty April first, to be dropped. */
const MONTHS = [
  { month: '2026-04-01', interest: 0, costs: 0, commission: 0, commission_vat: 0, credit_taken: 0, charges_raised: 0, bank_interest: 0, other: 0, total: 0, collected: 0 },
  { month: '2026-06-01', interest: 4147.49, costs: 4445.27, commission: 2798.72, commission_vat: 419.81, credit_taken: 0, charges_raised: 0, bank_interest: 0, other: 356.25, total: 12167.54, collected: 24100 },
  { month: '2026-07-01', interest: 4809.13, costs: 5684.60, commission: 4296.95, commission_vat: 644.56, credit_taken: 0, charges_raised: 1871.12, bank_interest: 42.18, other: 0, total: 17348.54, collected: 36450 },
  { month: '2026-08-01', interest: 2874.74, costs: 4510.63, commission: 4561.53, commission_vat: 684.25, credit_taken: 0, charges_raised: 136.88, bank_interest: 47.65, other: 748.12, total: 13563.80, collected: 27750 },
  { month: '2026-09-01', interest: 3160.04, costs: 2959.69, commission: 4655.17, commission_vat: 698.31, credit_taken: 0, charges_raised: 0, bank_interest: 38.40, other: 0, total: 11511.61, collected: 27750 },
]
let monthsAsked = []
const MONTH = [{ earned: 338.55, drawn: 20, still_in_trust: 358.55, invoiced: 115, invoices_paid: 0,
  owed_by_clients: 115, expenses: 0, expenses_vat: 0, made: 453.55 }]

/* The trust account's interest and charges (10 Oct): staging's R12.34 interest and two R57.50 charges. */
let BANK = { interest: 12.34, charges: 115, repaid: 0, interest_to_date: 12.34, charges_to_date: 115,
  repaid_to_date: 0, firm_held: 358.55 }

let sent = []
let expenses = []
function handlers(me) {
  return [
    [(u) => /\/rest\/v1\/profiles/.test(u), () => ({ body: [me] })],
    /* BEFORE business_income, whose pattern also matches this one. */
    [(u) => /\/rpc\/business_income_months/.test(u), (u, req) => { monthsAsked.push(req.postDataJSON()); return { body: MONTHS } }],
    /* S21: our share of collections, client by client (invented). */
    [(u) => /\/rpc\/collections_share/.test(u), () => ({ body: [
      { company_id: 'c1', company_name: 'Kestrel Insurance', collected: 20000, ours: 8000, vat: 600 },
      { company_id: 'c2', company_name: 'Rinda Roo', collected: 7750, ours: 2000, vat: 98.31 },
    ] })],
    [(u) => /\/rpc\/business_income/.test(u), () => ({ body: INCOME })],
    [(u) => /\/rpc\/business_month/.test(u), () => ({ body: MONTH })],
    [(u) => /\/rpc\/trust_bank_costs/.test(u), () => ({ body: [BANK] })],
    [(u) => /\/rpc\/business_drawings/.test(u), () => ({
      body: [{ id: 'd1', entry_at: '2026-10-07T08:00:00Z', amount: 20, reference: 'EFT 0042', drawn_by: 'Stephan' }],
    })],
    /* R100 of the firm's R458.55 waits on a client's payover (the firm, 10 Oct). */
    [(u) => /\/rpc\/firm_trust_split/.test(u), () => ({ body: [{ held: 458.55, drawable: 358.55, waiting: 100 }] })],
    [(u) => /\/rpc\/draw_from_trust/.test(u), (u, req) => { sent.push(req.postDataJSON()); return { body: 'x' } }],
    [(u) => /\/rest\/v1\/business_expenses/.test(u), (u, req) => {
      if (req.method() === 'POST') expenses.push(req.postDataJSON())
      return { body: [] }
    }],
    [(u) => /\/rest\/v1\//.test(u), () => ({ body: [] })],
    [(u) => /\/rpc\//.test(u), () => ({ body: [] })],
  ]
}
async function open(browser, me, path) {
  const { context, page } = await signedInPage(browser, me, handlers(me), [])
  await page.goto(`http://127.0.0.1:${PORT}${path}`, { waitUntil: 'domcontentloaded' })
  return { context, page }
}

const server = await startServer()
const browser = await chromium.launch()
try {
  /* ---------------- an Administrator, without the tick ---------------- */
  {
    const { context, page } = await open(browser, ADMIN, '/business/income')
    /* THE ADDRESS ALONE DOES NOT OPEN IT: back to the overview. */
    await page.waitForURL((u) => u.pathname === '/business', { timeout: 20000 })
    t.ok('an Administrator typing the address is sent back to the overview', true)
    await page.getByRole('link', { name: 'Drawings' }).first().waitFor({ timeout: 20000 })
    t.check('...and is not shown Income in the rail', await page.getByRole('link', { name: 'Income' }).count(), 0)

    await page.getByRole('link', { name: 'Drawings' }).first().click()
    await page.getByTestId('held-for-firm').waitFor({ timeout: 20000 })
    /* The figure draws R 0.00 first and the drawable amount once firm_trust_split answers: wait for it,
       or the assertion below races the request (Playwright's locators race React). */
    await page.getByTestId('held-for-firm').filter({ hasText: /358/ }).waitFor({ timeout: 10000 }).catch(() => {})
    t.ok('Drawings says what the firm may draw', /358[\s,.]55|358.55/.test(await page.getByTestId('held-for-firm').innerText()))
    t.ok('...of what is earned, and what waits until its clients are paid',
      /458[\s,.]55/.test(await page.getByTestId('firm-held-total').innerText()) && /100[.,]00 waits until the clients/.test(await page.getByTestId('firm-held-total').innerText()))
    t.ok('...and lists the month\'s drawings', await page.getByText('EFT 0042').first().isVisible())

    await page.getByRole('button', { name: 'Draw to the business account' }).click()
    const go = page.getByRole('button', { name: 'Record the drawing' })
    await page.getByLabel('Amount').fill('400')
    await page.getByLabel(/Which transfer this is/).fill('BF-OCT-01')
    /* MORE THAN IS EARNED IS SOMEBODY ELSE'S MONEY, and the box says so before the database has to. */
    t.ok('more than the firm may draw now is refused in the box', await go.isDisabled())
    t.ok('...and says why', await page.getByText(/somebody else’s money/).first().isVisible())
    await page.getByLabel('Amount').fill('300')
    await go.click()
    await page.waitForTimeout(400)
    t.check('a drawing calls draw_from_trust once', sent.length, 1)
    t.check('...with the amount', sent[0]?.p_amount, 300)
    t.check('...and the transfer it names', sent[0]?.p_reference, 'BF-OCT-01')
    await t.shot(page, 'business-drawings')
    await context.close()
  }

  /* ---------------- the trust tick taken away: no button ---------------- */
  {
    const { context, page } = await open(browser, { ...ADMIN, revokes: ['finance.view'] }, '/business/drawings')
    await page.getByTestId('held-for-firm').waitFor({ timeout: 20000 })
    t.check('without the trust tick there is no button to draw',
      await page.getByRole('button', { name: 'Draw to the business account' }).count(), 0)
    t.ok('...and the page says what is missing', await page.getByText(/needs the trust account tick/).first().isVisible())
    await context.close()
  }

  /* ---------------- given the tick ---------------- */
  {
    const { context, page } = await open(browser, OWNER, '/business/income')
    await page.getByTestId('income-total').waitFor({ timeout: 20000 })
    t.ok('with business.income the rail lists Income', await page.getByRole('link', { name: 'Income' }).first().isVisible())
    t.ok('...and the month totals the clients', /465[\s,.]89|465.89/.test(await page.getByTestId('income-total').innerText()))
    t.ok('...with the bank\'s interest on its own line', await page.getByText('Bank interest on the trust account').first().isVisible())
    t.ok('...naming each client', await page.getByText('Kestrel Insurance').first().isVisible())
    t.ok('...and says VAT on commission is not kept', await page.getByText('Collected for SARS, not kept').first().isVisible())

    /* THE TREND (S7): four lines and the share of collections, each a real chart, not an empty frame. */
    await page.getByTestId('trend-earned').locator('.recharts-line-curve').first().waitFor({ timeout: 15000 })
    const drawn = []
    for (const id of ['trend-interest', 'trend-fees', 'trend-commission', 'trend-earned', 'trend-ratio']) {
      drawn.push(await page.getByTestId(id).locator('.recharts-line-curve').count())
    }
    t.check('interest, fees, commission, total earned and the share each draw a line', JSON.stringify(drawn), '[1,1,1,1,1]')
    t.ok('...and collected draws bars', await page.getByTestId('trend-collected').locator('.recharts-bar-rectangle').count() >= 4)
    const plainText = async (id) => (await page.getByTestId(id).innerText()).split(String.fromCharCode(0xa0)).join(' ')
    t.ok('total earned leads with the last month, less commission VAT', /R 10 813\.30/.test(await plainText('trend-earned')))
    t.ok('...and the share reads 39.0% for it', /39\.0%/.test(await plainText('trend-ratio')))
    t.ok('the overall share is said in words', /52 144\.56 on R 116 050\.00 collected: 44\.9%/.test((await page.getByTestId('income-trend').innerText()).split(String.fromCharCode(0xa0)).join(' ')))
    t.ok('the empty month before the first is not drawn', !/Apr '26/.test(await page.getByTestId('trend-earned').innerText()))
    t.ok('it asks for twelve months ending this month', monthsAsked[0]?.p_from?.endsWith('-01') && monthsAsked[0]?.p_to?.length === 10)
    await page.getByRole('button', { name: 'Since the start' }).click()
    await page.waitForTimeout(300)
    t.check('...and "since the start" asks from 2015', monthsAsked.at(-1)?.p_from, '2015-01-01')
    /* ---- OUR SHARE OF COLLECTIONS (S21 · Raptor H19; Stephan: "how much of that is [our] share? How much of that is
       the client share? ... the profitability margin ratio") ---- */
    const share = page.getByTestId('our-share')
    await share.getByTestId('share-months').waitFor({ timeout: 10000 })
    const months = (await share.getByTestId('share-months').innerText()).split(String.fromCharCode(0xa0)).join(' ')
    /* September in the fixture: collected 27 750; ours 3 160.04 + 2 959.69 + 4 655.17 = 10 774.90; VAT 698.31. */
    t.ok('each month: collected, our share, the clients\' share and the ratio', /September 2026[\s\S]*R 27 750\.00[\s\S]*R 10 774\.90[\s\S]*R 16 276\.79[\s\S]*38\.8%/.test(months))
    const clientsText = (await share.getByTestId('share-clients').innerText()).split(String.fromCharCode(0xa0)).join(' ')
    t.ok('client by client, with the ratio', /Kestrel Insurance[\s\S]*R 20 000\.00[\s\S]*R 8 000\.00[\s\S]*R 11 400\.00[\s\S]*40\.0%/.test(clientsText))
    t.ok('...the VAT on commission said apart, as SARS\'s', /VAT for SARS/.test(await share.innerText()))
    /* The fixture has no row for this month: its card says nothing was collected rather than borrowing September's. */
    t.ok('the month chosen is read by its date, not taken from the latest row', /—/.test(await share.getByTestId('share-month').innerText()))
    await t.shot(page, 'business-income')
    await context.close()
  }

  /* ---------------- the trust account's interest and charges (the firm, 10 Oct) ---------------- */
  {
    const { context, page } = await open(browser, ADMIN, '/business')
    const card = page.getByTestId('trust-bank-costs')
    await card.waitFor({ timeout: 20000 })
    const text = (await card.innerText()).split(String.fromCharCode(0xa0)).join(' ')
    t.ok('the bank charges are the firm\'s cost', /Bank charges \(the firm.s cost\)\s*\(R 115\.00\)/.test(text))
    t.ok('...the interest the firm\'s income', /Interest paid by the bank \(the firm.s\)\s*R 12\.34/.test(text))
    t.ok('...and while the firm\'s share covers them, no client money does', /no client money pays for them/.test(text))
    const month = (await page.locator('body').innerText()).split(String.fromCharCode(0xa0)).join(' ')
    t.ok('the month lists the charges under what was spent', /Trust account bank charges\s*\(R 115\.00\)/.test(month))
    await context.close()
  }
  {
    BANK = { ...BANK, firm_held: -102.66 }
    const { context, page } = await open(browser, ADMIN, '/business')
    const card = page.getByTestId('trust-bank-costs')
    await card.waitFor({ timeout: 20000 })
    const text = (await card.innerText()).split(String.fromCharCode(0xa0)).join(' ')
    t.ok('a firm share below nothing is money owed to the trust', /Bredell Ferreira owes the trust\s*R 102\.66/.test(text))
    t.ok('...and it says how to pay it back', /Pay this back from the business account/.test(text))
    await t.shot(page, 'business-trust-bank-costs')
    await context.close()
  }

  /* ---------------- an expense: the amount on the slip, VAT worked out of it (the firm, 10 Oct) ---------------- */
  {
    const { context, page } = await open(browser, ADMIN, '/business/expenses')
    await page.getByRole('button', { name: /Record an expense/ }).first().click()
    await page.getByPlaceholder('October rent').fill('Printer paper')
    await page.getByTestId('expense-total').fill('5000')
    const split = page.getByTestId('expense-split')
    await split.waitFor({ timeout: 10000 })
    const said = (await split.innerText()).split(String.fromCharCode(0xa0)).join(' ')
    t.ok('VAT is included by default and worked out of the slip', /R 4 347\.83 \+ R 652\.17 VAT = R 5 000\.00/.test(said))
    await page.getByTestId('expense-includes-vat').uncheck()
    t.ok('...and unticked, the whole amount carries no VAT',
      /R 5 000\.00 left the business account, no VAT/.test((await split.innerText()).split(String.fromCharCode(0xa0)).join(' ')))
    await page.getByTestId('expense-includes-vat').check()
    /* THE BOX SAYS WHAT IT READ (Raptor H22). The firm types a decimal comma; "1500,50" used to be read as
       R150 050.00. Asked of the real page, because a read-back that is in the bundle and not on the screen is no
       read-back. */
    await page.getByTestId('expense-total').fill('1 500,50')
    const readBack = page.locator('[data-amount-read="yes"]').first()
    await readBack.waitFor({ timeout: 5000 })
    t.ok('an amount typed with a decimal comma is read back as R 1 500.50',
      /= R 1 500\.50/.test((await readBack.innerText()).split(String.fromCharCode(0xa0)).join(' ')))
    t.ok('...and that is the amount the slip is worked out on',
      /= R 1 500\.50/.test((await split.innerText()).split(String.fromCharCode(0xa0)).join(' ')))
    await page.getByTestId('expense-total').fill('1.500')
    await page.locator('[data-amount-read="no"]').first().waitFor({ timeout: 5000 })
    t.ok('an amount that could be two things is refused, in words',
      /Not an amount/.test(await page.locator('[data-amount-read="no"]').first().innerText()))
    await page.getByTestId('expense-total').fill('5000')
    await page.getByRole('button', { name: 'Record it' }).click()
    await page.waitForTimeout(500)
    t.check('it records the part before VAT and the VAT', JSON.stringify(expenses.map((x) => [x.amount, x.vat])), '[[4347.83,652.17]]')
    await context.close()
  }
} catch (e) {
  t.ok(`the run finished without throwing (${String(e).split('\n')[0].slice(0, 160)})`, false)
  try {
    const pages = browser.contexts().flatMap((c) => c.pages())
    if (pages[0]) await t.shot(pages[0], 'business-income-where-it-stopped')
  } catch { /* nothing more to learn */ }
} finally {
  await browser.close()
  stopServer(server)
}

const good = t.finish(`Income is hidden from an Administrator until granted and adds up when shown; Drawings
sends what was typed and refuses more than the firm holds. Screenshots in ${OUT}.`)
process.exit(good ? 0 : 1)
