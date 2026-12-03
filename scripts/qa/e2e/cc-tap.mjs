/**
 * A Cc TAPPED ON THE iPAD (Raptor H22). Stephan, sending a section 129 from an account: "I want to CC someone ... it
 * just doesn't put that email address in there if I click on it." A mouse click took it every time; a tap did
 * nothing, because the click a touchscreen synthesises arrives after the keyboard has gone down and the dialog has
 * moved. The keyboard is played by hand -- Chromium has none -- as iOS does it: up on focus, down on blur.
 *
 * Run: RAPTOR_E2E_PORT=5397 node scripts/qa/e2e/cc-tap.mjs
 */
import {
  PORT, chromium, makeRunner, signedInPage, startServer, stopServer,
} from './harness.mjs'
import { COMPANY, PROFILE, TEAM, USER_ID, accountsPage } from './fixtures.mjs'

const t = makeRunner('cc-tap')
const seen = []
/* The one account this whole file is about. Its balance is what every assertion below reads. */
const ACCOUNT = { ...accountsPage(1)[0], id: 'acc-0000' }
/* The day the balance below is struck on; see where the page is opened. */
const BALANCE_STRUCK_ON = '2026-10-26T08:00:00Z'
/* R180 000 capital plus the interest run to that day, in en-ZA (space groups, comma decimals) --
   \s because the SMS strips the non-breaking space and the call script keeps it. */
const OWN_BALANCE = /R\s?180\s135,26/

/*
 * THE FIRM'S WORDING, as the library would hold it. Deliberately full of merge fields — a
 * template with no fields in it would merge identically against samples and against the account,
 * so it could not tell the two apart, which is the one thing this file exists to do.
 */
const TEMPLATES = [
  {
    id: 'tpl-sms-1', scope: 'collections', kind: 'sms', name: 'First contact',
    subject: null, format: 'text',
    body: 'Good day {{debtor_name}}. Your account {{reference}} is {{balance}} in arrears. '
      + 'Please telephone {{agent_name}}.',
    position: null, language: 'en', active: true, attachment_id: null,
    seed_key: 'sms-first', updated_at: '2026-09-01T08:00:00Z',
  },
  {
    /* Retired. Offered by the library, which keeps it so somebody can answer "what did we used to
       send?", and NOT offered here, which is a different question. */
    id: 'tpl-sms-old', scope: 'collections', kind: 'sms', name: 'Retired wording',
    subject: null, format: 'text', body: 'Old words.',
    position: null, language: 'en', active: false, attachment_id: null,
    seed_key: null, updated_at: '2026-01-01T08:00:00Z',
  },
  {
    id: 'tpl-letter-1', scope: 'collections', kind: 'letter', name: 'Section 129 notice',
    subject: null, format: 'document',
    body: JSON.stringify({
      defaults: { font: 'Georgia, serif', size: 10.5, colour: '#1f2937', lineHeight: 1.45 },
      blocks: [
        { kind: 'heading', level: 1, spans: [{ text: 'NOTICE IN TERMS OF SECTION 129(1)(a)' }] },
        { kind: 'paragraph', spans: [{ text: 'Dear {{debtor_name}}, you owe {{balance}}.' }] },
      ],
    }),
    position: null, language: 'en', active: true, attachment_id: null,
    seed_key: 'letter-s129', updated_at: '2026-09-01T08:00:00Z',
  },
  {
    /*
     * THE COVERING EMAIL, WHICH CARRIES THE LETTER ABOVE. attachment_id is what makes its "please
     * find the enclosed document" true.
     *
     * A STATEMENT OF ACCOUNT, AND IT USED TO BE THE ACKNOWLEDGEMENT OF DEBT. The swap is the point
     * rather than a detail. An AoD covering email cannot be sent by hand any more -- it would go
     * out with no way to open anything, which is exactly what the firm met: "there's no link to
     * open it in the email that goes out." So the by-hand email that posts a document is now the
     * statement, and it is the honest fixture for proving an attachment travels with its message.
     */
    id: 'tpl-email-1', scope: 'collections', kind: 'email',
    name: 'Statement of account (individual)',
    subject: 'Statement of account - account {{reference}}', format: 'text',
    body: 'Dear {{debtor_name}},\n\nPlease find the enclosed document. The balance is {{balance}}.',
    position: null, language: 'en', active: true, attachment_id: 'tpl-letter-1',
    seed_key: 'email-account-statement-individual', updated_at: '2026-09-01T08:00:00Z',
  },
  {
    /*
     * AND THE ACKNOWLEDGEMENT OF DEBT, WHICH EXISTS HERE ONLY TO BE ABSENT.
     *
     * It was offered by hand until the firm sent one and it arrived with nothing to open. The
     * covering email is half a message: the other half is a token made at the moment of sending,
     * which no template saved weeks earlier can hold. It goes out from the Signing panel now, with
     * the button under it. Kept in the fixture so the assertion below has something that could
     * have appeared and did not.
     */
    id: 'tpl-email-aod', scope: 'collections', kind: 'email',
    name: 'Acknowledgement of debt - covering email (individual)',
    subject: 'Acknowledgement of debt - account {{reference}}', format: 'text',
    body: 'Dear {{debtor_name}},\n\nPlease read and sign the attached.',
    position: null, language: 'en', active: true, attachment_id: 'tpl-letter-1',
    seed_key: 'email-aod-individual', updated_at: '2026-09-01T08:00:00Z',
  },
  {
    /*
     * AND ONE THE WORKFLOW SENDS, which exists in this fixture ONLY to be absent from the picker.
     * Without it the assertion below would pass on any code at all -- there would be nothing that
     * could have appeared and did not.
     */
    id: 'tpl-email-wf', scope: 'collections', kind: 'email', name: 'Section 129 covering email',
    subject: 'Section 129 notice - account {{reference}}', format: 'text',
    body: 'Dear {{debtor_name}},\n\nPlease find the enclosed notice.',
    position: null, language: 'en', active: true, attachment_id: 'tpl-letter-1',
    seed_key: 'email-s129', updated_at: '2026-09-01T08:00:00Z',
  },
  {
    /*
     * A TEMPLATE THIS ACCOUNT CANNOT FULLY ANSWER, which is the case the warning exists for and
     * the case that must NOT be silent.
     *
     * IT USED TO BE {{respond_by}}, "not the firm's detail and not on the account either, so
     * nothing can fill it" — and that stopped being true the day Raptor learned to count ten
     * working days. The check failed on a real improvement, which is the right way round.
     *
     * {{debtor_address}} replaces it, and it is a better test for being DATA-DRIVEN rather than
     * structural: the field is perfectly fillable, and this fixture's account simply has no
     * address contact on it. That is the state a real account is in until a client sends one, and
     * it is the one a section 129 cannot be posted from.
     */
    /*
     * TWO SCRIPTS, WITH THE FIRM'S OWN SEED KEYS, because the panel resolves them BY key rather
     * than offering a picker: the opening script pops first and the workflow script is behind the
     * verification tick. A fixture with a made-up key would leave the panel saying the script is
     * not in the library -- which is honest and tests nothing.
     *
     * AND THEY ARE SHAPED LIKE THE REAL ONES: the headings are what callScriptParts reads to tell
     * the words from the directions, the branches and the DO NOT list.
     */
    id: 'tpl-script-1', scope: 'collections', kind: 'call_script',
    name: 'Opening a call — an individual',
    subject: null, format: 'text',
    body: 'Goes to\nIndividual\nGoal of the call\nReach the right person and verify them.\n'
      + 'WHAT THE COLLECTOR SAYS\nGood day, may I speak to {{debtor_name}}?\n'
      + '[Check the name and the date of birth against the account.]\n'
      + 'CAPTURE ON THE ACCOUNT\n—  RPC once verified\n'
      + 'DO NOT\nSay the creditor or the balance before the person is verified.',
    position: null, language: 'en', active: true, attachment_id: null,
    seed_key: 'script-open-individual', updated_at: '2026-09-01T08:00:00Z',
  },
  {
    id: 'tpl-script-2', scope: 'collections', kind: 'call_script', name: 'Handover call',
    subject: null, format: 'text',
    body: 'Goes to\nAny\nGoal of the call\nMake first contact and ask for the money.\n'
      + 'WHAT THE COLLECTOR SAYS\n[After verification]\n'
      + 'I am calling about {{balance}} outstanding. I have you at {{debtor_address}} — is that '
      + 'still right?\n'
      + 'IF THEY SAY\nCannot pay it all\nWhat can you realistically do?\n'
      + 'CAPTURE ON THE ACCOUNT\n—  PTP, RTP or RPC\n'
      + 'DO NOT\nName a settlement figure. Nothing has been approved at this stage.',
    position: null, language: 'en', active: true, attachment_id: null,
    seed_key: 'script-handover-call', updated_at: '2026-09-01T08:00:00Z',
  },
  {
    /*
     * A BRANCH SCRIPT, so the row of one-tap branches is a real row. The firm: "branch scripts are
     * one tap away at all times... a collector must be able to jump to any of them mid-call
     * without losing the panel." With none of them in the library the row is correctly absent and
     * the rule is untested.
     */
    id: 'tpl-script-3', scope: 'collections', kind: 'call_script', name: 'A dispute on the call',
    subject: null, format: 'text',
    body: 'Goes to\nAny\nGoal of the call\nGet the dispute in writing.\n'
      + 'WHAT THE COLLECTOR SAYS\nThank you for telling me. I need it in writing.\n'
      + 'CAPTURE ON THE ACCOUNT\n—  DISP\n'
      + 'DO NOT\nTell the debtor the account is on hold before the written dispute is in.',
    position: null, language: 'en', active: true, attachment_id: null,
    seed_key: 'script-dispute-raised', updated_at: '2026-09-01T08:00:00Z',
  },
]

/* The firm's own row. Filled in, so the letter has a trust account to name. */
const FIRM = [{
  firm_name: 'Bredell Ferreira',
  /* Bank and branch code APART, the way the firm asked for them to be stored. {{firm_bank}} joins
     them back together for a notice already written -- which is the half worth driving here. */
  trust_bank: 'Standard Bank',
  trust_branch_code: '051001',
  trust_account_name: 'Bredell Ferreira Trust',
  trust_account_number: '01 234 5678',
  trust_account_type: 'Legal Practitioner Trust Account',
  payment_instruction: 'Payment must be made into our trust account.',
  phone: '015 291 1234',
  email: 'info@bredellferreira.co.za',
  website: 'www.bredellferreira.co.za',
  physical_address: '25 Kerk Street\nPolokwane\n0699',
  postal_address: 'PO Box 1234\nPolokwane\n0700',
  office_hours: 'Monday to Friday, 08:00 \u2013 16:30',
  signatory_name: 'J Bredell',
  signatory_title: 'Duly authorised legal representative',
  email_font: 'Georgia, "Times New Roman", Times, serif',
  email_size_pt: '10.5',
  updated_at: '2026-09-01T08:00:00Z',
}]

const handlers = [
  [(u) => /rpc\/mail_recipient_history/.test(u), () => ({ body: [{ address: 'stefan@urbanhaus.test', name: 'Stefan', uses: 2, last_used: '2026-10-01' }] })],
  [(u) => u.includes('/auth/v1/user'), () => ({ body: { id: USER_ID, email: PROFILE.email } })],
  [(u) => u.includes('/rest/v1/profiles'), (u) => {
    const one = /id=eq\.([0-9a-f-]+)/.exec(u)?.[1]
    return { body: one ? [PROFILE].filter((p) => p.id === one) : [PROFILE] }
  }],
  [(u) => u.includes('/rest/v1/companies'), () => ({ body: [COMPANY] })],
  [(u) => u.includes('/rest/v1/teams'), () => ({ body: [TEAM] })],
  [(u) => u.includes('/rest/v1/firm_settings'), () => ({ body: FIRM })],
  [(u) => u.includes('/rest/v1/message_templates'), () => ({ body: TEMPLATES })],
  [(u) => u.includes('/rest/v1/letterheads'), () => ({ body: [] })],
  /*
   * A NUMBER AND AN ADDRESS ON THE ACCOUNT, because both buttons are disabled without one --
   * SMS is refused with "No phone number on this account yet", which is correct behaviour and
   * would have made every assertion below unreachable.
   */
  [(u) => u.includes('/rest/v1/account_contacts'), () => ({
    body: [
      {
        id: 'ct-1', account_id: ACCOUNT.id, kind: 'mobile', value: '0824567890',
        label: null, person_name: null, person_role: null, is_primary: true,
        verified_at: null, retired_at: null, retired_reason: null, notes: null,
        created_at: '2026-03-01T08:00:00Z',
      },
      {
        id: 'ct-2', account_id: ACCOUNT.id, kind: 'email', value: 'debtor@example.test',
        label: null, person_name: null, person_role: null, is_primary: true,
        verified_at: null, retired_at: null, retired_reason: null, notes: null,
        created_at: '2026-03-01T08:00:00Z',
      },
      {
        id: 'ct-3', account_id: ACCOUNT.id, kind: 'email', value: 'stefan@urbanhaus.test',
        label: null, person_name: 'Stefan', person_role: null, is_primary: false,
        verified_at: null, retired_at: null, retired_reason: null, notes: null,
        created_at: '2026-03-02T08:00:00Z',
      },
    ],
  })],
  [(u) => u.includes('/rpc/nav_counts'), () => ({ body: { mail: 0, tasks: 0, disputes: 0, diary: 0 } })],
  [(u) => u.includes('/rest/v1/debtor_accounts'), () => ({
    body: [ACCOUNT],
    headers: { 'content-range': '0-0/1' },
  })],
]


const server = await startServer()
const browser = await chromium.launch()
try {
  const { context: ctx, page } = await signedInPage(browser, PROFILE, handlers, seen, { now: BALANCE_STRUCK_ON, hasTouch: true })
  await ctx.addInitScript(() => {
    const fake = new EventTarget()
    Object.assign(fake, { height: window.innerHeight, width: window.innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1, pageTop: 0, pageLeft: 0 })
    Object.defineProperty(window, 'visualViewport', { get: () => fake })
    const set = (h, top) => { fake.height = h; fake.offsetTop = top; fake.dispatchEvent(new Event('resize')) }
    /* iOS: the keyboard comes up when an input takes focus and goes down when it loses it. */
    document.addEventListener('focusin', (e) => { if (e.target.matches?.('input,textarea')) set(420, 0) })
    document.addEventListener('focusout', () => set(window.innerHeight, 0))
  })
  await page.setViewportSize({ width: 1024, height: 900 })
  for (let i = 0; i < 40; i += 1) {
    try { await page.goto(`http://localhost:${PORT}/accounts/${ACCOUNT.id}`, { timeout: 2000 }); break }
    catch { await new Promise((r) => setTimeout(r, 500)) }
  }
  await page.waitForTimeout(2500)
  await page.getByRole('button', { name: 'Email', exact: true }).first().tap()
  await page.waitForTimeout(800)
  const modal = page.locator('[data-modal-open]')
  const boxes = modal.locator('input[role="combobox"]')
  t.check('the account email has a To and a Cc box', await boxes.count(), 2)
  const cc = boxes.nth(1)
  const options = modal.locator('ul[role="listbox"] li[role="option"]')
  const chips = modal.locator('[data-testid="recipient-chip"]')
  /* The three ways somebody reaches the address: offered on an empty box (it is on the file), found by a few
     letters, and typed out in full -- each then TAPPED, with the keyboard going down as the box loses focus. */
  for (const typed of ['', 'stef', 'stefan@urbanhaus.test']) {
    await cc.tap(); await cc.fill(typed); await page.waitForTimeout(300)
    const opt = options.filter({ hasText: 'stefan@urbanhaus.test' }).first()
    t.check(`"${typed}": the address is offered`, await opt.count(), 1)
    if (await opt.count()) await opt.locator('button').first().tap({ timeout: 3000 }).catch(() => {})
    await page.waitForTimeout(300)
    t.check(`"${typed}": tapping it puts it on the Cc line`, (await chips.allInnerTexts()).join(','), 'stefan@urbanhaus.test')
    t.check(`"${typed}": ...once, with the box left empty`, await cc.inputValue(), '')
    while (await chips.count()) await modal.getByRole('button', { name: /Take .* off/ }).first().tap()
  }
  /* A mouse still works the way it did. */
  await page.waitForTimeout(800)
  await cc.click(); await cc.fill('stef'); await page.waitForTimeout(300)
  await options.first().locator('button').first().click().catch(() => {})
  await page.waitForTimeout(300)
  t.check('a mouse click still takes it', (await chips.allInnerTexts()).join(','), 'stefan@urbanhaus.test')
} finally { await browser.close(); await stopServer(server) }
const good = t.finish("A Cc address tapped on a touchscreen lands on the line, as a click does.")
process.exit(good ? 0 : 1)
