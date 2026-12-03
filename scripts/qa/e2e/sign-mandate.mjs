/**
 * THE SIGNING PAGE, AS A CLIENT SEES THE MANDATE (the firm, 18 Oct, on their first one).
 *   - "this ... is going over" clause 5: the letterhead's FOOTER was printed across the text, a whole
 *     A4 drawn once behind one continuous sheet. Now only its head (at the top) and its foot (at the
 *     bottom of the sheet) are drawn.
 *   - "if I ... stop in the middle of the signature, it doesn't allow me to sign there again": the
 *     pad takes a second stroke.
 *   - one name, asked once: the mandate's signatory IS the signer.
 *
 * Run: node scripts/qa/e2e/sign-mandate.mjs
 */
import { PORT, chromium, makeRunner, signedInPage, startServer, stopServer } from './harness.mjs'
import { PROFILE } from './fixtures.mjs'
import { mandateDocument, mandateBlanks, STANDARD_SCALE } from '../../../src/lib/mandate.ts'

const t = makeRunner('sign-mandate')
const doc = mandateDocument({ party: 'company', clientName: 'Abc Cricket', commission: { kind: 'scale', bands: STANDARD_SCALE } })
const ROW = {
  title: 'Debt collection agreement', body: doc.blocks, blanks: mandateBlanks('company'), filled: { mandate_client_name: 'Abc Cricket' },
  page_setup: { widthMm: 210, heightMm: 297, marginTopMm: 37.5, marginRightMm: 20, marginBottomMm: 24, marginLeftMm: 20, backgroundUrl: '/brand/email/welcome.jpg' },
  signer_name: 'Piet', state: 'sent',
}

const signed = []
const server = await startServer()
const browser = await chromium.launch()
try {
  const { page } = await signedInPage(browser, PROFILE, [
    [(u) => /\/rpc\/signing_document/.test(u), () => ({ body: [ROW] })],
    [(u) => /\/rpc\/signing_sign/.test(u), (u, req) => { signed.push(req.postDataJSON()); return { body: true } }],
  ], [])
  await page.setViewportSize({ width: 1180, height: 900 })
  for (let i = 0; i < 60; i += 1) {
    try { await page.goto(`http://localhost:${PORT}/sign/tok-123`, { timeout: 2000 }); break }
    catch { await new Promise((r) => setTimeout(r, 500)) }
  }
  await page.getByTestId('sign-letterhead-foot').waitFor({ timeout: 20000, state: 'attached' })
  const bands = await page.evaluate(() => {
    const sheet = document.querySelector('.ltr-page')
    const head = document.querySelector('[data-testid="sign-letterhead-head"]')
    const foot = document.querySelector('[data-testid="sign-letterhead-foot"]')
    const s = sheet.getBoundingClientRect(), h = head.getBoundingClientRect(), f = foot.getBoundingClientRect()
    const mm = s.width / 210
    return { bg: getComputedStyle(sheet).backgroundImage, headTop: Math.round(h.top - s.top), footAtBottom: Math.abs(f.bottom - s.bottom) < 2,
      footH: Math.round(f.height / mm), sheetMm: Math.round(s.height / mm) }
  })
  t.check('the sheet itself carries no letterhead image (it printed page one\'s footer mid-text)', bands.bg, 'none')
  t.check('the letterhead\'s head at the top', bands.headTop, 0)
  t.ok(`...and its foot at the very bottom of the ${bands.sheetMm}mm sheet, the height of the margin`, bands.footAtBottom && bands.footH === 24 && bands.sheetMm > 297)

  /*
   * THE GUIDE (Stephan, 3 Dec): Start, then each Next lands on the next place in the AGREEMENT that
   * wants an answer, and what is typed in the bar is drawn in the document.
   */
  const dock = page.getByTestId('sign-dock')
  t.ok('the bar is on screen before anything is scrolled', await dock.isVisible() && await page.getByRole('button', { name: 'Start' }).isVisible())
  t.check('no signature pad until the signer reaches the signature', await page.locator('canvas').count(), 0)
  const slots = await page.evaluate(() => [...document.querySelectorAll('.ltr-body [data-slot]')].map((s) => s.getAttribute('data-slot')))
  t.ok(`the document carries a place for each answer (${new Set(slots).size} of them)`, new Set(slots).size >= 15)
  t.check('no marker character reaches the reader', await page.evaluate(() => /[-]/.test(document.querySelector('.ltr-body').textContent)), false)
  t.check('what was prefilled reads as an answer, not as a gap', await page.locator('[data-slot="mandate_client_name"]').first().innerText(), 'Abc Cricket')
  await page.getByRole('button', { name: 'Start' }).click()
  const firstKey = slots[0]
  t.check('Start goes to the first place in the document', await page.locator('.sign-slot.is-active').first().getAttribute('data-slot'), firstKey)
  await t.shot(page, 'sign-mandate-guide')

  /* Tapping a place in the document asks for that one. */
  await page.locator('[data-slot="mandate_reg_no"]').first().click()
  await dock.getByRole('textbox').fill('2019/123456/07')
  t.check('what is typed in the bar is drawn in the agreement', await page.locator('[data-slot="mandate_reg_no"]').first().innerText(), '2019/123456/07')
  t.ok('...and the place is in view', await page.locator('[data-slot="mandate_reg_no"]').first().isVisible())

  /* Walk the rest: every required box answered, optional ones passed with Next. */
  const ANSWERS = { mandate_tel: '012 000 0000', mandate_email: 'client@example.co.za', mandate_address: '1 Example Street', mandate_bank_name: 'Example Bank',
    mandate_bank_holder: 'Abc Cricket', mandate_bank_account: '0000000000', mandate_contact_one_name: 'Sam Example', mandate_contact_one_tel: '012 000 0001',
    mandate_contact_one_email: 'sam@example.co.za', mandate_signatory_name: 'Sam Example', mandate_signatory_designation: 'Director' }
  for (const [key, value] of Object.entries(ANSWERS)) {
    await page.locator(`[data-slot="${key}"]`).first().click()
    await dock.locator('input, textarea').first().fill(value)
  }
  const last = slots.filter((k, i) => slots.indexOf(k) === i).pop()
  await page.locator(`[data-slot="${last}"]`).first().click()
  await dock.getByRole('button', { name: 'Next' }).click()
  t.ok('past the last place, Next arrives at the signature', await dock.getByRole('button', { name: 'Sign this document' }).isVisible())
  t.ok('...with every required answer counted', /^(\d+) of \1 filled in$/.test(await page.getByTestId('sign-progress').innerText()))

  /* The signatory is the signer: no second name box. And one drawing, not two. */
  t.check('no second "Your full name" box under the signature', await page.getByText('Your full name').count(), 0)
  t.check('one box to draw in: the initials are not asked for', await page.locator('canvas').count(), 1)

  /* Type instead of draw. */
  await dock.getByRole('tab', { name: 'Type' }).click()
  t.check('typed: the name is set as the signature', (await page.getByTestId('sign-typed').innerText()).trim(), 'Sam Example')
  await dock.getByRole('tab', { name: 'Draw' }).click()

  /* Two strokes, with a stop between: the second draws. */
  const pad = page.locator('canvas').first()
  await pad.scrollIntoViewIfNeeded()
  const box = await pad.boundingBox()
  const ink = () => pad.evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n })
  await page.mouse.move(box.x + 20, box.y + 30); await page.mouse.down(); await page.mouse.move(box.x + 120, box.y + 60, { steps: 8 })
  await page.waitForTimeout(700)
  await page.mouse.move(box.x + 160, box.y + 40, { steps: 4 }); await page.mouse.up()
  const first = await ink()
  await page.mouse.move(box.x + 300, box.y + 30); await page.mouse.down(); await page.mouse.move(box.x + 420, box.y + 90, { steps: 8 }); await page.mouse.up()
  const second = await ink()
  t.ok(`a second stroke after a pause still draws (${first} -> ${second} inked pixels)`, first > 0 && second > first)

  /* Signed: one call, with a signature AND initials nobody was asked to draw. */
  await dock.getByRole('checkbox').check()
  await dock.getByRole('button', { name: 'Sign this document' }).click()
  await page.waitForTimeout(600)
  t.check('signing is asked for once', signed.length, 1)
  t.ok('...with the drawn signature', /^data:image\/png/.test(signed[0]?.p_signature ?? ''))
  t.ok('...and initials made from the name', /^data:image\/png/.test(signed[0]?.p_initials ?? '') && signed[0]?.p_name === 'Sam Example')

  /* A TELEPHONE: the sheet fits the screen instead of running off its side. */
  await page.setViewportSize({ width: 390, height: 780 })
  await page.waitForTimeout(300)
  const phone = await page.evaluate(() => ({ sheet: Math.round(document.querySelector('.ltr-page').getBoundingClientRect().width), scroll: document.documentElement.scrollWidth, view: window.innerWidth }))
  t.ok(`on a telephone the sheet is ${phone.sheet}px in a ${phone.view}px window`, phone.sheet <= phone.view && phone.scroll <= phone.view + 1)
  await t.shot(page, 'sign-mandate-phone')
  await page.setViewportSize({ width: 1180, height: 900 })
  await t.shot(page, 'sign-mandate')
} finally {
  await browser.close()
  await stopServer(server)
}
const good = t.finish('The signing page draws the letterhead head and foot without crossing the text, walks the signer through each place that wants an answer, asks one name and one drawing, and the pad takes every stroke.')
process.exit(good ? 0 : 1)
