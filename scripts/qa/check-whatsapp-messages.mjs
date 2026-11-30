/**
 * WHATSAPP MESSAGES KEPT ON THE ACCOUNT (Raptor H22, S24, 30 Nov). Stephan: "keep history of the
 * whatsapps from a debtor, by checking the phone numbers ... should a debtor send a whatsapp to the
 * clerk, raptor will auto magically see it, and then notify the clerk in their messages tab ... in
 * the actions log: Whatsapp Message Sent, Whatsapp Message Received ... the box does drop down and
 * we can see the full message."
 *
 * Holds: what Meta delivers is read into messages (a debtor's, a clerk's own, a status) and
 * nothing unrecognised stops the rest; the webhook refuses anything not signed by Meta before it
 * reads it; a message is written once; the timeline says Sent and Received in the firm's words and
 * keeps the words behind the row; the Messages menu lists a debtor's WhatsApp and opens the chat
 * inside the click; and the browser can write only its own clerk's press.
 *
 * Run: node --import ./scripts/qa/tsresolve.mjs scripts/qa/check-whatsapp-messages.mjs
 */
import { readFileSync } from 'node:fs'
import crypto from 'node:crypto'
import { parseWebhook } from '../../src/lib/whatsappWebhook.ts'
import {
  WHATSAPP_RECEIVED_TITLE, WHATSAPP_SENT_TITLE, localNumber, toWhatsAppMessage, whatsAppDetail, whatsAppFullText, whatsAppTitle,
} from '../../src/lib/whatsappMessages.ts'
import { buildTimeline, filterTimeline } from '../../src/lib/accountTimeline.ts'

let pass = 0
const failures = []
const ok = (name, cond) => { if (cond) pass += 1; else failures.push(name) }
const check = (name, got, want) => ok(`${name}\n    expected ${JSON.stringify(want)}\n    got      ${JSON.stringify(got)}`, JSON.stringify(got) === JSON.stringify(want))
const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*--.*$/gm, '')

/* ---------- what Meta delivers ---------- */
const NOW = new Date('2026-11-30T10:00:00Z')
const value = (extra) => ({ messaging_product: 'whatsapp', metadata: { display_phone_number: '27 82 111 2222', phone_number_id: '1' }, ...extra })
const delivery = (...changes) => ({ object: 'whatsapp_business_account', entry: [{ id: 'waba', changes }] })

const inbound = parseWebhook(delivery({ field: 'messages', value: value({
  contacts: [{ profile: { name: 'Piet' }, wa_id: '27824567890' }],
  messages: [{ from: '27824567890', id: 'wamid.A', timestamp: '1796032800', type: 'text', text: { body: 'I can pay on Friday' } }],
}) }), NOW)
check('a debtor\'s message is read: inbound, their number, our number, the words, Meta\'s time', inbound, [{
  kind: 'message', direction: 'inbound', waMessageId: 'wamid.A', msisdn: '27824567890', businessNumber: '27821112222',
  at: new Date(1796032800 * 1000).toISOString(), type: 'text', body: 'I can pay on Friday', documentName: null,
}])

const echo = parseWebhook(delivery({ field: 'smb_message_echoes', value: value({
  message_echoes: [{ from: '27821112222', to: '27824567890', id: 'wamid.B', timestamp: '1796032900', type: 'text', text: { body: 'Thank you, noted.' } }],
}) }), NOW)
check('a message the clerk sent from their own WhatsApp is read as outbound, to the debtor',
  [echo[0]?.direction, echo[0]?.msisdn, echo[0]?.businessNumber, echo[0]?.body], ['outbound', '27824567890', '27821112222', 'Thank you, noted.'])

const media = parseWebhook(delivery({ field: 'messages', value: value({ messages: [
  { from: '27824567890', id: 'wamid.C', timestamp: '1796033000', type: 'document', document: { filename: 'Proof of payment.pdf', caption: 'Paid today' } },
  { from: '27824567890', id: 'wamid.D', timestamp: '1796033001', type: 'audio', audio: { id: 'x' } },
  { from: '27824567890', id: 'wamid.E', timestamp: '1796033002', type: 'reaction', reaction: { emoji: '👍' } },
  { from: '27824567890', id: 'wamid.F', timestamp: '1796033003', type: 'order', order: {} },
  { from: '27824567890', id: 'wamid.G', timestamp: 'nonsense', type: 'interactive', interactive: { button_reply: { title: 'Call me back' } } },
] }) }), NOW)
check('a document keeps its name and its caption; a voice note has no words; a reaction is not a message; an unknown type is kept as "other"; a button is its label',
  media.map((m) => [m.waMessageId, m.type, m.body, m.documentName]),
  [['wamid.C', 'document', 'Paid today', 'Proof of payment.pdf'], ['wamid.D', 'audio', '', null], ['wamid.F', 'other', '', null], ['wamid.G', 'text', 'Call me back', null]])
check('...and an unreadable time is now, not 1970', media[3]?.at, NOW.toISOString())

check('a status is read, and only the four Raptor knows',
  parseWebhook(delivery({ field: 'messages', value: value({ statuses: [{ id: 'wamid.B', status: 'delivered' }, { id: 'wamid.B', status: 'deleted' }, { id: 'wamid.B', status: 'read' }] }) }), NOW),
  [{ kind: 'status', waMessageId: 'wamid.B', status: 'delivered' }, { kind: 'status', waMessageId: 'wamid.B', status: 'read' }])
check('rubbish is nothing, and does not throw', [parseWebhook(null), parseWebhook('x'), parseWebhook({ entry: [null, { changes: [{}, { value: 3 }] }] })], [[], [], []])
ok('one broken message does not take the delivery with it',
  parseWebhook(delivery({ field: 'messages', value: value({ messages: [null, { id: 'no-number' }, { from: '27824567890', id: 'wamid.Z', timestamp: '1796032800', type: 'text', text: { body: 'still here' } }] }) }), NOW).length === 1)

/* ---------- the webhook ---------- */
const hookSrc = read('api/_lib/whatsapp/webhook.ts')
const hook = strip(hookSrc)
ok('the signature is checked before the body is parsed', hook.indexOf('verifyMetaSignature(secret') > 0 && hook.indexOf('verifyMetaSignature(secret') < hook.indexOf('JSON.parse(raw)'))
ok('...and before anything is written', hook.indexOf('verifyMetaSignature(secret') < hook.indexOf("admin.rpc('whatsapp_record_message'"))
ok('with no app secret configured nothing is accepted', /if \(!secret\) \{ res\.status\(503\)/.test(hook))
ok('a bad signature is a 401', /if \(!verifyMetaSignature\(secret, .*, raw\)\) \{\s*res\.status\(401\)[^\n]*\n\s*return/.test(hook))
ok('a write that fails is a 500, so Meta tries again rather than the message being lost', (hook.match(/if \(error\) \{ res\.status\(500\)/g) ?? []).length === 2)
ok('the words are never logged', !/console\.\w+\([^)]*(body|raw|payload|event\.)/.test(hook))
ok('Meta\'s address check answers the challenge only for our token', /q\('hub\.mode'\) === 'subscribe' && safeEqual\(q\('hub\.verify_token'\), token\)/.test(hook))
/* The signature function itself, lifted out and run: HMAC-SHA256 of the raw bytes, "sha256=" + hex. */
const fnText = hookSrc.slice(hookSrc.indexOf('export function verifyMetaSignature'), hookSrc.indexOf('function safeEqual'))
  .replace('export function verifyMetaSignature(secret: string, header: string, body: string): boolean', 'return function (secret, header, body)')
const verify = new Function('crypto', 'Buffer', fnText)(crypto, Buffer)
const body = JSON.stringify(delivery())
const sig = `sha256=${crypto.createHmac('sha256', 'app-secret').update(body).digest('hex')}`
check('a delivery signed with the app secret is accepted; another body, another secret, no prefix or nothing are refused',
  [verify('app-secret', sig, body), verify('app-secret', sig, `${body} `), verify('other', sig, body), verify('app-secret', sig.slice(7), body), verify('app-secret', '', body), verify('', sig, body)],
  [true, false, false, false, false, false])
ok('the route is reachable: /api/whatsapp/webhook', /import webhook from '\.\.\/_lib\/whatsapp\/webhook\.js'/.test(read('api/whatsapp/[action].ts')) && /hasOwnProperty\.call\(ROUTES, action\)/.test(read('api/whatsapp/[action].ts')))

/* ---------- the database: the LAST definition is the live one (CLAUDE.md) ---------- */
const schema = read('supabase/schema.sql')
const lastFn = (name) => { const i = schema.lastIndexOf(`create or replace function public.${name}(`); return i < 0 ? '' : strip(schema.slice(i, schema.indexOf('\n$$;', i) > 0 ? schema.indexOf('\n$$;', i) : i + 6000)) }
const table = strip(schema.slice(schema.indexOf('create table if not exists public.whatsapp_messages'), schema.indexOf('create or replace function public.whatsapp_match_account(')))
ok('the table exists', table.length > 0)
ok('Meta\'s id is unique, which is what makes a second delivery the same message', /wa_message_id text unique/.test(table))
ok('a message from the debtor can only be inbound, and one of ours only outbound', /direction = 'inbound' and source = 'debtor'\) or \(direction = 'outbound' and source in \('raptor', 'app'\)/.test(table))
ok('the browser may write only its own clerk\'s press -- never a message "from the debtor"',
  /for insert to authenticated\s+with check \(direction = 'outbound' and source = 'raptor' and clerk_id = auth\.uid\(\)/.test(table))
ok('...and may change nothing about a message but that it was read',
  /revoke update, delete, truncate on public\.whatsapp_messages from authenticated;\s*grant update \(read_at, read_by\) on public\.whatsapp_messages to authenticated;/.test(table))
ok('nobody signed out reads a debtor\'s messages', /revoke all on public\.whatsapp_messages from anon;/.test(table))
const record = lastFn('whatsapp_record_message')
ok('a message already written is answered as a duplicate, not written again', /where wa_message_id = p_wa_message_id;\s*if found then\s*return jsonb_build_object\('id', v_id, 'duplicate', true\)/.test(record) && /on conflict \(wa_message_id\) do nothing/.test(record))
ok('the clerk is whoever\'s WhatsApp number it arrived on', /wa_number_key\(p\.whatsapp\) = public\.wa_number_key\(v_business\)/.test(record))
ok('...else the person the account is allocated to', /if v_clerk is null and v_account is not null then[\s\S]*a\.assigned_to/.test(record))
ok('an echo of a message Raptor opened takes over that row instead of adding a second', /r\.source = 'raptor' and r\.wa_message_id is null/.test(record) && /interval '15 minutes'/.test(record))
ok('nothing is charged by the webhook (a charge for a message typed in WhatsApp is the firm\'s decision, not made)', !/account_fees|charge/i.test(record))
ok('only the server may record a message from Meta',
  /revoke all on function public\.whatsapp_record_message\([^)]*\) from public, anon, authenticated;/.test(schema)
  && /revoke all on function public\.whatsapp_record_status\(text, text\) from public, anon, authenticated;/.test(schema))
const match = lastFn('whatsapp_match_account')
ok('an account is found by the number\'s last nine digits, never a retired number', /c\.retired_at is null/.test(match) && /wa_number_key\(c\.value\) = public\.wa_number_key\(p_msisdn\)/.test(match))
ok('...the clerk\'s own account first, then an open one, then the one worked last',
  match.indexOf('a.assigned_to is not distinct from p_clerk') > 0
  && match.indexOf('a.assigned_to is not distinct from p_clerk') < match.indexOf("(a.book = 'closed') asc")
  && match.indexOf("(a.book = 'closed') asc") < match.indexOf('a.last_action_at desc'))
ok('...and by an index, not by reading every contact', /create index if not exists account_contacts_number_key_idx on public\.account_contacts \(public\.wa_number_key\(value\)\)/.test(schema))
const history = lastFn('account_whatsapp')
ok('an account\'s history is its own messages and any on a number it has on file', /m\.account_id = p_account\s+or right\(m\.msisdn, 9\) in \(/.test(history) && /c\.retired_at is null/.test(history))
const status = lastFn('whatsapp_record_status')
ok('a status only moves forward (a late "delivered" does not undo "read")', /p_status = 'failed' or coalesce\(\(v_rank ->> p_status\)::int, 0\) > coalesce\(\(v_rank ->> m\.status\)::int, 0\)/.test(status))
ok('Clear staging truncates the new table with the rest (Postgres refuses a truncate that leaves a referencing table out)',
  /public\.leave_records, ' \|\| 'public\.whatsapp_messages'/.test(schema.slice(schema.lastIndexOf('create or replace function public.clear_staging('))))

/* ---------- the row, and the mapper against the table in both directions ---------- */
const columns = [...table.slice(0, table.indexOf('constraint whatsapp_messages_direction_source')).matchAll(/^\s{2}([a-z_]+) (?:uuid|text|integer|timestamptz)/gm)].map((m) => m[1])
const rowFields = [...read('src/lib/whatsappMessages.ts').split('export interface WhatsAppRow')[1].split('}')[0].matchAll(/^\s+([a-z_]+):/gm)].map((m) => m[1])
check('WhatsAppRow names every column of the table, and nothing the table lacks', [...rowFields].sort(), [...columns].sort())
const selected = /\.select\(`([\s\S]*?)debtor_accounts/.exec(read('src/lib/whatsappHistory.ts'))?.[1].split(',').map((c) => c.trim()).filter(Boolean) ?? []
check('...and so does the Messages menu\'s select', [...selected].sort(), [...columns].sort())

const row = (over) => ({ id: 'm1', account_id: 'a1', direction: 'outbound', msisdn: '27824567890', body: 'Good day Piet', kind: 'text', document_name: null,
  template_name: null, source: 'raptor', message_count: 1, wa_message_id: null, business_number: null, clerk_id: 'u1', clerk_name: 'Nicole', status: 'sent',
  read_at: null, read_by: null, occurred_at: '2026-11-30T08:15:00Z', created_at: '2026-11-30T08:15:00Z', ...over })
const sentMsg = toWhatsAppMessage(row({}))
const gotMsg = toWhatsAppMessage(row({ id: 'm2', direction: 'inbound', source: 'debtor', body: 'I can pay on Friday', clerk_name: 'Nicole', status: 'received', occurred_at: '2026-11-30T09:00:00Z' }))

/* ---------- the firm's words ---------- */
check('the two titles, as the firm asked for them', [whatsAppTitle(sentMsg), whatsAppTitle(gotMsg)], ['WhatsApp Message Sent', 'WhatsApp Message Received'])
check('...which are the constants', [WHATSAPP_SENT_TITLE, WHATSAPP_RECEIVED_TITLE], ['WhatsApp Message Sent', 'WhatsApp Message Received'])
check('the number is written the way the account writes it', [localNumber('27824567890'), localNumber('447700900123')], ['082 456 7890', '+447700900123'])
check('the line beside the title: which number, and never the words', [whatsAppDetail(sentMsg), whatsAppDetail(gotMsg)], ['to 082 456 7890', 'from 082 456 7890'])
check('...how many where the clerk counted more than one, the letter, the template',
  whatsAppDetail(toWhatsAppMessage(row({ message_count: 2, kind: 'document', document_name: 'Section 129 notice (individual)', template_name: 'First reminder' }))),
  'to 082 456 7890 · 2 messages · with Section 129 notice (individual) · template: First reminder')
check('...and says where the words are the ones seen leaving WhatsApp', whatsAppDetail(toWhatsAppMessage(row({ source: 'app' }))), 'to 082 456 7890 · seen in WhatsApp')
check('a voice note opens to what it was, not to an empty box', whatsAppFullText(toWhatsAppMessage(row({ direction: 'inbound', source: 'debtor', kind: 'audio', body: '' }))), '(a voice note with no text -- it is in the WhatsApp chat)')

/* ---------- the timeline ---------- */
const timeline = buildTimeline(null, [], [], null, [], [], [sentMsg, gotMsg])
check('both are on the timeline, newest first', timeline.map((e) => e.title), ['WhatsApp Message Received', 'WhatsApp Message Sent'])
check('...the words are behind the row, not in its title', timeline.map((e) => e.body), ['I can pay on Friday', 'Good day Piet'])
check('...sent wears the WhatsApp colour, received the green of "the debtor made contact"', timeline.map((e) => e.actionCode), ['whatsapp_in', 'whatsapp'])
check('...who sent ours is named; the debtor\'s is not put in a clerk\'s name', timeline.map((e) => e.by ?? null), [null, 'Nicole'])
check('...and they survive "just what people wrote"', filterTimeline(timeline, false).length, 2)
check('an account with no WhatsApp has none', buildTimeline(null, [], [], null, [], []).length, 0)
ok('the inbound colour exists', /whatsapp_in: \{ icon: MessagesSquare, ring: 'bg-positive-50'/.test(read('src/pages/accounts/timelineStyle.ts')))

/* ---------- the account page ---------- */
const detail = strip(read('src/pages/accounts/AccountDetail.tsx'))
ok('the timeline is given the WhatsApp history', /statusChanges, waList\),\s*\[ledgers, workspace, account, statusChanges, waList\]/.test(detail))
ok('a message row always opens, however short, to its full text', /const message = entry\.body != null\s*const long = message \|\|/.test(detail) && /\{message && open && \(\s*<p data-testid="timeline-message-body"[\s\S]*?\{entry\.body\}/.test(detail))
ok('the account has a WhatsApp tab', /\{ id: 'WhatsApp', label: 'WhatsApp', count: waList\.length \}/.test(detail) && /tab === 'WhatsApp' && \(\s*<WhatsAppPanel messages=\{waList\}/.test(detail))
ok('arriving from the Messages menu lands on it', /cameForEmail \? 'Emails' : cameForWhatsApp \? 'WhatsApp' : 'Overview'/.test(detail))
ok('a history that cannot be read does not take the account down', (detail.match(/fetchAccountWhatsApp\([^)]*\)\.catch\(\(\) => \[\] as WhatsAppMessage\[\]\)/g) ?? []).length === 2)
const panel = strip(read('src/pages/accounts/WhatsAppPanel.tsx'))
ok('each number is its own chat, with a button back into that chat', /href=\{whatsAppLink\(chat\[0\]\.msisdn\)\} target="_blank"/.test(panel))
ok('opening the tab marks the debtor\'s messages read', /messages\.filter\(\(m\) => m\.direction === 'inbound' && !m\.readAt\)/.test(panel) && /if \(unread\.length\) onSeen\(unread\)/.test(panel))

/* ---------- what a press records ---------- */
const acct = strip(read('src/lib/accountWhatsApp.ts'))
ok('a press that sent something writes the message, with its words', /if \(input\.count > 0\) \{\s*await logWhatsAppSent\(\{[\s\S]*?body: input\.message\?\.text \?\? ''/.test(acct))
ok('...and no longer a note beside it (the message would be on the timeline twice)', acct.indexOf('await addNote(') > acct.indexOf('} else {') && (acct.match(/await addNote\(/g) ?? []).length === 1)
ok('a press that sent nothing is still noted', /body: whatsAppNote\(input\.number, 0\)/.test(acct))
const box = strip(read('src/pages/accounts/AccountWhatsApp.tsx'))
ok('the message is written in Raptor, so Raptor has the words', /<textarea rows=\{5\} value=\{text\} data-testid="whatsapp-text"/.test(box) && /href=\{whatsAppLink\(number\.wa, message\)\}/.test(box))
ok('the library\'s short messages are offered, filled in against the account', /<UseTemplate scope="collections" kind="sms" audience=\{audience\} values=\{values\}/.test(box))
ok('what is recorded is what was in the box at the press', /setAsking\(\{ number: number\.value, letter, text: message, templateName \}\)/.test(box))

/* ---------- the Messages menu ---------- */
const menu = strip(read('src/components/layout/MessagesMenu.tsx'))
ok('a debtor\'s WhatsApp is listed under the firm\'s title', /subject: WHATSAPP_RECEIVED_TITLE/.test(menu) && /\[\.\.\.crm, \.\.\.debtor, \.\.\.wa\]/.test(menu))
ok('...for the clerk whose WhatsApp it was sent to', /\.eq\('clerk_id', userId\)\s*\.is\('read_at', null\)/.test(strip(read('src/lib/whatsappHistory.ts'))))
ok('...and it goes to the account, on its WhatsApp tab', /to: m\.accountId \? `\/accounts\/\$\{m\.accountId\}\?whatsapp=/.test(menu))
ok('the chat is opened inside the click, before the navigation (afterwards it is a blocked pop-up)',
  menu.indexOf("window.open(item.chat, '_blank'") > 0 && menu.indexOf("window.open(item.chat, '_blank'") < menu.indexOf('navigate(item.to)'))
ok('it is looked for without anybody asking, and only while somebody is looking', /document\.visibilityState === 'visible'\) void loadWhatsApps\(\) \}, 60_000\)/.test(menu))

if (failures.length) { console.error(`check-whatsapp-messages: ${failures.length} failed, ${pass} passed\n  ✗ ${failures.join('\n  ✗ ')}`); process.exit(1) }
console.log(`check-whatsapp-messages: ${pass} passed, 0 failed`)
