/**
 * RYNO'S LETTER OF DEMAND BUILDER, IN RAPTOR -- IN A REAL BROWSER (S13 · Raptor · Handover 16, 3 Nov).
 *
 * Every request is a fixture: no database, no mailbox, no network. What it holds:
 *   1. "New letter" is on the Clients list and on a client's page, and the client's page opens it with the
 *      client filled in and linked;
 *   2. the client is found as you type; the debtor is found on that client's book and fills the letter --
 *      the debtor, the reference and the balance;
 *   3. the six details stay editable, and the form asks for nothing else;
 *   4. the PDF is a real PDF, read back here with pdf.js: the firm's two-page letter, paid to the client;
 *      and a copy is filed on the client and the account;
 *   5. Send waits until nothing is missing, sends the PDF from the chosen mailbox, records the email on
 *      the account, and a liaison is offered the firm's central mailbox where an agent is not;
 *   6. the reference box finds an account with no client chosen, and fills in the client too;
 *   7. typed by hand with nothing linked, it still downloads, and nothing is filed anywhere.
 *
 * Since Raptor · Handover 22 (Stephan, 3 Dec) the letter is the same one the collections workflow attaches:
 * no invoice table, no rewording, no acknowledgement page.
 *
 * Run: RAPTOR_E2E_PORT=5461 node scripts/qa/e2e/letter-demand.mjs
 */
process.env.RAPTOR_E2E_PORT ??= '5461'
const { PORT, chromium, makeRunner, signedInPage, startServer, stopServer } = await import('./harness.mjs')
const { PROFILE } = await import('./fixtures.mjs')
const { readFileSync } = await import('node:fs')
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')

const t = makeRunner('letter-demand')
const LIAISON = { ...PROFILE, role: 'Liaison', name: 'Nicole Loder', email: 'nicole@bredellferreira.co.za' }
const AGENT = { ...PROFILE, role: 'Sales Representative', name: 'Ryno Buitendag', email: 'ryno@bredellferreira.co.za' }
const CLIENT = { id: 'c0000000-0000-4000-8000-000000000001', name: 'Sample Client (Pty) Ltd', code: 'SCL', created_at: '2026-01-01T00:00:00Z', account_owner_id: PROFILE.id }
const OTHER = { id: 'c0000000-0000-4000-8000-000000000002', name: 'Northbank Properties', code: 'NBP', created_at: '2026-01-01T00:00:00Z', account_owner_id: PROFILE.id }
const ACCOUNT = {
  id: 'a0000000-0000-4000-8000-000000000001', company_id: CLIENT.id, account_number: 'SCL/00042', client_reference: 'INV-7781',
  debtor_first_name: null, debtor_surname: 'Karoo Haulage (Pty) Ltd', debtor_kind: 'company', capital_handed_over: '106000.00',
  account_balances: { balance: '112450.50' },
}

function world(profile) {
  const w = { docs: [], storage: [], emails: [], accountQueries: [] }
  w.handlers = [
    [(u) => /\/rest\/v1\/profiles.*id=eq\./.test(u), () => ({ body: [profile] })],
    [(u) => /\/rest\/v1\/profiles/.test(u), () => ({ body: [profile] })],
    [(u) => /\/rest\/v1\/companies/.test(u), () => ({ body: [CLIENT, OTHER] })],
    [(u) => /\/rest\/v1\/debtor_accounts/.test(u), (u) => {
      w.accountQueries.push(decodeURIComponent(u))
      const d = decodeURIComponent(u)
      /* The reference box asks for exact matches; the debtor box searches by name on the client's book. */
      if (/account_number\.eq\."SCL\/00042"|client_reference\.eq\."SCL\/00042"/.test(d) || /id=eq\./.test(d)) return { body: /id=eq\./.test(d) ? ACCOUNT : [ACCOUNT] }
      if (/ilike\."%kar%"/i.test(d) && d.includes(CLIENT.id)) return { body: [ACCOUNT] }
      return { body: [] }
    }],
    [(u) => /\/rest\/v1\/account_contacts/.test(u), () => ({ body: [{ value: 'accounts@karoo.example', is_primary: true }, { value: 'ceo@karoo.example', is_primary: false }] })],
    [(u, req) => req.method() === 'POST' && /\/rest\/v1\/(client_documents|account_documents)/.test(u), (u, req) => {
      const table = /client_documents/.test(u) ? 'client' : 'account'
      const body = req.postDataJSON()
      w.docs.push({ table, ...body })
      return { status: 201, body: { id: `d-${w.docs.length}`, ...body, created_at: '2026-11-03T08:00:00Z' } }
    }],
    [(u, req) => /\/storage\/v1\/object\//.test(u) && req.method() === 'POST', (u) => {
      w.storage.push(decodeURIComponent(u).replace(/^.*\/storage\/v1\/object\//, ''))
      return { body: { Key: 'x' } }
    }],
    [(u) => u.includes('/rpc/nav_counts'), () => ({ body: { mail: 0, tasks: 0, disputes: 0, diary: 0 } })],
  ]
  return w
}

async function route(page, w, { central = true } = {}) {
  await page.route('**/api/email/**', async (r) => {
    const url = new URL(r.request().url())
    const action = url.pathname.replace(/^.*\/api\/email\//, '')
    if (action === 'status') {
      const isCentral = url.searchParams.get('mailbox') === 'central'
      return r.fulfill({ json: isCentral ? (central ? { connected: true, email: 'legal@bredellferreira.co.za' } : { error: 'no' }) : { connected: true, email: 'me@bredellferreira.co.za' }, status: isCentral && !central ? 403 : 200 })
    }
    if (action === 'send') {
      w.emails.push(r.request().postDataJSON())
      return r.fulfill({ json: { ok: true, messageId: '<m1@raptor>', from: 'legal@bredellferreira.co.za', filedInSent: true } })
    }
    return r.fulfill({ json: {} })
  })
}
const open = async (page, path) => {
  for (let i = 0; i < 60; i += 1) {
    try { await page.goto(`http://localhost:${PORT}${path}`, { timeout: 2000 }); return } catch { await new Promise((r) => setTimeout(r, 500)) }
  }
}
async function pdfText(path) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)), useSystemFonts: false, isEvalSupported: false }).promise
  let text = ''
  for (let p = 1; p <= doc.numPages; p += 1) text += ` ${(await (await doc.getPage(p)).getTextContent()).items.map((i) => i.str).join(' ')}`
  return { pages: doc.numPages, text: text.replace(/\s+/g, ' ') }
}

const server = await startServer()
let browser
try {
  browser = await chromium.launch()

  /* ------------------------- 1-5: from the client's page, as a liaison ------------------------- */
  {
    const w = world(LIAISON)
    const { context, page } = await signedInPage(browser, LIAISON, w.handlers, [], { now: '2026-11-03T10:00:00+02:00' })
    await route(page, w)
    await open(page, '/companies')
    await page.getByTestId('clients-new-letter').waitFor({ timeout: 20000 })
    t.ok('"New letter" is on the Clients list', await page.getByTestId('clients-new-letter').isVisible())
    await open(page, `/companies/${CLIENT.id}`)
    await page.getByRole('button', { name: 'New letter' }).first().waitFor({ timeout: 20000 })
    await page.getByRole('button', { name: 'New letter' }).first().click()
    await page.getByTestId('lod-page').waitFor({ timeout: 20000 })
    t.check('...and the client\'s page opens it with the client filled in', await page.getByTestId('lod-client').inputValue(), CLIENT.name)
    t.ok('...and linked to their book', await page.getByTestId('lod-client-linked').isVisible())
    t.ok('the date is today\'s, the firm\'s day', /3 November 2026/.test(await page.getByTestId('lod-sheet').textContent()))
    await page.locator('canvas').first().waitFor({ timeout: 20000 })
    t.ok('the letter on screen is the PDF itself, drawn page by page', await page.locator('canvas').count() >= 2)
    await t.shot(page, 'letter-demand-1-blank')

    /* 2. The debtor, found on the book. */
    await page.getByTestId('lod-debtor').fill('Kar')
    await page.getByTestId('lod-debtor-option').first().waitFor({ timeout: 5000 })
    t.ok('the debtor search looks on this client\'s book only', w.accountQueries.some((q) => q.includes(`company_id=in.(${CLIENT.id})`)))
    await page.getByTestId('lod-debtor-option').first().click()
    const sheet = () => page.getByTestId('lod-sheet').textContent()
    t.ok('picking the debtor fills the letter: the debtor', /The Directors \/ Karoo Haulage \(Pty\) Ltd/.test(await sheet()))
    t.check('...the balance Raptor worked out', await page.getByTestId('lod-sheet-total').innerText(), 'R112,450.50')
    t.check('...the reference to pay with, Raptor\'s account number', await page.getByTestId('lod-ref').inputValue(), 'SCL/00042')
    t.check('...and the deadline, seven days on', await page.getByTestId('lod-deadline').inputValue(), '10 November 2026')

    /* 3. Micro edits. */
    await page.getByTestId('lod-amount').fill('106000')
    await page.getByTestId('lod-amount').blur()
    t.check('the balance can be changed by hand, and is written as money', await page.getByTestId('lod-amount').inputValue(), 'R106,000.00')
    await page.getByTestId('lod-deadline').fill('17 November 2026')
    t.ok('...and the deadline, which the letter then says twice', (await sheet()).split('17 November 2026').length === 3)
    t.check('the form asks for the six details and nothing else', await page.getByTestId('lod-form').locator('input, textarea').count(), 7)
    await page.getByTestId('lod-sheet-pages').filter({ hasText: '2 pages' }).waitFor({ timeout: 10000 }).catch(() => {})
    t.check('the letter is the two pages of the firm\'s format', await page.getByTestId('lod-sheet-pages').innerText(), '2 pages')
    await page.waitForTimeout(800)
    await t.shot(page, 'letter-demand-2-filled')
    await page.setViewportSize({ width: 820, height: 1180 })
    await t.shot(page, 'letter-demand-2-filled-ipad')
    await page.setViewportSize({ width: 1440, height: 1000 })

    /* 5 (first half). Send waits until nothing is missing. */
    await page.getByTestId('lod-ref').fill('')
    await page.getByTestId('lod-send').click()
    await page.getByTestId('lod-send-modal').waitFor({ timeout: 5000 })
    t.ok('Send waits for what is missing, and says what', /Payment reference/.test(await page.getByTestId('lod-send-blockers').innerText())
      && await page.getByTestId('lod-send-confirm').isDisabled())
    t.check('...the debtor\'s address is offered from the account', await page.getByTestId('lod-send-to').inputValue(), 'accounts@karoo.example')
    t.ok('...and it says it is charged as an email on the account', /R25 under item 1\(a\)/.test(await page.getByTestId('lod-send-note').innerText()))
    await page.getByRole('button', { name: 'Cancel' }).click()

    /* 4. The PDF, read back. */
    await page.getByTestId('lod-ref').fill('SCL/00042')
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByTestId('lod-download').click()])
    const file = await dl.path()
    t.ok('the PDF is named for the debtor and the date', dl.suggestedFilename() === 'Letter of Demand - Karoo Haulage (Pty) Ltd - 3 November 2026.pdf')
    const pdf = await pdfText(file)
    t.check('it is a real PDF, of two pages', pdf.pages, 2)
    t.ok('...with the debtor, the amount and the deadline on it', /Karoo Haulage \(Pty\) Ltd/.test(pdf.text) && /R106,000\.00/.test(pdf.text) && /17 November 2026/.test(pdf.text))
    t.ok('...in the firm\'s format: the title, the two tiles, the four sections', /LETTER OF DEMAND/.test(pdf.text) && /OUTSTANDING ?BALANCE/.test(pdf.text) && /PAYMENT ?DEADLINE/.test(pdf.text)
      && ['Outstanding debt and demand', 'How to resolve this matter', 'Consequences of non-payment', 'Payment instructions'].every((h) => pdf.text.replace(/\s+/g, '').includes(h.replace(/\s+/g, ''))))
    t.ok('...paid to the client, not into the firm\'s trust account', /Pay directly into the creditor/.test(pdf.text) && !/trust account/.test(pdf.text))
    t.ok('...and nothing printed in [brackets]', !/\[(Amount|Debtor|Client|Deadline|Reference)\]/.test(pdf.text))
    for (let i = 0; i < 30 && w.docs.length < 2; i += 1) await page.waitForTimeout(100)
    t.check('a copy is filed on the account and on the client', JSON.stringify(w.docs.map((d) => [d.table, d.kind]).sort()),
      JSON.stringify([['account', 'Letter of Demand'], ['client', 'Letter of Demand']]))
    t.ok('...in their own buckets', w.storage.some((p) => p.startsWith(`account-documents/${ACCOUNT.id}/`)) && w.storage.some((p) => p.startsWith(`client-documents/${CLIENT.id}/`)))
    const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByTestId('lod-download').click()])
    await dl2.path()
    await page.waitForTimeout(500)
    t.check('downloading the same letter again files nothing more', w.docs.length, 2)

    /* 5. Send, from the central mailbox. */
    await page.getByTestId('lod-send').click()
    await page.getByTestId('lod-send-modal').waitFor({ timeout: 5000 })
    const options = await page.getByTestId('lod-send-from').locator('option').allInnerTexts()
    t.ok('a liaison is offered her own mailbox and the firm\'s central one', options.some((o) => /me@bredellferreira/.test(o)) && options.some((o) => /legal@bredellferreira/.test(o)))
    await page.getByTestId('lod-send-from').selectOption('central')
    await page.getByRole('button', { name: 'ceo@karoo.example' }).click()
    await t.shot(page, 'letter-demand-3-send')
    await page.getByTestId('lod-send-confirm').click()
    for (let i = 0; i < 100 && !w.emails.length; i += 1) await page.waitForTimeout(100)
    const sent = w.emails[0] ?? {}
    t.check('it goes to the chosen address, from the central mailbox', JSON.stringify([sent.to, sent.mailbox]), JSON.stringify(['ceo@karoo.example', 'central']))
    t.check('...with the letter attached, and only the letter', JSON.stringify((sent.attachments ?? []).map((a) => a.filename)),
      JSON.stringify(['Letter of Demand - Karoo Haulage (Pty) Ltd - 3 November 2026.pdf']))
    t.ok('...a PDF', (sent.attachments ?? []).length === 1 && (sent.attachments ?? []).every((a) => Buffer.from(a.content, 'base64').subarray(0, 5).toString() === '%PDF-'))
    await page.getByTestId('lod-status').filter({ hasText: /Sent to ceo@karoo\.example/ }).waitFor({ timeout: 10000 })
    t.ok('the screen says it went, and from where', /Sent to ceo@karoo\.example/.test(await page.getByTestId('lod-status').innerText()))
    t.check('sending files nothing twice: the letter was filed when it was downloaded', w.docs.length, 2)
    await context.close()
  }

  /* ------------------------- 5 (sales), 6: a sales representative, by reference, no client chosen ------------------------- */
  {
    const w = world(AGENT)
    const { context, page } = await signedInPage(browser, AGENT, w.handlers, [], { now: '2026-11-03T10:00:00+02:00' })
    await route(page, w, { central: false })
    await open(page, '/letters/demand')
    await page.getByTestId('lod-page').waitFor({ timeout: 20000 })
    await page.getByTestId('lod-client').fill('north')
    await page.getByTestId('lod-client-option').first().waitFor({ timeout: 5000 })
    t.check('the client is found as you type, by any word of the name', await page.getByTestId('lod-client-option').first().innerText().then((x) => x.split('\n')[0]), 'Northbank Properties')
    await page.getByTestId('lod-client').fill('')
    /* A reference with dots in it is one value, not filter syntax. */
    await page.getByTestId('lod-reference').fill('INV.2026.14')
    await page.getByTestId('lod-reference-find').click()
    await page.getByTestId('lod-reference-msg').waitFor({ timeout: 5000 })
    t.ok('a reference with dots in it is asked for whole, in quotes', w.accountQueries.some((q) => q.includes('account_number.eq."INV.2026.14"')))
    t.check('...and one nobody has says so', await page.getByTestId('lod-reference-msg').innerText(), 'No account with that reference.')
    await page.getByTestId('lod-reference').fill('SCL/00042')
    await page.getByTestId('lod-reference-find').click()
    await page.getByTestId('lod-client-linked').waitFor({ timeout: 5000 })
    t.check('the reference finds the account, and fills in its client', await page.getByTestId('lod-client').inputValue(), CLIENT.name)
    t.ok('...and the debtor', /Karoo Haulage/.test(await page.getByTestId('lod-debtor').inputValue()))
    await page.getByTestId('lod-send').click()
    await page.getByTestId('lod-send-modal').waitFor({ timeout: 5000 })
    await page.waitForTimeout(300)
    const options = await page.getByTestId('lod-send-from').locator('option').allInnerTexts()
    t.ok('a sales representative is offered only their own mailbox', options.length === 1 && /me@bredellferreira/.test(options[0]))
    await context.close()
  }

  /* ------------------------- 7: typed by hand, nothing linked ------------------------- */
  {
    const w = world(AGENT)
    const { context, page } = await signedInPage(browser, AGENT, w.handlers, [], { now: '2026-11-03T10:00:00+02:00' })
    await route(page, w)
    await open(page, '/letters/demand')
    await page.getByTestId('lod-page').waitFor({ timeout: 20000 })
    await page.getByTestId('lod-client').fill('A client Raptor does not know')
    await page.getByTestId('lod-debtor').fill('Somebody (Pty) Ltd')
    await page.getByTestId('lod-amount').fill('1234.5')
    await page.getByTestId('lod-amount').blur()
    t.check('typed by hand, the balance is on the letter', await page.getByTestId('lod-sheet-total').innerText(), 'R1,234.50')
    await page.getByTestId('lod-download').click()
    await page.getByTestId('lod-notice').waitFor({ timeout: 5000 })
    t.check('downloading with a gap says what is missing, and offers to download anyway', (await page.getByTestId('lod-notice').innerText()).split('\n')[0], 'Still to fill in: Payment reference. Anything missing will print in [brackets].')
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByRole('button', { name: 'Download anyway' }).click()])
    const pdf = await pdfText(await dl.path())
    t.ok('...and the gap prints in [brackets]', /Our reference: \[Reference\]/.test(pdf.text))
    t.ok('...on the same letter', /Somebody \(Pty\) Ltd/.test(pdf.text) && /A client Raptor does not know/.test(pdf.text) && /R1,234\.50/.test(pdf.text) && pdf.pages === 2)
    await page.waitForTimeout(500)
    t.check('nothing linked, so nothing is filed', w.docs.length, 0)
    await context.close()
  }
} finally {
  if (browser) await browser.close()
  stopServer(server)
}
process.exit(t.finish('New letter on Clients, client and debtor found and filled, every line editable, a real PDF filed, sent from the chosen mailbox.') ? 0 : 1)
