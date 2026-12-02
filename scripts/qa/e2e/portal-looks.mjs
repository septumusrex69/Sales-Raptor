/**
 * /portal-looks: THE CLIENT PORTAL'S PHOTOGRAPH OF THE DAY, APPROVED A MONTH AT A TIME (S16, 31 Oct).
 *
 * Stephan: "pre-choose everything and approve it ... exactly how it's going to look ... for the month"; "any
 * administrator can approve it". Proved in the real app: the month is drawn day by day; "Fill" drafts the empty days
 * from the rotation (NOT approved -- nothing reaches a client unapproved); approving a day writes it approved, with the
 * side and framing chosen; a change to an approved day needs approving again; and somebody who is not an Administrator
 * may look but not change.
 *
 * Run: node scripts/qa/e2e/portal-looks.mjs
 */
import { PORT, chromium, makeRunner, signedInPage, startServer, stopServer } from './harness.mjs'
import { PROFILE } from './fixtures.mjs'

const t = makeRunner('portal-looks')
const ADMIN = { ...PROFILE, role: 'Administrator' }
const NOW = '2026-11-03T10:00:00+02:00'
/* The 24 photographs that made up the whole rotation before S23 -- what every month was filled with. */
const OCTOBER = ['_h-L45TSmGM', '2SDg8RmOfVg', '3OOulcwrvr4', '47WZ2X0AtIg', '9VTU2GoJPcg', 'axTLYW8opeU', 'bUOMCTiUymE',
  'bWE2CLXU0bM', 'C_cOkO1AO4w', 'eU6Da03AsUQ', 'FnrFx_UMebQ', 'fx0V31EtZls', 'h5aF8jYW5XU', 'hqvWruD-834', 'i1el7Rtl-UY',
  'iAsUCcNUpGI', 'JE56S222Rw0', 'l_YNobbDYJk', 'L6EP96_w1Fc', 'n9UQCavpuE4', 'qqIOlje2b9g', 'rfQwBKfG0xE', 'W0tOuiKeyXU',
  'YMJUpl8YWnE']

const server = await startServer()
const browser = await chromium.launch()
try {
  {
    const writes = []
    const handlers = [
      [(u) => /\/rest\/v1\/profiles/.test(u), () => ({ body: [ADMIN] })],
      [(u, req) => /\/rest\/v1\/portal_day_looks/.test(u) && req.method() === 'POST', (u, req) => { writes.push(req.postDataJSON()); return { body: [] } }],
      /* LAST MONTH, as the fill asks for it (day < the 1st): the 24 photographs November 2026 actually showed. */
      [(u) => /\/rest\/v1\/portal_day_looks/.test(u) && /day=lt\.2026-11-01/.test(u),
        () => ({ body: OCTOBER.map((photo_id) => ({ photo_id })) })],
      [(u) => /\/rest\/v1\/portal_day_looks/.test(u), () => ({ body: [] })],
    ]
    const { context, page } = await signedInPage(browser, ADMIN, handlers, [], { now: NOW })
    for (let i = 0; i < 60; i += 1) {
      try { await page.goto(`http://localhost:${PORT}/portal-looks`, { timeout: 2000 }); break }
      catch { await new Promise((r) => setTimeout(r, 500)) }
    }
    await page.getByTestId('portal-looks').waitFor({ timeout: 15000 })
    t.ok('the month is November 2026, a card a day', /November 2026/.test(await page.getByTestId('portal-looks-month').innerText())
      && await page.getByTestId('portal-look-day').count() === 30)
    t.ok('...none approved yet, and each one says clients see Llandudno', /0 of 30/.test(await page.getByTestId('portal-looks-count').innerText())
      && /Llandudno/.test(await page.getByTestId('portal-look-day').first().innerText()))

    await page.getByTestId('portal-looks-fill').click()
    await page.waitForTimeout(400)
    const filled = writes.pop()
    t.ok('Fill drafts every empty day from the rotation, and approves none of them', Array.isArray(filled) && filled.length === 30
      && filled.every((r) => r.approved_at === null && typeof r.photo_id === 'string'))
    /* Stephan, 29 Nov: "the same pictures used for last month ... can't we have some new shit?" (S23) */
    t.ok('...none of them a photograph last month showed', Array.isArray(filled) && filled.every((r) => !OCTOBER.includes(r.photo_id)))
    t.ok('...and none twice in the month', Array.isArray(filled) && new Set(filled.map((r) => r.photo_id)).size === filled.length)

    const first = page.getByTestId('portal-look-day').first()
    await first.getByTestId('portal-look-side-right').click()
    /* WHERE THE LETTERS FALL (Stephan, 31 Oct: "I need to see where the letters are going to be"): the sign-in preview
       carries the real panel's words in their places, over the photograph framed as chosen. */
    const signin = first.getByTestId('portal-look-signin')
    t.ok('the sign-in preview carries the real words in their places', /Client portal/i.test(await signin.innerText())
      && /Your book, where it stands, whenever you want to look/.test(await signin.innerText()))
    await first.getByTestId('portal-look-signin-x').fill('20')
    t.ok('...and framing it moves the photograph under them', /20% 50%/.test(await signin.evaluate((e) => e.style.background)))
    t.ok('a change shows at once in the preview, before anything is saved', /text-right/.test(await first.getByTestId('portal-look-band').innerHTML()))
    await first.getByTestId('portal-look-approve').click()
    await page.waitForTimeout(400)
    const approved = writes.pop()
    t.ok('approving writes the day approved, with the side chosen and who approved it', approved?.day === '2026-11-01' && approved?.text_side === 'right'
      && typeof approved?.approved_at === 'string' && approved?.approved_by === ADMIN.id)
    t.ok('...and the card and the count say so', (await first.getAttribute('data-approved')) === 'yes' && /1 of 30/.test(await page.getByTestId('portal-looks-count').innerText()))
    await t.shot(page, 'portal-looks')

    await first.getByTestId('portal-look-side-left').click()
    t.ok('changing an approved day takes its approval away until it is approved again', (await first.getAttribute('data-approved')) === 'no'
      && /Changed, not approved/.test(await first.innerText()))
    await context.close()
  }
  {
    const viewer = { ...PROFILE, role: 'Liaison' }
    const { context, page } = await signedInPage(browser, viewer, [
      [(u) => /\/rest\/v1\/profiles/.test(u), () => ({ body: [viewer] })],
      [(u) => /\/rest\/v1\/portal_day_looks/.test(u), () => ({ body: [] })],
    ], [], { now: NOW })
    await page.goto(`http://localhost:${PORT}/portal-looks`)
    await page.getByTestId('portal-looks').waitFor({ timeout: 15000 })
    t.ok('somebody who is not an Administrator may look, but not fill, change or approve',
      await page.getByTestId('portal-look-day').count() === 30 && await page.getByTestId('portal-looks-fill').count() === 0
      && await page.getByTestId('portal-look-approve').count() === 0)
    await context.close()
  }
  /* ---------- Settings -> Appearance (Stephan, 1 Dec: "where do I approve it? ... Under settings, under appearance") ---------- */
  {
    const posts = []
    const patches = []
    const handlers = [
      [(u) => /\/rest\/v1\/profiles/.test(u), () => ({ body: [ADMIN] })],
      [(u, req) => /\/rest\/v1\/portal_day_looks/.test(u) && req.method() === 'POST', (u, req) => { posts.push(req.postDataJSON()); return { body: [] } }],
      [(u, req) => /\/rest\/v1\/portal_day_looks/.test(u) && req.method() === 'PATCH', (u, req) => {
        patches.push({ url: decodeURIComponent(u), body: req.postDataJSON() })
        return { body: Array.from({ length: 30 }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}` })) }
      }],
      [(u) => /\/rest\/v1\/portal_day_looks/.test(u), () => ({ body: [] })],
    ]
    const { context, page } = await signedInPage(browser, ADMIN, handlers, [], { now: NOW })
    await page.goto(`http://localhost:${PORT}/settings?tab=Appearance`)
    const months = page.getByTestId('portal-photos-month')
    await months.first().waitFor({ timeout: 15000 })
    t.check('Appearance shows this month and next for the portal photographs',
      JSON.stringify(await months.evaluateAll((els) => els.map((e) => e.dataset.month))), JSON.stringify(['2026-11', '2026-12']))
    t.ok('...each saying how many days are approved', /0 of 30 days approved/.test(await months.first().getByTestId('portal-photos-count').innerText()))
    await months.first().getByTestId('portal-photos-approve').click()
    await page.getByTestId('portal-photos-said').first().waitFor({ timeout: 10000 })
    t.ok('"Approve the whole month" prepares the empty days first (drafts, none approved)', posts.length === 1
      && posts[0].length === 30 && posts[0].every((r) => r.approved_at === null))
    t.ok('...then approves every day of the month not yet approved, as who pressed it', patches.length === 1
      && /day=gte\.2026-11-01/.test(patches[0].url) && /day=lte\.2026-11-30/.test(patches[0].url) && /approved_at=is\.null/.test(patches[0].url)
      && typeof patches[0].body.approved_at === 'string' && patches[0].body.approved_by === ADMIN.id)
    t.ok('...and says so', /30 days approved/.test(await page.getByTestId('portal-photos-said').first().innerText()))
    await t.shot(page, 'portal-photos-appearance')
    await months.nth(1).getByTestId('portal-photos-review').click()
    await page.getByTestId('portal-looks').waitFor({ timeout: 15000 })
    t.ok('"Review day by day" opens that month on the day-by-day page', /December 2026/.test(await page.getByTestId('portal-looks-month').innerText()))
    await context.close()
  }
  /* ---------- Not this one (Stephan, 2 Dec: "if I don't agree with anything, it should go and look for other ones") ---------- */
  {
    const NOV = Array.from({ length: 30 }, (_, i) => ({
      day: `2026-11-${String(i + 1).padStart(2, '0')}`, photo_id: OCTOBER[i % OCTOBER.length], band_x: 50, band_y: 50,
      signin_x: 50, signin_y: 50, text_side: 'left', shade: 0.8, line: null, who: null, approved_at: '2026-11-01T08:00:00Z',
    }))
    const rejections = []
    const dayWrites = []
    const handlers = [
      [(u) => /\/rest\/v1\/profiles/.test(u), () => ({ body: [ADMIN] })],
      [(u, req) => /\/rest\/v1\/portal_photo_rejections/.test(u) && req.method() === 'POST', (u, req) => { rejections.push(req.postDataJSON()); return { body: [] } }],
      [(u) => /\/rest\/v1\/portal_photo_rejections/.test(u), () => ({ body: rejections.map((r) => ({ photo_id: r.photo_id })) })],
      [(u, req) => /\/rest\/v1\/portal_day_looks/.test(u) && req.method() === 'POST', (u, req) => { dayWrites.push(req.postDataJSON()); return { body: [] } }],
      /* The one day asked for by itself (eq.), then the months around it. */
      [(u) => /\/rest\/v1\/portal_day_looks/.test(u) && /day=eq\.2026-11-05/.test(decodeURIComponent(u)), () => ({ body: NOV[4] })],
      [(u) => /\/rest\/v1\/portal_day_looks/.test(u) && /2026-1[01]-01/.test(decodeURIComponent(u)), () => ({ body: NOV })],
      [(u) => /\/rest\/v1\/portal_day_looks/.test(u), () => ({ body: [] })],
    ]
    const { context, page } = await signedInPage(browser, ADMIN, handlers, [], { now: NOW })
    await page.goto(`http://localhost:${PORT}/settings?tab=Appearance`)
    const nov = page.getByTestId('portal-photos-month').first()
    await nov.getByTestId('portal-photos-day').first().waitFor({ timeout: 15000 })
    await nov.locator('[data-testid="portal-photos-day"][data-day="2026-11-05"]').click()
    t.ok('tapping a day opens its photograph larger', await nov.getByTestId('portal-photos-open').isVisible())
    await nov.getByTestId('portal-photos-reject').click()
    await nov.getByTestId('portal-photos-said').waitFor({ timeout: 10000 })
    t.ok('"Not this one" records the photograph as turned down, by who', rejections.length === 1
      && rejections[0].photo_id === NOV[4].photo_id && rejections[0].rejected_by === ADMIN.id)
    const w = dayWrites.at(-1)
    t.ok('...and gives the day another, new to the month and not the one turned down', !!w && !Array.isArray(w) && w.day === '2026-11-05'
      && w.photo_id !== NOV[4].photo_id && !NOV.some((r) => r.photo_id === w.photo_id))
    t.ok('...unapproved, waiting for approval, framing reset', !!w && w.approved_at === null && w.band_x === 50 && w.signin_y === 50)
    t.ok('...and says so', /replaced with .* waits for your approval/i.test(await nov.getByTestId('portal-photos-said').innerText()))
    await t.shot(page, 'portal-photos-reject')
    await context.close()
  }
  {
    const viewer = { ...PROFILE, role: 'Liaison' }
    const { context, page } = await signedInPage(browser, viewer, [
      [(u) => /\/rest\/v1\/profiles/.test(u), () => ({ body: [viewer] })],
      [(u) => /\/rest\/v1\/portal_day_looks/.test(u), () => ({ body: [] })],
    ], [], { now: NOW })
    await page.goto(`http://localhost:${PORT}/settings?tab=Appearance`)
    await page.getByText('Celebration').first().waitFor({ timeout: 15000 })
    t.check('somebody who is not an Administrator does not see the portal photographs under Appearance',
      await page.getByTestId('portal-photos-month').count(), 0)
    await context.close()
  }
} catch (e) {
  t.ok(`the run finished without throwing (${String(e).slice(0, 200)})`, false)
} finally {
  await browser.close()
  stopServer(server)
}
t.finish()
