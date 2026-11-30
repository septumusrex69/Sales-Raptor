/**
 * WHATSAPP FROM A DEBTOR'S ACCOUNT, in a real browser (S9, 19 Oct). The firm: "if I click on the
 * WhatsApp number ... it already opens it."
 *
 * The press is a real link to wa.me on the debtor's cellphone, in the form WhatsApp needs (27..., not
 * the 082... on file), with the opening line typed in and our case number in it; and pressing it
 * notes the account and raises item 1(a) per message, as correspondence (the firm, 19 Oct: "don't
 * charge R3.50 ... charge the correspondence fee").
 *
 * Run: node scripts/qa/e2e/account-whatsapp.mjs
 */
import { PORT, chromium, makeRunner, signedInPage, startServer, stopServer } from './harness.mjs'
import { COMPANY, LIBRARY, PROFILE, TEAM, USER_ID, accountsPage } from './fixtures.mjs'
import { readFileSync } from 'node:fs'

const t = makeRunner('account-whatsapp')
const ACCOUNT = { ...accountsPage(1)[0], id: 'acc-0000', status: 'Active: Activated', case_number: 'BF-004321', debtor_first_name: 'Piet' }

/* A section 129 in the library, as seeded: the WhatsApp box offers the letters written for this debtor. */
const S129 = { ...LIBRARY.find((r) => r.kind === 'letter'), seed_key: 'letter-s129-individual', audience: 'individual', active: true }
const seen = []
/* What each charge asked for, by item: the assertion this file adds for a letter sent by WhatsApp. */
const fees = []
/* What was kept of the message itself (Raptor H22): the words, the count, the letter. */
const kept = []
const NOW_ISO = new Date().toISOString()
const waRow = (over) => ({ id: 'wa-0', account_id: ACCOUNT.id, direction: 'inbound', msisdn: '27824567890', body: 'I can pay R500 on Friday', kind: 'text',
  document_name: null, template_name: null, source: 'debtor', message_count: 1, wa_message_id: 'wamid.IN', business_number: '27821112222',
  clerk_id: USER_ID, clerk_name: PROFILE.name, status: 'received', read_at: null, read_by: null, occurred_at: NOW_ISO, created_at: NOW_ISO, ...over })
const handlers = [
  [(u, req) => u.includes('/rest/v1/whatsapp_messages') && req.method() === 'POST', (u, req) => {
    try { const b = JSON.parse(req.postData() ?? '{}'); kept.push(...(Array.isArray(b) ? b : [b])) } catch { kept.push({ unparsed: true }) }
    return { status: 201, body: [] }
  }],
  [(u, req) => u.includes('/rest/v1/whatsapp_messages') && req.method() === 'PATCH', () => ({ status: 204, body: [] })],
  /* THE MESSAGES MENU: one WhatsApp from the debtor, sent to this clerk and unread. */
  [(u) => u.includes('/rest/v1/whatsapp_messages'), () => ({
    body: [{ ...waRow({}), debtor_accounts: { case_number: ACCOUNT.case_number, debtor_first_name: 'Piet', debtor_surname: ACCOUNT.debtor_surname ?? null } }],
  })],
  /* THE ACCOUNT'S HISTORY: that message, and whatever this run has sent since. */
  [(u) => u.includes('/rpc/account_whatsapp'), () => ({
    body: [...kept.map((k, i) => waRow({ ...k, id: `wa-sent-${i}`, wa_message_id: null, business_number: null, read_at: null, read_by: null, occurred_at: new Date(Date.now() + 1000).toISOString() })), waRow({})],
  })],
  [(u, req) => u.includes('/rest/v1/account_fees') && req.method() === 'POST', (u, req) => {
    try { const b = JSON.parse(req.postData() ?? '{}'); fees.push(...(Array.isArray(b) ? b : [b])) } catch { fees.push({ unparsed: true }) }
    return { status: 201, body: [] }
  }],
  [(u) => u.includes('/auth/v1/user'), () => ({ body: { id: USER_ID, email: PROFILE.email } })],
  [(u) => u.includes('/rest/v1/profiles'), (u) => {
    const one = /id=eq\.([0-9a-f-]+)/.exec(u)?.[1]
    return { body: one ? [PROFILE].filter((p) => p.id === one) : [PROFILE] }
  }],
  [(u) => u.includes('/rest/v1/companies'), () => ({ body: [COMPANY] })],
  [(u) => u.includes('/rest/v1/teams'), () => ({ body: [TEAM] })],
  /* A cellphone and a landline: only the cellphone may be offered, so there is no question to ask. */
  [(u) => u.includes('/rest/v1/account_contacts'), () => ({
    body: [
      { id: 'ct-1', account_id: ACCOUNT.id, kind: 'mobile', value: '0824567890', label: null, person_name: null, person_role: null, is_primary: true, verified_at: null, retired_at: null, retired_reason: null, notes: null, created_at: '2026-03-01T08:00:00Z' },
      { id: 'ct-2', account_id: ACCOUNT.id, kind: 'landline', value: '011 592 0520', label: null, person_name: null, person_role: null, is_primary: false, verified_at: null, retired_at: null, retired_reason: null, notes: null, created_at: '2026-03-01T08:00:00Z' },
    ],
  })],
  [(u) => u.includes('/rpc/account_charge_basis'), () => ({ body: { capital: 750000, spent_on_item: 0, towards_ceiling: 0 } })],
  [(u) => u.includes('/rpc/nav_counts'), () => ({ body: { mail: 0, tasks: 0, disputes: 0, diary: 0 } })],
  [(u) => u.includes('/rest/v1/message_templates'), () => ({ body: [S129] })],
  [(u) => u.includes('/rest/v1/debtor_accounts'), () => ({ body: [ACCOUNT], headers: { 'content-range': '0-0/1' } })],
]

const server = await startServer()
let browser
try {
  browser = await chromium.launch()
  const { context, page } = await signedInPage(browser, PROFILE, handlers, seen)
  await page.setViewportSize({ width: 1024, height: 768 })
  /* wa.me is the outside world: the tab WhatsApp would open in is answered with nothing. */
  await context.route('https://wa.me/**', (r) => r.fulfill({ status: 200, body: 'whatsapp' }))
  let up = false
  for (let i = 0; i < 60 && !up; i += 1) {
    try { await page.goto(`http://localhost:${PORT}/accounts/${ACCOUNT.id}`, { timeout: 2000 }); up = true }
    catch { await new Promise((r) => setTimeout(r, 500)) }
  }
  t.ok('the account opens', up)

  /* WHATSAPP OPENS A BOX: a message, or a letter (the firm, 19 Oct: "I wanna send a section 129 via
     WhatsApp"). */
  const button = page.getByTestId('account-whatsapp')
  await button.waitFor({ timeout: 20000 })
  await button.click()
  const box = page.getByTestId('account-whatsapp-box')
  t.ok('WhatsApp opens the box: a message, or a letter', await box.isVisible())
  const wa = box.getByTestId('whatsapp-link')
  t.check('one cellphone, so no number is asked (the landline is not offered)', await box.getByText('Which number?').count(), 0)
  const href = (await wa.first().getAttribute('href')) ?? ''
  t.ok(`a message: WhatsApp on the number as it needs it (${href.slice(0, 40)}…)`, href.startsWith('https://wa.me/27824567890?text='))
  const text = decodeURIComponent(href.split('text=')[1] ?? '')
  t.ok(`...with the opening line, our case number in it ("${text}")`, /^Good day Piet, this is .+ from Bredell Ferreira, regarding your account BF-004321\.$/.test(text))
  t.check('...in a new tab, Raptor stays where it is', await wa.first().getAttribute('target'), '_blank')

  /* THE MESSAGE IS WRITTEN IN RAPTOR (Raptor H22): what is in the box is what WhatsApp opens with. */
  t.check('the opening line is in the box, to change before the press', await box.getByTestId('whatsapp-text').inputValue(), text)
  await box.getByTestId('whatsapp-text').fill('Good day Piet, a line of my own.')
  t.check('...and a change to it is what the link carries', decodeURIComponent(((await wa.first().getAttribute('href')) ?? '').split('text=')[1] ?? ''), 'Good day Piet, a line of my own.')

  /* A LETTER: drawn the moment it is chosen, its short line put in the box. */
  await box.getByTestId('whatsapp-letters').getByRole('button', { name: /Section 129/ }).click()
  const ready = page.getByTestId('whatsapp-letter-ready')
  await ready.getByTestId('whatsapp-letter-pdf').waitFor({ timeout: 20000 })
  const line = await box.getByTestId('whatsapp-text').inputValue()
  t.ok(`the letter's short covering line, not the letter ("${line}")`, /Attached is a Section 129 notice/.test(line) && /BF-004321/.test(line) && line.length < 300)
  const letterHref = (await box.getByTestId('whatsapp-link').getAttribute('href')) ?? ''
  t.ok('...and WhatsApp opens with that line typed in', decodeURIComponent(letterHref.split('text=')[1] ?? '') === line)

  /* ONE PRESS (the firm, 19 Oct: "automatically, you should copy the message and then open the person
     on WhatsApp ... it should download the PDF so you can just attach it"). */
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  seen.length = 0
  const saved = page.waitForEvent('download', { timeout: 20000 }).catch(() => null)
  const opened = context.waitForEvent('page', { timeout: 10000 }).catch(() => null)
  await box.getByTestId('whatsapp-link').click()
  const file = await saved
  t.check('one press downloads the PDF, to attach in WhatsApp', file ? readFileSync(await file.path()).subarray(0, 5).toString('latin1') : '(no download)', '%PDF-')
  t.ok('...opens WhatsApp', !!(await opened))
  t.check('...and copies the message', await page.evaluate(() => navigator.clipboard.readText()).catch(() => '(nothing copied)'), line)
  await page.bringToFront()
  /* ON THE WAY BACK, HOW MANY WENT (the firm, 19 Oct). Nothing is recorded until it is answered. */
  const asked = page.getByTestId('whatsapp-sent')
  await asked.waitFor({ timeout: 5000 }).catch(() => {})
  t.ok('back in Raptor, it asks how many messages were sent', await asked.isVisible())
  t.ok('...and nothing is charged before it is answered', !seen.some((s) => /POST \/rest\/v1\/account_fees/.test(s)))
  await page.getByRole('button', { name: 'One more' }).click()
  await page.getByTestId('whatsapp-sent-save').click()
  await page.waitForTimeout(1500)
  /* KEPT AS THE MESSAGE ITSELF (Raptor H22; Stephan, 30 Nov: "we can see the full message that was sent"). */
  t.check('two messages: the message is kept, with its words, the count and the letter',
    JSON.stringify(kept.map((k) => [k.direction, k.source, k.msisdn, k.body, k.message_count, k.document_name, k.clerk_id])),
    JSON.stringify([['outbound', 'raptor', '27824567890', line, 2, S129.name, USER_ID]]))
  t.ok('...and not also as a note, which would put it on the timeline twice', !seen.some((s) => /POST \/rest\/v1\/account_notes/.test(s)))
  /* EACH MESSAGE IS CORRESPONDENCE (the firm, 19 Oct: "don't charge R3.50 for WhatsApp messages ...
     charge the correspondence fee for this"): one 1(a) line for the two, the letter named on it and
     not charged a second time. */
  const one = fees.filter((f) => f.annexure_item === '1a')
  t.check('...charged as correspondence: one item 1(a) line covering both messages', JSON.stringify(one.map((f) => [f.action_code, f.segments])), JSON.stringify([['whatsapp', 2]]))
  t.ok(`...naming the letter that went (${one[0]?.description})`, /^WhatsApp correspondence: Section 129/.test(one[0]?.description ?? ''))
  t.check('...and no 1(c) at R3.50, nor a separate letter charge', fees.filter((f) => f.annexure_item !== '1a').length, 0)

  /* ---------- THE TIMELINE: Sent and Received, each opening to its words ---------- */
  const rows = page.getByTestId('timeline-message')
  await rows.first().waitFor({ timeout: 10000 })
  const titles = await rows.evaluateAll((els) => els.map((e) => e.querySelector('p')?.textContent ?? ''))
  t.ok(`the timeline says "WhatsApp Message Sent" (${titles[0]?.slice(0, 60)})`, titles.some((x) => x.startsWith('WhatsApp Message Sent')))
  t.ok('...and "WhatsApp Message Received"', titles.some((x) => x.startsWith('WhatsApp Message Received')))
  t.check('...the words are not shown until the row is opened', await page.getByTestId('timeline-message-body').count(), 0)
  const received = rows.filter({ hasText: 'WhatsApp Message Received' }).first()
  await received.getByText('WhatsApp Message Received').click()
  t.check('a click on Received drops the box down, with the full message', await received.getByTestId('timeline-message-body').innerText(), 'I can pay R500 on Friday')
  const sentRow = rows.filter({ hasText: 'WhatsApp Message Sent' }).first()
  await sentRow.getByRole('button', { name: 'Show message' }).click()
  t.check('...and Sent opens to what was sent', await sentRow.getByTestId('timeline-message-body').innerText(), line)
  await received.getByRole('button', { name: 'Hide message' }).click()
  t.check('...and it closes again', await received.getByTestId('timeline-message-body').count(), 0)

  /* ---------- THE MESSAGES MENU: the debtor wrote, the clerk is told, one click does both ---------- */
  await page.goto(`http://localhost:${PORT}/accounts`)
  const bell = page.getByRole('button', { name: /unread messages?$/ })
  await bell.waitFor({ timeout: 20000 })
  await bell.click()
  const item = page.getByRole('button', { name: /WhatsApp Message Received/ })
  await item.waitFor({ timeout: 5000 })
  const said = await item.innerText()
  t.ok(`a debtor's WhatsApp is in the Messages menu, saying who it is from (${said.replace(/\s+/g, ' ').slice(0, 90)})`, /Piet/.test(said) && /BF-004321/.test(said) && /082 456 7890/.test(said))
  t.ok('...with the message under it', /I can pay R500 on Friday/.test(said))
  const chat = context.waitForEvent('page', { timeout: 10000 }).catch(() => null)
  seen.length = 0
  await item.click()
  const chatPage = await chat
  t.check('one click opens WhatsApp on that chat', chatPage?.url() ?? '(no tab opened)', 'https://wa.me/27824567890')
  await page.bringToFront()
  await page.waitForURL(/\/accounts\/acc-0000\?whatsapp=wa-0/, { timeout: 10000 }).catch(() => {})
  t.ok(`...and takes Raptor to the account (${page.url().replace(/^https?:\/\/[^/]+/, '')})`, /\/accounts\/acc-0000\?whatsapp=wa-0/.test(page.url()))
  await page.getByTestId('whatsapp-chat').first().waitFor({ timeout: 20000 })
  t.ok('...on its WhatsApp tab, the conversation open', await page.getByTestId('whatsapp-row').count() >= 2)
  t.check('...newest first, both ways', (await page.getByTestId('whatsapp-row').evaluateAll((els) => els.slice(0, 2).map((e) => e.getAttribute('data-direction')))).join(' then '), 'outbound then inbound')
  t.check('...with a button back into that chat', await page.getByTestId('whatsapp-open-chat').first().getAttribute('href'), 'https://wa.me/27824567890')
  await page.waitForTimeout(800)
  t.ok('...and the message is marked read', seen.some((s) => /PATCH \/rest\/v1\/whatsapp_messages/.test(s)))
} catch (e) {
  t.ok(`the run finished without throwing (${e instanceof Error ? e.message : String(e)})`, false)
} finally {
  await browser?.close()
  await stopServer(server)
}
t.finish('WhatsApp from an account opens WhatsApp, is kept and charged; a reply reaches the clerk and the timeline.')
