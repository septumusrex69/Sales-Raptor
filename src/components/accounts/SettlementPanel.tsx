import { useEffect, useState } from 'react'
import { FileActions } from '../ui/FileActions'
import { blobFromUrl } from '../../lib/fileSave'
import { FileText, Loader2, Mail, Paperclip } from 'lucide-react'
import { Card } from '../ui/Card'
import { Modal, FormField, inputClass } from '../ui/Modal'
import { rand, readRand } from '../../lib/money'
import { formatDate } from '../../data/mockData'
import { firmToday } from '../../lib/dateLabels'
import {
  SETTLEMENT_STATE_LABEL, isPaidInFull, writtenOff, type Settlement, type SettlementBreakdown,
} from '../../lib/settlement'
import {
  approveSettlement, closeAsSettled, closeSettlementOffer, fetchPinnableEmails, fetchSettlementBreakdown,
  fetchSettlementProof, fetchSettlementQuote, proposeSettlement, proposeSettlementDiscount, type PinnableEmail,
  type SettlementProof,
} from '../../lib/settlementApi'
import { nudgeWorkflowsForAccount } from '../../lib/accountRun'
import { settlementProposalRefusal } from '../../lib/settlementProposalLetter'
import { documentUrl, uploadDocument } from '../../lib/accountWorkspace'
import { AmountInput } from '../ui/AmountInput'

/**
 * THE SETTLEMENT ON AN ACCOUNT: the debtor's offer, the client's answer, and whether it was paid.
 *
 * THE FIRM'S CALL SCRIPT IS THE SHAPE OF THIS PANEL. A collector may put an offer UP -- "either put
 * a debtor's offer up for approval, or get an approved offer paid before it expires" -- and may
 * quote only an approved one. The client's yes is recorded by a liaison, in writing ("it goes in
 * writing or it did not happen"), with an expiry. Paid in full by then, a PERSON closes the account
 * as settled; the firm ruled that nothing closes an account by itself.
 *
 * EVERY RULE IS ALSO THE DATABASE'S. The buttons are drawn off the same ticks the functions ask
 * (settlement.approve, payment.record), so a button shown here is not refused there -- but the
 * refusal is the database's, and this panel only spares somebody the trip.
 */
export function SettlementPanel({
  accountId, settlement, balance, open, canApprove, canClose, userId, nameOf, onChange, onSendProposal, onTellClientDefault,
}: {
  accountId: string
  settlement: Settlement | null
  /** The balance owed today -- what a new offer's saving is measured from. */
  balance: number | undefined
  /** False on a closed account: nothing new can be put up on it. */
  open: boolean
  /** settlement.approve: record the client's yes, decline, extend. */
  canApprove: boolean
  /** Administrator or this client's liaison -- what settle_account asks since S15 (may_close_account). */
  canClose: boolean
  userId: string | null
  nameOf: (id: string | null) => string | null
  onChange: () => void
  /**
   * OPEN THE COMPOSE BOX WITH THE PROPOSAL LETTER ATTACHED (S22 · Raptor H20). The account page owns the compose box
   * -- it is the one path that sends from the liaison's mailbox, files the message and raises item 1(a) -- so this
   * panel hands it the offer and the engine's figures and the page draws and attaches the letter.
   */
  onSendProposal?: (s: Settlement, b: SettlementBreakdown) => Promise<void>
  /** Open a message to the CLIENT saying the settlement was not honoured (Stephan, 3 Dec). */
  onTellClientDefault?: (s: Settlement) => void
}) {
  const [dialog, setDialog] = useState<'propose' | 'approve' | 'declined' | 'withdrawn' | 'settle' | null>(null)
  const s = settlement
  const live = !!s && (s.state === 'proposed' || s.state === 'approved' || s.state === 'lapsed')
  if (!s && !open) return null

  const done = () => { setDialog(null); onChange() }
  /* THE CLIENT'S ANSWER GOES TO THE DEBTOR NOW (S22): recording it starts the accepted / counter / declined
     workflow in the database, and this sends its day-0 email straight away instead of at the morning run --
     the debtor has a date to pay by, and a day's silence is a day off it. Fire and forget: the sweep is the
     backstop. */
  const answered = () => { done(); void nudgeWorkflowsForAccount(accountId).catch(() => {}) }
  const paid = isPaidInFull(s)
  const mayWithdraw = !!s && (canApprove || (s.state === 'proposed' && s.proposedBy === userId))

  return (
    <Card>
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-[11px] uppercase tracking-wide text-slate-400">Settlement</h3>
        {s && live && (
          <span className={`text-[11px] font-medium ${s.state === 'approved' ? 'text-emerald-700'
            : s.state === 'lapsed' ? 'text-[var(--c-rust-deep)]' : 'text-slate-500'}`}>
            {SETTLEMENT_STATE_LABEL[s.state]}
          </span>
        )}
      </div>

      {!live && (
        <>
          {s && (
            <p className="text-xs text-slate-500 mb-2">
              Last offer: {rand(s.amount)}, {SETTLEMENT_STATE_LABEL[s.state].toLowerCase()}
              {s.closedAt ? ` on ${formatDate(s.closedAt)}` : ''}
              {s.closedReason ? ` — ${s.closedReason}` : ''}
            </p>
          )}
          {/* PAYMENT DEFAULT (Stephan, 3 Dec): the client approved it, the debtor's payment was reversed, and "the
              client needs to be informed". The card says what it means for the balance and offers the message. */}
          {s?.state === 'defaulted' && (
            <div data-testid="settlement-defaulted" className="mb-2 rounded-lg border border-[var(--c-rust)]/30 bg-[var(--c-rust)]/5 px-3 py-2">
              <p className="text-xs font-medium text-[var(--c-rust-deep)]">
                Payment default. The settlement was not honoured, so the full balance is owing again.
              </p>
              {onTellClientDefault && (
                <button type="button" data-testid="settlement-tell-client" onClick={() => onTellClientDefault(s)}
                  className="mt-1 text-xs font-medium text-[var(--c-steel)] hover:underline">
                  Tell the client
                </button>
              )}
            </div>
          )}
          {open && (
            <>
              <p className="text-xs text-slate-500">
                A settlement is the client’s figure to accept. Put the debtor’s offer up and the
                liaison takes it to the client.
              </p>
              <button type="button" onClick={() => setDialog('propose')}
                className="mt-2 text-xs font-medium text-[var(--c-steel)] hover:underline">
                Put an offer up for approval
              </button>
            </>
          )}
        </>
      )}

      {s && live && (
        <div className="space-y-1.5 text-sm">
          <Row label={s.state === 'proposed' ? 'Offered' : 'Settle for'} value={rand(s.amount)} strong />
          <Row label="Instead of" value={rand(s.balanceAtOffer)} note={`the balance on ${formatDate(s.balanceAsAt)}`} />
          <Row label="Written off" value={rand(s.saving)} />
          {s.expiresOn && (
            <Row label={s.state === 'lapsed' ? 'Lapsed on' : 'Must be paid by'} value={formatDate(s.expiresOn)} />
          )}
          {s.state !== 'proposed' && (
            <Row label="Received towards it" value={`${rand(s.paidToward)} of ${rand(s.amount)}`} />
          )}

          {s.state === 'proposed' && canApprove && (
            <ProposalFigures settlement={s} onSend={onSendProposal} />
          )}
          {s.state === 'proposed' && (
            <p className="text-[11px] text-slate-400">
              Put up by {nameOf(s.proposedBy) ?? 'somebody'} on {formatDate(s.proposedAt)}
              {s.proposalNote ? ` — ${s.proposalNote}` : ''}. Not to be quoted until the client approves it.
            </p>
          )}
          {s.state === 'approved' && (
            <p className="text-[11px] text-slate-400">
              Approved {s.approvedAt ? formatDate(s.approvedAt) : ''} — {s.approvalEvidence}.
              One payment, in full, into the trust account. A part payment does not settle it.
            </p>
          )}
          {(s.state === 'approved' || s.state === 'lapsed' || s.status === 'paid') && <ProofLine settlementId={s.id} />}
          {s.state === 'lapsed' && (
            <p className="text-[11px] text-[var(--c-rust-deep)]">
              The full balance is owing again. Only the client can revive it.
            </p>
          )}

          <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1">
            {paid && canClose && (
              <button type="button" onClick={() => setDialog('settle')}
                className="text-xs font-semibold text-emerald-700 hover:underline">
                Paid — close as settled
              </button>
            )}
            {canApprove && (
              <button type="button" onClick={() => setDialog('approve')}
                className="text-xs font-medium text-[var(--c-steel)] hover:underline">
                {s.state === 'proposed' ? 'The client approved it'
                  : s.state === 'lapsed' ? 'The client approved it again' : 'Change or extend'}
              </button>
            )}
            {canApprove && s.state === 'proposed' && (
              <button type="button" onClick={() => setDialog('declined')}
                className="text-xs font-medium text-[var(--c-steel)] hover:underline">
                The client declined
              </button>
            )}
            {mayWithdraw && (
              <button type="button" onClick={() => setDialog('withdrawn')}
                className="text-xs font-medium text-slate-500 hover:underline">
                Withdraw
              </button>
            )}
          </div>
        </div>
      )}

      {dialog === 'propose' && (
        <ProposeModal accountId={accountId} balance={balance} onClose={() => setDialog(null)} onDone={done} />
      )}
      {dialog === 'approve' && s && (
        <ApproveModal settlement={s} onClose={() => setDialog(null)} onDone={answered}
          userId={userId} userName={nameOf(userId)} />
      )}
      {(dialog === 'declined' || dialog === 'withdrawn') && s && (
        <CloseOfferModal settlement={s} as={dialog} onClose={() => setDialog(null)} onDone={dialog === 'declined' ? answered : done} />
      )}
      {dialog === 'settle' && s && (
        <SettleModal settlement={s} onClose={() => setDialog(null)} onDone={done} />
      )}
    </Card>
  )
}

/**
 * WHAT THE OFFER WOULD PAY, BY THE ENGINE -- "an automatic calculation" (Stephan, 18 Nov). Shown to whoever records
 * the client's answer, because it is what they will be asked: "what do I get out of it?" The figures are
 * settlement_breakdown's, i.e. preview_allocation's, so the card, the letter and the payover say one thing.
 */
function ProposalFigures({ settlement, onSend }: {
  settlement: Settlement
  onSend?: (s: Settlement, b: SettlementBreakdown) => Promise<void>
}) {
  const [b, setB] = useState<SettlementBreakdown | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    setB(null); setError(null)
    fetchSettlementBreakdown(settlement.id)
      .then((r) => { if (alive) setB(r) })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : String(e)) })
    return () => { alive = false }
  }, [settlement.id, settlement.amount])
  if (error) return <p className="text-[11px] text-[var(--c-rust-deep)]">{error}</p>
  if (!b) return <p className="text-[11px] text-slate-400"><Loader2 size={11} className="inline animate-spin" /> Working out what it would pay…</p>
  const off = writtenOff(b)
  const refusal = settlementProposalRefusal(b)
  return (
    <div className="mt-1 rounded-lg bg-slate-50 px-3 py-2 space-y-1" data-testid="settlement-figures">
      <p className="text-[11px] uppercase tracking-wide text-slate-400">If the client accepts</p>
      <Row label="The client receives" value={rand(b.toClient)} strong
        note={`${rand(b.toCapital)} to capital, less ${rand(b.commission + b.commissionVat)} commission and VAT`} />
      <Row label="We take" value={rand(b.bfTakes)} note="fees, interest and commission" />
      <Row label="Written off" value={rand(off.total)}
        note={`${rand(off.byClient)} capital by the client, ${rand(off.byFirm)} fees and interest by us`} />
      {refusal && <p className="text-[11px] text-[var(--c-rust-deep)]" data-testid="settlement-excess">{refusal}</p>}
      {onSend && !refusal && (
        <button type="button" disabled={busy} data-testid="settlement-send-proposal"
          onClick={async () => {
            setBusy(true); setError(null)
            try { await onSend(settlement, b) } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
            finally { setBusy(false) }
          }}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--c-steel)] hover:underline disabled:opacity-50">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Mail size={12} />} Send the proposal to the client
        </button>
      )}
    </div>
  )
}

function Row({ label, value, note, strong }: { label: string; value: string; note?: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-slate-500">
        {label}
        {note && <span className="block text-[11px] text-slate-400">{note}</span>}
      </span>
      <span className={`tabular-nums shrink-0 ${strong ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{value}</span>
    </div>
  )
}

/** The shared tail of every dialog here: what went wrong, and the two buttons. */
function Footer({ busy, error, ready, label, onClose, onGo }: {
  busy: boolean; error: string | null; ready: boolean; label: string
  onClose: () => void; onGo: () => void
}) {
  return (
    <div className="space-y-2">
      {error && <p className="text-sm text-rose-700">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose}
          className="px-3 py-2 rounded-lg text-sm text-slate-600 hover:bg-slate-50">Cancel</button>
        <button type="button" disabled={!ready || busy} onClick={onGo}
          className="px-4 py-2 rounded-lg text-sm font-medium bg-navy-950 text-white disabled:opacity-50 inline-flex items-center gap-2">
          {busy && <Loader2 size={14} className="animate-spin" />}
          {label}
        </button>
      </div>
    </div>
  )
}

/** Runs one call, keeping the dialog open with the database's own words if it refuses. */
function useCall(onDone: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null)
    try { await fn(); onDone() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  return { busy, error, run }
}

/* A decimal comma is the cents (readRand): "1 500,00" used to be offered as R150 000. */
const parseAmount = (text: string) => readRand(text) ?? NaN

/**
 * PUT AN OFFER UP -- AS A FIGURE, OR AS A DISCOUNT (Stephan, 18 Nov: "Settlement should also be able to be proposed,
 * for example, like 10% settlement discount"). The discount is worked out by the DATABASE on what can actually be
 * collected (settlement_quote / propose_settlement_discount), not on the balance shown here, which can count fees
 * the engine cannot take; the box shows that figure so the collector quotes nothing they have not seen.
 */
function ProposeModal({ accountId, balance, onClose, onDone }: {
  accountId: string; balance: number | undefined; onClose: () => void; onDone: () => void
}) {
  const [mode, setMode] = useState<'amount' | 'discount'>('amount')
  const [amount, setAmount] = useState('')
  const [pct, setPct] = useState('')
  const [note, setNote] = useState('')
  const [collectable, setCollectable] = useState<number | null>(null)
  const { busy, error, run } = useCall(onDone)
  useEffect(() => {
    let live = true
    void fetchSettlementQuote(accountId).then((q) => { if (live) setCollectable(q) }).catch(() => {})
    return () => { live = false }
  }, [accountId])
  /* What the offer is measured against: what can be collected where the database has said, else the balance. */
  const owed = collectable ?? balance ?? 0
  const p = parseAmount(pct)
  const n = mode === 'discount' ? Math.round(owed * (1 - p / 100) * 100) / 100 : parseAmount(amount)
  const valid = mode === 'discount' ? p > 0 && p < 100 && owed > 0 : n > 0 && n < owed
  const tab = (m: 'amount' | 'discount', label: string) => (
    <button type="button" onClick={() => setMode(m)} aria-pressed={mode === m}
      className={`rounded-lg border px-2.5 py-1 text-[12.5px] ${mode === m ? 'border-navy-900 bg-navy-900 text-white' : 'border-slate-200 text-slate-600'}`}>
      {label}
    </button>
  )
  return (
    <Modal title="Put an offer up for approval" subtitle="The client decides. Nobody quotes it until they do." onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          Can be collected today: <span className="font-medium tabular-nums">{rand(owed)}</span>
          {collectable !== null && balance !== undefined && Math.abs(collectable - balance) >= 0.01 && (
            <span className="block text-[11px] text-slate-400">The balance on the account reads {rand(balance)}; the offer is measured against what can actually be collected.</span>
          )}
        </p>
        <div className="flex gap-2">{tab('amount', 'An amount')}{tab('discount', 'A discount %')}</div>
        {mode === 'amount' ? (
          <FormField label="What the debtor offers to pay, once, in full" required>
            <AmountInput className={inputClass} inputMode="decimal" value={amount} autoFocus
              onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 18000" />
          </FormField>
        ) : (
          <FormField label="Discount on what can be collected" required>
            <input className={inputClass} inputMode="decimal" value={pct} autoFocus data-testid="settlement-discount"
              onChange={(e) => setPct(e.target.value)} placeholder="e.g. 10" />
          </FormField>
        )}
        {mode === 'amount' && amount.trim() !== '' && !valid && (
          <p className="text-xs text-[var(--c-rust-deep)]">
            {n >= owed ? 'That is all that can be collected or more — a payment in full, not a settlement.' : 'Type an amount.'}
          </p>
        )}
        {valid && (
          <p className="text-xs text-slate-500">
            {mode === 'discount' && <>The debtor would pay <span className="font-medium tabular-nums">{rand(n)}</span>. </>}
            Written off if accepted: <span className="tabular-nums">{rand(Math.round((owed - n) * 100) / 100)}</span>, shared
            between the client and us in proportion to what each is owed.
          </p>
        )}
        <FormField label="Note for the liaison">
          <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Offered on the call; can pay from a pension payout" />
        </FormField>
        <Footer busy={busy} error={error} ready={valid} label="Put it up" onClose={onClose}
          onGo={() => run(() => mode === 'discount'
            ? proposeSettlementDiscount(accountId, p, note)
            : proposeSettlement(accountId, n, owed, note))} />
      </div>
    </Modal>
  )
}

/**
 * THE PROOF, ON THE PANEL: the client's email (opened in place) or the document (downloaded). Read by
 * the settlement, so it is the writing the approval was recorded against and nothing else.
 */
function ProofLine({ settlementId }: { settlementId: string }) {
  const [proof, setProof] = useState<SettlementProof | null>(null)
  const [showEmail, setShowEmail] = useState(false)
  useEffect(() => {
    let live = true
    void fetchSettlementProof(settlementId).then((p) => { if (live) setProof(p) }).catch(() => {})
    return () => { live = false }
  }, [settlementId])
  if (!proof || (!proof.email && !proof.document)) {
    return proof ? <p className="text-[11px] text-amber-700" data-testid="settlement-no-proof">No acceptance on file: approved before Raptor asked for one.</p> : null
  }
  return (
    <div className="text-[11.5px]" data-testid="settlement-proof">
      {proof.email && (
        <>
          <button type="button" onClick={() => setShowEmail((v) => !v)}
            className="inline-flex items-center gap-1 font-medium text-[var(--c-steel)] hover:underline">
            <Mail size={12} /> The client&rsquo;s acceptance: {proof.email.subject ?? '(no subject)'}, {formatDate(proof.email.occurredAt)}
          </button>
          {showEmail && (
            <div className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded border border-slate-200 bg-slate-50 p-2 text-[12px] text-slate-700">
              {proof.email.from ? `From ${proof.email.from}\n\n` : ''}{proof.email.body ?? ''}
            </div>
          )}
        </>
      )}
      {proof.document && (
        /* Open or Download, each its own press (the firm, 19 Oct). It used to send this page itself
           to the file. */
        <FileActions name={proof.document.name} testId="settlement-acceptance"
          label={<span className="inline-flex items-center gap-1 font-medium text-[var(--c-steel)]"><FileText size={12} /> The client&rsquo;s acceptance: {proof.document.name}</span>}
          openUrl={() => documentUrl(proof.document!.storagePath, proof.document!.name, { inline: true })}
          fetchFile={async () => blobFromUrl(await documentUrl(proof.document!.storagePath, proof.document!.name))} />
      )}
    </div>
  )
}

function ApproveModal({ settlement, onClose, onDone, userId, userName }: {
  settlement: Settlement; onClose: () => void; onDone: () => void
  userId: string | null; userName: string | null
}) {
  const [amount, setAmount] = useState(String(settlement.amount))
  const [expires, setExpires] = useState(settlement.state === 'approved' && settlement.expiresOn ? settlement.expiresOn : '')
  const [note, setNote] = useState('')
  /*
   * THE PROOF IS REQUIRED, AND IT IS THE WRITING ITSELF (the firm, 11 Oct): pin the client's email
   * from this account's Emails, or upload the document to its Documents. Extending one already
   * proven may leave both empty -- it keeps what it has.
   */
  const [how, setHow] = useState<'email' | 'upload'>('email')
  const [emails, setEmails] = useState<PinnableEmail[] | null>(null)
  const [emailId, setEmailId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [existing, setExisting] = useState(false)
  useEffect(() => {
    void fetchPinnableEmails(settlement.accountId).then(setEmails).catch(() => setEmails([]))
    void fetchSettlementProof(settlement.id).then((p) => setExisting(!!p.email || !!p.document)).catch(() => {})
  }, [settlement.accountId, settlement.id])
  const { busy, error, run } = useCall(onDone)
  const n = parseAmount(amount)
  const today = firmToday()
  const hasProof = (how === 'email' && !!emailId) || (how === 'upload' && !!file) || existing
  const valid = n > 0 && n < settlement.balanceAtOffer && expires >= today && hasProof
  return (
    <Modal title="Record the client’s approval" subtitle="The figure becomes one collectors may quote, until the expiry." onClose={onClose}>
      <div className="space-y-3">
        {/* A DIFFERENT FIGURE IS THE CLIENT'S COUNTER OFFER (S22): the debtor is sent the counter-offer letter, and
            paying it in full by the date is their acceptance (Stephan's choice). */}
        <FormField label="The figure the client accepts — change it if they made a counter offer" required>
          <AmountInput className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </FormField>
        <p className="text-xs text-slate-500">
          Against {rand(settlement.balanceAtOffer)} on {formatDate(settlement.balanceAsAt)}
          {n > 0 && n < settlement.balanceAtOffer ? ` — ${rand(settlement.balanceAtOffer - n)} written off` : ''}.
          {settlement.state === 'proposed' && n > 0 && Math.abs(n - (settlement.offeredAmount ?? settlement.amount)) >= 0.005 && (
            <span className="block font-medium text-[var(--c-gold-deep)]" data-testid="settlement-counter">
              A counter offer: the debtor offered {rand(settlement.offeredAmount ?? settlement.amount)}. They are sent the
              counter-offer letter, and paying {rand(n)} in full by the date accepts it.
            </span>
          )}
          {settlement.state === 'proposed' && !(n > 0 && Math.abs(n - (settlement.offeredAmount ?? settlement.amount)) >= 0.005) && (
            <span className="block">The debtor is emailed that their offer was accepted, with the letter, free.</span>
          )}
        </p>
        <FormField label="Must be paid by" required>
          <input type="date" className={inputClass} min={today} value={expires} onChange={(e) => setExpires(e.target.value)} />
        </FormField>
        <div className="space-y-2" data-testid="settlement-proof-pick">
          <div className="text-xs font-medium text-slate-600">
            The client&rsquo;s acceptance {existing ? <span className="font-normal text-slate-400">(already on file; add another only to replace it)</span> : <span className="text-negative-600">*</span>}
          </div>
          <div className="flex gap-2 text-[12.5px]">
            <button type="button" onClick={() => setHow('email')} aria-pressed={how === 'email'}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 ${how === 'email' ? 'border-navy-900 bg-navy-900 text-white' : 'border-slate-200 text-slate-600'}`}>
              <Mail size={12} /> Pin their email
            </button>
            <button type="button" onClick={() => setHow('upload')} aria-pressed={how === 'upload'}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 ${how === 'upload' ? 'border-navy-900 bg-navy-900 text-white' : 'border-slate-200 text-slate-600'}`}>
              <Paperclip size={12} /> Upload the document
            </button>
          </div>
          {how === 'email' ? (
            emails === null ? <Loader2 size={14} className="animate-spin text-slate-400" />
              : emails.length === 0 ? (
                <p className="text-[12px] text-slate-500">No email is on this account yet. Upload the document, or file the client&rsquo;s reply to this account from Mail first.</p>
              ) : (
                <select aria-label="The client's email" className={inputClass} value={emailId} onChange={(e) => setEmailId(e.target.value)}>
                  <option value="">Choose the email…</option>
                  {emails.map((e) => (
                    <option key={e.id} value={e.id}>
                      {formatDate(e.occurredAt)} · {e.direction === 'in' ? 'from' : 'to'} {e.from ?? (e.correspondent === 'client' ? 'the client' : 'the debtor')} · {e.subject ?? '(no subject)'}
                    </option>
                  ))}
                </select>
              )
          ) : (
            <input type="file" aria-label="The acceptance document" accept=".pdf,image/*,.eml,.msg,.doc,.docx"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-[12.5px]" />
          )}
          <p className="text-[11px] text-slate-400">Kept on this account&rsquo;s {how === 'email' ? 'Emails' : 'Documents'} and linked from the settlement and the client&rsquo;s file. In writing, or it did not happen.</p>
        </div>
        <FormField label="Note (optional)">
          <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Agreed by phone first, confirmed in writing" />
        </FormField>
        <Footer busy={busy} error={error} ready={valid} label="Record approval" onClose={onClose}
          onGo={() => run(async () => {
            let documentId: string | null = null
            if (how === 'upload' && file) {
              /* No fee: saving a document charges nothing since the firm removed the perusal of
                 documents fee (S10, 21 Oct) -- and this is the client's paper, not the debtor's. */
              const up = await uploadDocument({
                accountId: settlement.accountId, file, kind: 'Correspondence',
                uploadedBy: userId, uploadedByName: userName,
              })
              documentId = up.document.id
            }
            await approveSettlement(settlement.id, expires, n, {
              emailId: how === 'email' && emailId ? emailId : null, documentId, note: note.trim() || null,
            })
          })} />
      </div>
    </Modal>
  )
}

function CloseOfferModal({ settlement, as, onClose, onDone }: {
  settlement: Settlement; as: 'declined' | 'withdrawn'; onClose: () => void; onDone: () => void
}) {
  const [reason, setReason] = useState('')
  const { busy, error, run } = useCall(onDone)
  return (
    <Modal title={as === 'declined' ? 'The client declined' : 'Withdraw the offer'} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          The offer of {rand(settlement.amount)} closes. The full balance stays owing.
        </p>
        <FormField label="Why" required>
          <input className={inputClass} value={reason} autoFocus onChange={(e) => setReason(e.target.value)}
            placeholder={as === 'declined' ? 'e.g. Client wants at least 80%' : 'e.g. Debtor withdrew the offer'} />
        </FormField>
        <Footer busy={busy} error={error} ready={reason.trim().length > 0}
          label={as === 'declined' ? 'Record the decline' : 'Withdraw'} onClose={onClose}
          onGo={() => run(() => closeSettlementOffer(settlement.id, as, reason))} />
      </div>
    </Modal>
  )
}

function SettleModal({ settlement, onClose, onDone }: {
  settlement: Settlement; onClose: () => void; onDone: () => void
}) {
  const { busy, error, run } = useCall(onDone)
  return (
    <Modal title="Close the account as settled" onClose={onClose}>
      <div className="space-y-3 text-sm text-slate-700">
        <p>
          {rand(settlement.paidToward)} has reached the trust account against an approved settlement of
          {' '}{rand(settlement.amount)}. Closing ends the account as <span className="font-medium">settled</span>,
          stops every workflow on it, and the rest of the balance is the compromise the client agreed.
        </p>
        <Footer busy={busy} error={error} ready label="Close as settled" onClose={onClose}
          onGo={() => run(() => closeAsSettled(settlement.id))} />
      </div>
    </Modal>
  )
}
