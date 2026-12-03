/**
 * A reversal on an account closed as paid up or settled asks what happens to the account (Raptor H22).
 *
 * Stephan, 2 Dec: "it should ask you, do you want to put this account back or should it remain closed? And reason."
 * The payment that paid an account up is reversed; what it paid is owing again on an account that still says paid up.
 *
 * Held here: when the box asks; that the database takes the decision only after a reversal, only from somebody who
 * may reverse, only with a reason; that putting it back stops the paid-up letter; and that the box cannot be pressed
 * until the question is answered. e2e/payment-reverse asks the real page.
 *
 *   node --experimental-strip-types --import ./scripts/qa/tsresolve.mjs scripts/qa/check-closed-after-reversal.mjs
 */
import fs from 'node:fs'

let failed = 0
let passed = 0
function ok(name, actual) {
  if (actual === true) passed++
  else { failed++; console.log(`FAIL ${name}`) }
}

/* paymentReverse.ts imports the Supabase client, so the rule is read back as text and run from it. */
const lib = fs.readFileSync('src/lib/paymentReverse.ts', 'utf8')
const rule = /export function asksAboutClosedAccount\([^)]*\): boolean \{\s*return ([^\n]+)\n\}/.exec(lib)
ok('the rule is there', !!rule)
const asks = rule ? new Function('t', `return ${rule[1]}`) : () => null
ok('an approved payment on a paid-up account asks', asks({ approved: true, closedAs: 'paid_up' }) === true)
ok('...and on a settled one', asks({ approved: true, closedAs: 'settled' }) === true)
ok('one still waiting for approval never came off the debt, so nothing is asked', asks({ approved: false, closedAs: 'paid_up' }) === false)
ok('an open account is not asked about', asks({ approved: true, closedAs: null }) === false)
ok('only paid up and settled count as closed here',
  /closedAs: endedAs === 'paid_up' \|\| endedAs === 'settled' \? endedAs : null/.test(lib))

const sql = fs.readFileSync('supabase/schema.sql', 'utf8')
const at = sql.lastIndexOf('create or replace function public.closed_account_after_reversal(')
const fn = at < 0 ? '' : sql.slice(at, sql.indexOf('end $$;', at))
ok('closed_account_after_reversal is in the schema', fn.length > 800)
ok('...for somebody who may reverse a payment', /if not public\.has_capability\('payment\.reverse'\)/.test(fn))
ok('...with a reason', /if v_why is null then\s+raise exception 'Say why\.'/.test(fn))
ok('...on an account closed as paid up or settled only', /v_a\.ended_as not in \('paid_up', 'settled'\)/.test(fn))
const guard = fn.indexOf('No payment on this account has been reversed since it was closed')
ok('...and only once a payment on it HAS been reversed, before anything is changed',
  guard > 0 && guard < fn.indexOf('set ended_as = null'))
ok('putting it back clears the ending', /set ended_as = null, ended_on = null, ended_reason = null/.test(fn))
ok('...and stops the paid-up letter', fn.indexOf('stop_workflows_on_close(p_account') > fn.indexOf('set ended_as = null'))
ok('either answer is written on the account', (fn.match(/insert into public\.account_notes/g) ?? []).length === 2)

const box = fs.readFileSync('src/components/finance/ReversePaymentModal.tsx', 'utf8')
ok('the box starts with no answer chosen', /useState<boolean \| null>\(null\)/.test(box))
ok('...and cannot be pressed until there is one, with its reason',
  /disabled=\{busy \|\| !reason\.trim\(\) \|\| \(asks && \(putBack === null \|\| !accountReason\.trim\(\)\)\)\}/.test(box))
ok('the decision is sent after the reversal, not before',
  box.indexOf('reversePayment(row.paymentId, why))') > 0
  && box.indexOf('reversePayment(row.paymentId, why))') < box.indexOf('decideClosedAccount(row.accountId, putBack, accountReason.trim())'))
ok('...and a failure there says the payment WAS reversed', /The payment WAS reversed/.test(box))

/* Raptor H22, 3 Dec: closing raised "Remove the credit bureau listing"; the debt is owed again, so the listing stands. */
ok('a put-back withdraws the task to remove the credit bureau listing, with the reason',
  /update public\.tasks t\s+set status = 'Cancelled'/.test(fn) && /so the listing stands/.test(fn)
  && /t\.title like 'Remove the credit bureau listing on %'/.test(fn) && /t\.status in \('Not Started', 'In Progress'\)/.test(fn))
ok('...only on the put-back, never where the account remains closed',
  fn.indexOf("update public.tasks t") > fn.indexOf('if p_put_back then') && fn.indexOf("update public.tasks t") < fn.lastIndexOf('else'))
ok('...and says so where the listing was ALREADY removed, because that cannot be undone from here', /ALREADY REMOVED after the close/.test(fn))

/* Stephan, 3 Dec: "A settlement whose payment bounced should read payment default, and it should be back ... the
   client needs to be informed." */
ok('a settled account put back closes its settlement as a payment default, never back to approved',
  /if v_a\.ended_as = 'settled' then[\s\S]*?set status = 'defaulted'[\s\S]*?where s\.account_id = p_account and s\.status = 'paid'/.test(fn)
  && !/set status = 'approved'/.test(fn))
ok('...says why', /closed_reason = 'Payment default: a payment towards it was reversed \(' \|\| v_why \|\| '\)'/.test(fn))
ok('...and gives somebody the job of telling the client: the liaison, or whoever put it back',
  /'Tell ' \|\| coalesce\(v_client, 'the client'\) \|\| ' the settlement on '/.test(fn) && /coalesce\(v_liaison, auth\.uid\(\)\)/.test(fn))
ok('the table allows the status and makes it say why',
  /check \(status in \('proposed', 'approved', 'declined', 'withdrawn', 'paid', 'defaulted'\)\)/.test(sql)
  && /status not in \('declined', 'withdrawn', 'paid', 'defaulted'\)\s+or \(closed_at is not null/.test(sql))
{
  const { SETTLEMENT_STATE_LABEL, settlementDefaultMessage } = await import('../../src/lib/settlement.ts')
  const { clientPosition } = await import('../../src/lib/clientPosition.ts')
  ok('the card heads it in his words', SETTLEMENT_STATE_LABEL.defaulted === 'Payment default')
  const msg = settlementDefaultMessage({ debtor: 'T Mokoena', reference: 'DRC0001', amount: 'R 1 500.00', instead: 'R 3 000.00', approvedOn: '28 Nov 2026' })
  ok('the client is told the four things he named, in order',
    msg.indexOf('offered to settle') > 0 && msg.indexOf('offered to settle') < msg.indexOf('You approved that settlement on 28 Nov 2026')
    && msg.indexOf('You approved') < msg.indexOf('has been reversed') && msg.indexOf('has been reversed') < msg.indexOf('payment default')
    && msg.indexOf('payment default') < msg.indexOf('the full balance is owing again'))
  ok('...in paragraphs, with the account and both figures', msg.split('\n\n').length === 6 && /DRC0001/.test(msg) && /R 1 500\.00/.test(msg) && /R 3 000\.00/.test(msg))
  const panel = fs.readFileSync('src/components/accounts/SettlementPanel.tsx', 'utf8')
  ok('the card says the balance is owing again and offers the message', /s\?\.state === 'defaulted'/.test(panel)
    && /the full balance is owing again/.test(panel) && /onTellClientDefault\(s\)/.test(panel))
  const page = fs.readFileSync('src/pages/accounts/AccountDetail.tsx', 'utf8')
  const at = page.indexOf('onTellClientDefault={')
  ok('...addressed to the CLIENT, from the account\'s own compose box', at > 0 && /setComposeTo\(client\?\.email \?\? ''\)/.test(page.slice(at, at + 1600)))
  let pos = null
  try { pos = clientPosition({ status: 'Active: Activated', settlement: 'defaulted' }) } catch { pos = 'threw' }
  ok(`a payment default is a Broken arrangement on the client's report (got ${pos})`, pos === 'broken_arrangement')
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
