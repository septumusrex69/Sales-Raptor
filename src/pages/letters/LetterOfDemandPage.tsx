import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Download, FileText, Link2, RotateCcw, Search, Send, X } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { Modal, inputClass } from '../../components/ui/Modal'
import { useAuth } from '../../store/AuthContext'
import { useAppStore } from '../../store/AppStore'
import { supabase } from '../../lib/supabase'
import { clockNow } from '../../lib/clock'
import { emailBodyHtml } from '../../lib/emailStyle'
import { recordSentEmail } from '../../lib/accountEmails'
import { uploadDocument } from '../../lib/accountWorkspace'
import { uploadClientDocument } from '../../lib/clientDocuments'
import { saveFile } from '../../lib/fileSave'
import {
  PLACEHOLDERS, amountDue, coveringEmail, debtorDisplayName, demandDocument, documentText, fileName, fillFromAccount,
  formatAmount, freshLetter, maySendFromCentral, missingFor, parseAmount, rankClients, sendBlockers,
  type DebtorChoice, type LetterFirm, type LetterState,
} from '../../lib/letterOfDemand'
import { letterPdfBytes } from '../../lib/letterAttachment'
import { defaultOf, fetchLetterheads, type Letterhead } from '../../lib/letterheads'
import { A4_LETTERHEAD, type LetterDocument } from '../../lib/letterDocument'
import { toBase64 } from '../../lib/letterPdf'
import { fetchFirmSettings } from '../../lib/firmSettings'
import { drawPages } from '../../components/letters/PreviewPdf'
import { needsPaidLetter } from '../../lib/clientQuotes'
import { claimDemandLetter, fetchPaidLetters, type PaidLetters } from '../../lib/clientQuotesApi'

/**
 * THE LETTER OF DEMAND BUILDER, IN RAPTOR (S13 · Raptor · Handover 16, Ryno, 3 Nov).
 *
 * Opened from "New letter" on the Clients list and on a client's page. Ryno's own page, carried over: the
 * form on the left, the letter on the right, updating as you type. What Raptor adds is where the details
 * can come from (a client and a debtor found as you type, or an account's reference) and that the letter
 * can be sent from here -- with a copy kept on the client and the account. The rules are in
 * src/lib/letterOfDemand.ts.
 *
 * IT IS THE SAME LETTER AS THE COLLECTIONS WORKFLOW'S (Raptor · Handover 22, Stephan, 3 Dec: "they should
 * look exactly the same ... Let's simplify things"; and of a version that kept this page's invoice table,
 * rewording and acknowledgement page, "now you're complicating things"). So the form asks for six things,
 * and what is on the right is the PDF itself, built by the collections notices' renderer from
 * demandDocument() and drawn page by page (pdf.js on a canvas, which is what an iPad can show).
 */

/**
 * The paper when Settings has no letterhead uploaded: the firm's own, as the builder has always carried it.
 * Measured as A4_LETTERHEAD is. A database that has not had its letterhead loaded still prints on it.
 */
const BUNDLED_LETTERHEAD: Letterhead = {
  id: 'bundled', name: 'Bredell Ferreira', storagePath: '', url: '/letters/demand/letterhead.jpg',
  page: A4_LETTERHEAD, isDefault: true, active: true, updatedAt: '',
}

/* v2: the letter's details changed shape on 3 Dec (no invoices, no wording), so an older draft is left behind. */
const DRAFT_KEY = 'raptor-lod-draft-v2'
const ACCOUNT_COLUMNS = 'id, company_id, account_number, client_reference, debtor_first_name, debtor_surname, debtor_kind, capital_handed_over, account_balances(balance)'

type AccountRow = {
  id: string; company_id: string; account_number: string | null; client_reference: string | null
  debtor_first_name: string | null; debtor_surname: string | null; debtor_kind: string | null; capital_handed_over: number | string | null
  account_balances: { balance: number | string | null } | { balance: number | string | null }[] | null
}

function toChoice(r: AccountRow): DebtorChoice {
  const bal = Array.isArray(r.account_balances) ? r.account_balances[0] : r.account_balances
  /* numeric arrives from PostgREST as a STRING ("10.5"): Number() it, or "R10.5" becomes R0 (CLAUDE.md). */
  const num = (v: number | string | null | undefined) => (v === null || v === undefined || v === '' ? null : Number(v))
  return {
    id: r.id, companyId: r.company_id, accountNumber: r.account_number, clientReference: r.client_reference,
    debtorFirstName: r.debtor_first_name, debtorSurname: r.debtor_surname, debtorKind: r.debtor_kind === 'company' ? 'company' : 'individual',
    capitalHandedOver: num(r.capital_handed_over), balance: num(bal?.balance),
  }
}

/** Words for a PostgREST or() filter: its commas and brackets are syntax, so they are taken out of what was typed. */
const searchable = (t: string) => t.replace(/[,()*%\\"]/g, ' ').trim()
/*
 * A VALUE IN DOUBLE QUOTES, so a reference with a dot or a colon in it ("INV.2026.14", "A:17") is read as one
 * value and not as PostgREST syntax. The quotes themselves were taken out of the text by searchable().
 */
const quoted = (t: string) => `"${searchable(t)}"`

function readDraft(): LetterState | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const d = JSON.parse(raw) as LetterState
    return d && typeof d.debtor === 'string' ? d : null
  } catch { return null }
}

export function LetterOfDemandPage() {
  const [params] = useSearchParams()
  const { currentUser, session } = useAuth()
  const { companies, addActivity } = useAppStore()
  const clientParam = params.get('client')
  const accountParam = params.get('account')

  /*
   * A DRAFT IS KEPT ON THIS DEVICE, as Ryno's page kept it -- and taken up again only for the same client, so
   * "New letter" on another client's page never opens on the last client's debtor. The date is always today's.
   */
  const [s, setS] = useState<LetterState>(() => {
    const fresh = freshLetter(clockNow())
    const draft = readDraft()
    if (draft && !accountParam && (!clientParam || draft.clientId === clientParam)) {
      return { ...fresh, ...draft, date: fresh.date }
    }
    const client = clientParam ? companies.find((c) => c.id === clientParam) : null
    return client ? { ...fresh, client: client.name, clientId: client.id } : fresh
  })
  const [status, setStatus] = useState('')
  const [debtorEmails, setDebtorEmails] = useState<string[]>([])
  const [notice, setNotice] = useState<{ text: string; actions?: [string, () => void, boolean?][] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  /* What was last filed, so downloading the same letter twice files it once. */
  const filedRef = useRef<Set<string>>(new Set())

  /*
   * PAID FIRST (Raptor H22). Stephan: "a letter of demand can only be sent once it's been paid." A letter written as
   * a service goes out -- sent, or downloaded complete -- only against a letters-of-demand line on an invoice the
   * client has paid in full, and claim_demand_letter takes one (the same letter twice takes none). A letter about
   * an account on the firm's own book is not held back: that is collection work, paid for in commission.
   * A DRAFT WITH GAPS STILL DOWNLOADS: it says [Amount] where the amount goes, and cannot be served as it stands.
   */
  const paidGate = needsPaidLetter(s)
  const [paidLetters, setPaidLetters] = useState<PaidLetters | null>(null)
  useEffect(() => {
    setPaidLetters(null)
    if (!paidGate || !s.clientId) return
    let live = true
    void fetchPaidLetters(s.clientId).then((p) => { if (live) setPaidLetters(p) }).catch(() => { if (live) setPaidLetters(null) })
    return () => { live = false }
  }, [paidGate, s.clientId])
  /** Throws with the sentence to show when this letter may not go out yet. */
  async function claimLetter(): Promise<void> {
    if (!paidGate) return
    if (!s.clientId) throw new Error('Choose the client from the list. A letter of demand goes out once that client has paid for it.')
    await claimDemandLetter(s.clientId, s.debtor, s.ref)
    setPaidLetters(await fetchPaidLetters(s.clientId).catch(() => null))
  }

  const edit = (patch: Partial<LetterState>) => setS((x) => ({ ...x, ...patch }))

  useEffect(() => {
    const t = setTimeout(() => {
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify(s)); setStatus((x) => x || 'Draft kept on this device') } catch { /* private window: nothing kept */ }
    }, 400)
    return () => clearTimeout(t)
  }, [s])

  /* The client may arrive after the page: the store loads companies once, and a deep link can beat it. */
  useEffect(() => {
    if (!clientParam || s.clientId !== clientParam || s.client) return
    const c = companies.find((x) => x.id === clientParam)
    if (c) edit({ client: c.name })
  }, [companies, clientParam, s.clientId, s.client])

  const loadEmails = useCallback(async (accountId: string | null) => {
    if (!accountId) { setDebtorEmails([]); return }
    const { data } = await supabase.from('account_contacts').select('value, is_primary')
      .eq('account_id', accountId).eq('kind', 'email').is('retired_at', null)
    const rows = (data ?? []) as { value: string; is_primary: boolean }[]
    setDebtorEmails(rows.sort((a, b) => Number(b.is_primary) - Number(a.is_primary)).map((r) => r.value.trim()).filter(Boolean))
  }, [])

  const choose = useCallback((d: DebtorChoice) => {
    setS((x) => {
      const filled = fillFromAccount(x, d)
      /* Found by reference with no client chosen: the account says whose book it is on. */
      if (!x.clientId) {
        const c = companies.find((cc) => cc.id === d.companyId)
        if (c) return { ...filled, clientId: c.id, client: c.name }
      }
      return filled
    })
    void loadEmails(d.id)
    setStatus(`Filled from ${debtorDisplayName(d)}. Check the balance against the client’s statement.`)
  }, [companies, loadEmails])

  /* Opened from an account: fill it in once. */
  useEffect(() => {
    if (!accountParam) return
    void supabase.from('debtor_accounts').select(ACCOUNT_COLUMNS).eq('id', accountParam).maybeSingle()
      .then(({ data }) => { if (data) choose(toChoice(data as unknown as AccountRow)) })
  }, [accountParam, choose])
  useEffect(() => { void loadEmails(s.accountId) }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  const due = amountDue(s)
  const bookIds = useMemo(() => (s.clientId ? [s.clientId, ...companies.filter((c) => c.parentCompanyId === s.clientId).map((c) => c.id)] : []), [s.clientId, companies])

  /* ------------------------------------------ the paper ------------------------------------------ */
  /*
   * WHO SIGNS AND ON WHAT PAPER: Settings' signatory and default letterhead, the same two the collections
   * notices print with. Read once; until they arrive (or where there is none) the letter is signed by the
   * firm on the letterhead the builder carries.
   */
  const [firm, setFirm] = useState<LetterFirm>({})
  const [letterhead, setLetterhead] = useState<Letterhead>(BUNDLED_LETTERHEAD)
  useEffect(() => {
    void fetchFirmSettings().then((f) => setFirm({ firmName: f.firmName, signatoryName: f.signatoryName, signatoryTitle: f.signatoryTitle, phone: f.phone, email: f.email })).catch(() => {})
    void fetchLetterheads().then((all) => { const d = defaultOf(all); if (d) setLetterhead(d) }).catch(() => {})
  }, [])
  const letterDoc = useMemo(() => demandDocument(s, firm), [s, firm])

  /* ------------------------------------------ the PDF ------------------------------------------ */
  /*
   * UNFILLED, because it is already filled: the values are the form's, written into the document by
   * demandDocument, and there is no account's merge vocabulary to answer anything. So what somebody typed
   * prints as they typed it.
   */
  const pdfOf = useCallback((doc: LetterDocument) => letterPdfBytes({ doc, scope: 'collections', values: {}, filled: false, letterhead }), [letterhead])
  const makePdf = (): Promise<Uint8Array> => pdfOf(letterDoc)

  /** A copy on the client, and on the account where there is one -- once per letter, however often it is downloaded. */
  async function fileCopy(bytes: Uint8Array): Promise<string | null> {
    const key = JSON.stringify(s)
    if (filedRef.current.has(key)) return null
    const file = new File([bytes as BlobPart], fileName(s), { type: 'application/pdf' })
    const by = { uploadedBy: currentUser?.id ?? null, uploadedByName: currentUser?.name ?? null }
    const kind = 'Letter of Demand'
    const problems: string[] = []
    if (s.accountId) await uploadDocument({ accountId: s.accountId, file, kind, ...by }).catch((e: unknown) => { problems.push(`the account (${String((e as Error).message ?? e)})`) })
    if (s.clientId) await uploadClientDocument({ companyId: s.clientId, file, kind, ...by }).catch((e: unknown) => { problems.push(`the client (${String((e as Error).message ?? e)})`) })
    if (!problems.length) filedRef.current.add(key)
    return problems.length ? `The copy could not be filed on ${problems.join(' or ')}.` : null
  }

  function ask() {
    const m = missingFor(s)
    if (m.length) {
      setNotice({
        text: `Still to fill in: ${m.join(', ')}. Anything missing will print in [brackets].`,
        actions: [['Download anyway', () => void download()], ['Keep editing', () => {}, true]],
      })
    } else void download()
  }

  async function download() {
    setBusy(true)
    try {
      /* A COMPLETE LETTER IS AN ISSUED ONE, so it takes a paid letter; a draft with gaps does not. */
      if (missingFor(s).length === 0) {
        try { await claimLetter() } catch (e) {
          setNotice({ text: e instanceof Error ? e.message : String(e) }); return
        }
      }
      const bytes = await makePdf()
      /*
       * fileSave.ts is the one place a file is handed over: it knows the iPad's share sheet -- and that Safari
       * will not open it this long after the tap (the PDF took a moment), in which case one more tap does.
       */
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' })
      const name = fileName(s)
      if (await saveFile(blob, name) === 'needs-tap') {
        setNotice({ text: 'The PDF is ready.', actions: [[`Save ${name}`, () => void saveFile(blob, name, { fromTap: true }), true]] })
      }
      const problem = await fileCopy(bytes)
      setStatus(problem ?? `Letter downloaded${s.clientId || s.accountId ? ', and a copy filed' : ''}`)
    } catch (e) {
      setNotice({ text: `The PDF could not be made: ${e instanceof Error ? e.message : String(e)}. Reload the page and try again.` })
    } finally { setBusy(false) }
  }

  function startAgain() {
    setNotice({
      text: 'Start a new letter? This clears every detail.',
      actions: [['Clear everything', () => {
        const fresh = freshLetter(clockNow())
        setS(s.clientId ? { ...fresh, clientId: s.clientId, client: s.client } : fresh)
        setDebtorEmails([])
        filedRef.current.clear()
        setStatus('New letter started')
      }, true], ['Keep editing', () => {}]],
    })
  }

  return (
    <div className="space-y-3" data-testid="lod-page">
      <div className="flex flex-wrap items-center gap-2">
        <Link to={s.clientId ? `/companies/${s.clientId}` : '/companies'} className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft size={15} /> {s.clientId ? 'Back to the client' : 'Clients'}
        </Link>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500" aria-live="polite" data-testid="lod-status">{status}</span>
          <Button size="sm" icon={<RotateCcw size={14} />} onClick={startAgain}>New letter</Button>
          <Button size="sm" icon={<Download size={14} />} disabled={busy} onClick={ask} data-testid="lod-download">
            {busy ? 'Preparing…' : 'Letter PDF'}
          </Button>
          <Button size="sm" variant="primary" icon={<Send size={14} />} disabled={busy} onClick={() => setSending(true)} data-testid="lod-send">Send to the debtor</Button>
        </div>
      </div>

      {notice && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-gold-300 bg-gold-50 px-4 py-2.5 text-sm text-slate-700" data-testid="lod-notice">
          <span className="flex-1 min-w-[14rem]">{notice.text}</span>
          {(notice.actions ?? [['OK', () => {}, true]]).map(([label, fn, primary]) => (
            <Button key={label} size="sm" variant={primary ? 'primary' : 'secondary'} onClick={() => { setNotice(null); fn() }}>{label}</Button>
          ))}
        </div>
      )}

      {paidGate && (
        <div data-testid="lod-paid" className={`rounded-lg border px-4 py-2.5 text-sm ${paidLetters && paidLetters.available > 0 ? 'border-slate-200 bg-white text-slate-600' : 'border-gold-300 bg-gold-50 text-slate-700'}`}>
          {!s.clientId
            ? 'A letter of demand goes out once the client has paid for it. Choose the client from the list.'
            : paidLetters === null
              ? 'Checking what this client has paid for…'
              : paidLetters.available > 0
                ? `${s.client} has paid for ${paidLetters.paid} letter${paidLetters.paid === 1 ? '' : 's'} of demand: ${paidLetters.used} used, ${paidLetters.available} left. Sending or downloading this one uses one.`
                : <>{s.client} has no paid letter of demand left, so this letter cannot go out yet. <Link to={`/companies/${s.clientId}`} className="font-medium underline">Invoice it on the client</Link> with a line marked as letters of demand, and record the payment. A draft with gaps can still be downloaded.</>}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)] items-start">
        {/* ------------------------------------------ the form ------------------------------------------ */}
        <form className="rounded-xl border border-slate-200 bg-white p-4 space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto"
          onSubmit={(e) => e.preventDefault()} autoComplete="off" data-testid="lod-form">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2"><FileText size={18} className="text-gold-600" /> Letter of demand</h2>
            <p className="text-xs text-slate-500">Find the client and the debtor to fill it in, or type everything yourself. The letter updates as you type.</p>
          </div>

          <Section title="PARTIES">
            <ClientField value={s.client} linked={s.clientId} companies={companies}
              onType={(client) => edit({ client, clientId: null, accountId: null })}
              onPick={(c) => { edit({ client: c.name, clientId: c.id, accountId: null }); setDebtorEmails([]) }}
              onUnlink={() => edit({ clientId: null, accountId: null })} />
            <DebtorField value={s.debtor} bookIds={bookIds} linked={s.accountId}
              onType={(debtor) => edit({ debtor })} onPick={choose}
              onUnlink={() => { edit({ accountId: null }); setDebtorEmails([]) }} />
            <ReferenceField bookIds={bookIds} onFound={choose} />
          </Section>

          <Section title="LETTER">
            <Field label="Outstanding balance">
              <input className={inputClass} value={s.amount} inputMode="decimal" placeholder="R106,000.00" data-testid="lod-amount"
                onChange={(e) => edit({ amount: e.target.value })}
                onBlur={(e) => { const n = parseAmount(e.target.value); edit({ amount: n === null ? '' : formatAmount(n) }) }} />
            </Field>
            <div className="grid grid-cols-2 gap-2.5">
              <Field label="Date of letter"><input className={inputClass} value={s.date} onChange={(e) => edit({ date: e.target.value })} /></Field>
              <Field label="Payment deadline"><input className={inputClass} value={s.deadline} placeholder="e.g. 10 November 2026" onChange={(e) => edit({ deadline: e.target.value })} data-testid="lod-deadline" /></Field>
            </div>
            <Field label="Payment reference" hint="The debtor pays into the client’s own account and quotes this.">
              <input className={inputClass} value={s.ref} placeholder="e.g. KAROO" onChange={(e) => edit({ ref: e.target.value })} data-testid="lod-ref" />
            </Field>
          </Section>
        </form>

        {/* ------------------------------------------ the paper ------------------------------------------ */}
        <section className="min-w-0 space-y-5" aria-label="Preview">
          <Sheets label="LETTER OF DEMAND" doc={letterDoc} pdfOf={pdfOf} testid="lod-sheet"
            right={<span className="text-xs text-slate-500">Outstanding balance <b className="text-slate-900 tabular-nums" data-testid="lod-sheet-total">{due === null ? PLACEHOLDERS.amount : formatAmount(due)}</b></span>} />
        </section>
      </div>

      {sending && (
        <SendLetterModal letter={s} debtorEmails={debtorEmails} amount={due} accessToken={session?.access_token ?? null}
          role={currentUser?.role ?? null} makePdf={makePdf} claim={claimLetter}
          onClose={() => setSending(false)}
          onSent={async ({ to, from, subject, body, messageId, letterPdf }) => {
            setSending(false)
            /*
             * THE LETTER HAS GONE: what follows is the record, and a record that fails is said, never a reason
             * to look as if the send failed -- the composer's rule (AccountDetail's recordSentEmail).
             */
            const problems: string[] = []
            if (s.accountId) {
              /* Item 1(a), R25: an email to a debtor about their account, charged by the path that charges every other email. */
              await recordSentEmail({
                accountId: s.accountId, to, from, subject, body, messageId,
                actor: { id: currentUser?.id ?? null, name: currentUser?.name ?? null },
              }).catch((e: unknown) => { problems.push(`the account’s email record (${e instanceof Error ? e.message : String(e)})`) })
            }
            const one = await fileCopy(letterPdf)
            if (one) problems.push(one)
            if (s.clientId) addActivity({ type: 'Email', subject: `Letter of demand sent to ${s.debtor || to}`, notes: `To ${to}${from ? ` from ${from}` : ''}. ${body}`, companyId: s.clientId })
            setStatus(problems.length ? `Sent to ${to}. ${problems.join(' ')}` : `Sent to ${to}${from ? ` from ${from}` : ''}. A copy is filed${s.accountId ? ' on the account' : ''}${s.clientId ? ' on the client' : ''}.`)
          }} />
      )}
    </div>
  )
}

/* ------------------------------------------ the pages ------------------------------------------ */

/**
 * ONE DOCUMENT, AS THE PDF IT IS. Built a moment after the last keystroke and drawn into a spare node, then
 * swapped in whole -- drawing straight into the pane blanks it on every letter typed. The words are also
 * there as text, off screen: a canvas says nothing to a screen reader, and a check cannot read one.
 */
function Sheets({ label, doc, pdfOf, right, testid }: {
  label: string; doc: LetterDocument; pdfOf: (doc: LetterDocument) => Promise<Uint8Array>; right?: ReactNode; testid: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const [pages, setPages] = useState(0)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let stale = false
    const t = setTimeout(() => {
      void (async () => {
        try {
          const bytes = await pdfOf(doc)
          const spare = { current: document.createElement('div') }
          await drawPages(bytes, spare, () => stale)
          if (stale || !host.current) return
          const drawn = [...spare.current.children]
          host.current.replaceChildren(...drawn)
          setPages(drawn.length)
          setError(null)
        } catch (e) {
          if (!stale) setError(e instanceof Error ? e.message : String(e))
        }
      })()
    }, 250)
    return () => { stale = true; clearTimeout(t) }
  }, [doc, pdfOf])
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <span className="text-[11px] font-semibold tracking-[.14em] text-slate-500">{label}</span>
        {pages > 0 && <span className="text-xs text-slate-400" data-testid={`${testid}-pages`}>{pages === 1 ? '1 page' : `${pages} pages`}</span>}
        {right && <span className="ml-auto">{right}</span>}
      </div>
      {error && <p className="mb-2 text-sm text-red-600">The letter could not be drawn: {error}</p>}
      <div ref={host} className="space-y-4" aria-hidden="true" />
      <div className="sr-only whitespace-pre-line" data-testid={testid}>{documentText(doc)}</div>
    </div>
  )
}

/* ------------------------------------------ small parts ------------------------------------------ */

function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <fieldset className="border-t border-slate-200 pt-3 space-y-2.5 min-w-0">
      <legend className="flex w-full items-center pr-2 text-[10.5px] font-semibold tracking-[.14em] text-gold-700">
        <span>{title}</span>{right && <span className="ml-auto tracking-normal font-normal">{right}</span>}
      </legend>
      {children}
    </fieldset>
  )
}

function Field({ label, hint, warn, children }: { label: string; hint?: string; warn?: boolean; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="block text-xs font-semibold text-slate-700 mb-1">{label}</span>
      {children}
      {hint && <span className={`block mt-1 text-[11.5px] leading-snug ${warn ? 'rounded bg-gold-50 px-1.5 py-1 text-gold-800' : 'text-slate-500'}`}>{hint}</span>}
    </label>
  )
}

/** A box that suggests as you type, with the list under it. Typing never has to pick: what is typed stands. */
function Suggest<T>({ label, value, onType, items, render, onPick, placeholder, testid, linkedNote, onUnlink, loading }: {
  label: string; value: string; onType: (v: string) => void; items: T[]; render: (t: T) => ReactNode; onPick: (t: T) => void
  placeholder?: string; testid: string; linkedNote?: string | null; onUnlink?: () => void; loading?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  return (
    <div className="relative min-w-0">
      <Field label={label}>
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className={`${inputClass} pl-8`} value={value} placeholder={placeholder} data-testid={testid}
            onChange={(e) => { onType(e.target.value); setOpen(true); setActive(0) }}
            onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (!open || !items.length) return
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)) }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
              if (e.key === 'Enter') { e.preventDefault(); onPick(items[active]); setOpen(false) }
            }} />
        </div>
      </Field>
      {linkedNote && (
        <p className="mt-1 flex items-center gap-1 text-[11.5px] text-emerald-700" data-testid={`${testid}-linked`}>
          <Link2 size={12} /> {linkedNote}
          {onUnlink && <button type="button" className="ml-1 text-slate-400 hover:text-slate-700" aria-label="Unlink" onClick={onUnlink}><X size={12} /></button>}
        </p>
      )}
      {open && (items.length > 0 || loading) && (
        <ul className="absolute z-30 mt-1 w-full max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl" data-testid={`${testid}-list`}>
          {loading && !items.length && <li className="px-3 py-2 text-xs text-slate-400">Searching…</li>}
          {items.map((t, i) => (
            <li key={i}>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); onPick(t); setOpen(false) }} onMouseEnter={() => setActive(i)}
                className={`w-full px-3 py-1.5 text-left text-sm ${i === active ? 'bg-brand-50' : 'hover:bg-slate-50'}`} data-testid={`${testid}-option`}>
                {render(t)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

type Company = ReturnType<typeof useAppStore>['companies'][number]

function ClientField({ value, linked, companies, onType, onPick, onUnlink }: {
  value: string; linked: string | null; companies: Company[]; onType: (v: string) => void; onPick: (c: Company) => void; onUnlink: () => void
}) {
  const items = useMemo(() => (linked ? [] : rankClients(companies, value)), [companies, value, linked])
  const parentName = (c: Company) => companies.find((p) => p.id === c.parentCompanyId)?.name
  return (
    <Suggest label="Client" value={value} onType={onType} items={items} onPick={onPick} testid="lod-client"
      placeholder="Start typing a client’s name, or type it in full"
      linkedNote={linked ? 'Raptor client: the debtor search looks on their book' : null} onUnlink={onUnlink}
      render={(c) => (
        <span className="flex items-center gap-2">
          <span className="truncate">{c.name}</span>
          {c.code && <span className="font-mono text-[10px] text-slate-500">{c.code}</span>}
          {c.parentCompanyId && <span className="ml-auto truncate text-[11px] text-slate-400">under {parentName(c)}</span>}
        </span>
      )} />
  )
}

function DebtorField({ value, bookIds, linked, onType, onPick, onUnlink }: {
  value: string; bookIds: string[]; linked: string | null; onType: (v: string) => void; onPick: (d: DebtorChoice) => void; onUnlink: () => void
}) {
  const [items, setItems] = useState<DebtorChoice[]>([])
  const [loading, setLoading] = useState(false)
  const book = bookIds.join(',')
  useEffect(() => {
    const q = searchable(value)
    if (!book || linked || q.length < 2) { setItems([]); return }
    let live = true
    setLoading(true)
    const t = setTimeout(() => {
      void supabase.from('debtor_accounts').select(ACCOUNT_COLUMNS).in('company_id', book.split(','))
        .or(['debtor_surname', 'debtor_first_name', 'account_number', 'client_reference'].map((c) => `${c}.ilike."%${q}%"`).join(','))
        .order('debtor_surname').limit(12)
        .then(({ data }) => { if (live) { setItems(((data ?? []) as unknown as AccountRow[]).map(toChoice)); setLoading(false) } })
    }, 250)
    return () => { live = false; clearTimeout(t) }
  }, [value, book, linked])
  return (
    <Suggest label="Debtor" value={value} onType={onType} items={items} onPick={onPick} testid="lod-debtor" loading={loading}
      placeholder={book ? 'Start typing the debtor’s name or account number' : 'The debtor’s name (choose a Raptor client to search their book)'}
      linkedNote={linked ? 'Filled from the account: the letter is filed there too' : null} onUnlink={onUnlink}
      render={(d) => (
        <span className="flex items-center gap-2">
          <span className="truncate">{debtorDisplayName(d)}</span>
          <span className="ml-auto shrink-0 font-mono text-[11px] text-slate-500">{d.accountNumber ?? d.clientReference ?? ''}</span>
          {(d.balance ?? d.capitalHandedOver) !== null && <span className="shrink-0 text-[11px] text-slate-500 tabular-nums">{formatAmount((d.balance ?? d.capitalHandedOver) as number)}</span>}
        </span>
      )} />
  )
}

/**
 * THE REFERENCE BOX (Ryno: "enter in the client's reference number or the debtor's reference number to us
 * and then he can fetch all the information"). Raptor's account number, or the client's own reference --
 * which can belong to more than one account, so on a chosen client's book first, and a list where it is
 * still more than one.
 */
function ReferenceField({ bookIds, onFound }: { bookIds: string[]; onFound: (d: DebtorChoice) => void }) {
  const [ref, setRef] = useState('')
  const [many, setMany] = useState<DebtorChoice[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  async function look() {
    const t = ref.trim()
    setMany([]); setMsg(null)
    if (!t) return
    let q = supabase.from('debtor_accounts').select(ACCOUNT_COLUMNS).or(['account_number', 'client_reference', 'legacy_reference'].map((c) => `${c}.eq.${quoted(t)}`).join(',')).limit(10)
    if (bookIds.length) q = q.in('company_id', bookIds)
    const { data, error } = await q
    if (error) { setMsg(error.message); return }
    const found = ((data ?? []) as unknown as AccountRow[]).map(toChoice)
    if (found.length === 1) { onFound(found[0]); setRef('') } else if (found.length > 1) setMany(found)
    else setMsg(bookIds.length ? 'No account with that reference on this client’s book.' : 'No account with that reference.')
  }
  return (
    <div>
      <Field label="Or find it by reference">
        <div className="flex gap-2">
          <input className={inputClass} value={ref} placeholder="Account number or the client’s reference" data-testid="lod-reference"
            onChange={(e) => setRef(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void look() } }} />
          <Button size="sm" onClick={() => void look()} data-testid="lod-reference-find">Find</Button>
        </div>
      </Field>
      {msg && <p className="mt-1 text-[11.5px] text-slate-500" data-testid="lod-reference-msg">{msg}</p>}
      {many.length > 0 && (
        <ul className="mt-1 rounded-lg border border-slate-200 divide-y divide-slate-100" data-testid="lod-reference-many">
          <li className="px-3 py-1.5 text-[11.5px] text-slate-500">{many.length} accounts carry that reference. Which one?</li>
          {many.map((d) => (
            <li key={d.id}><button type="button" className="w-full px-3 py-1.5 text-left text-sm hover:bg-slate-50" onClick={() => { onFound(d); setMany([]); setRef('') }}>
              {debtorDisplayName(d)} <span className="font-mono text-[11px] text-slate-500">{d.accountNumber}</span>
            </button></li>
          ))}
        </ul>
      )}
    </div>
  )
}

/* ------------------------------------------ sending ------------------------------------------ */

interface Sent { to: string; from: string | null; subject: string; body: string; messageId: string | null; letterPdf: Uint8Array }

/**
 * SEND IT FROM RAPTOR (Ryno: "we can get the debtor's email address and then Raptor can send it ... controlled
 * from which email address"). To: the account's addresses, or any typed. From: your own mailbox, or the firm's
 * central one for an Administrator or a client liaison. Nothing with a gap in it goes (sendBlockers).
 */
function SendLetterModal({ letter, debtorEmails, amount, accessToken, role, makePdf, claim, onClose, onSent }: {
  letter: LetterState; debtorEmails: string[]; amount: number | null; accessToken: string | null; role: string | null
  makePdf: () => Promise<Uint8Array>; claim: () => Promise<void>; onClose: () => void; onSent: (s: Sent) => Promise<void>
}) {
  const [to, setTo] = useState(debtorEmails[0] ?? '')
  const initial = coveringEmail(letter)
  const [subject, setSubject] = useState(initial.subject)
  const [body, setBody] = useState(initial.body)
  const [mailbox, setMailbox] = useState<'own' | 'central'>('own')
  const [own, setOwn] = useState<string | null | undefined>(undefined)
  const [central, setCentral] = useState<string | null | undefined>(maySendFromCentral(role) ? undefined : null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const blockers = sendBlockers(letter)

  useEffect(() => {
    if (!accessToken) return
    const ask = async (q: string) => {
      const r = await fetch(`/api/email/status${q}`, { headers: { Authorization: `Bearer ${accessToken}` } }).catch(() => null)
      const j = r && r.ok ? ((await r.json().catch(() => null)) as { connected?: boolean; email?: string | null } | null) : null
      return j?.connected ? j.email ?? '' : null
    }
    void ask('').then(setOwn)
    if (maySendFromCentral(role)) void ask('?mailbox=central').then(setCentral)
  }, [accessToken, role])
  const fromAddress = mailbox === 'central' ? central : own
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())
  const canSend = !busy && !blockers.length && valid && !!fromAddress && !!subject.trim() && !!accessToken

  async function send() {
    setBusy(true); setError(null)
    try {
      /* Paid first: claimed before anything is sent, so a refusal sends nothing. A re-send takes no second one. */
      try { await claim() } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); return }
      const letterPdf = await makePdf()
      const attachments = [{ filename: fileName(letter), contentType: 'application/pdf', content: toBase64(letterPdf) }]
      const res = await fetch('/api/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ to: to.trim(), subject: subject.trim(), bodyHtml: emailBodyHtml(body), attachments, mailbox }),
      })
      const j = (await res.json().catch(() => ({}))) as { error?: string; messageId?: string; from?: string }
      if (!res.ok) { setError(res.status === 413 ? 'The letter is too large to send. Download it and send it yourself.' : j.error ?? 'It could not be sent.'); setBusy(false); return }
      await onSent({ to: to.trim(), from: j.from ?? fromAddress ?? null, subject: subject.trim(), body: body.trim(), messageId: j.messageId ?? null, letterPdf })
    } catch (e) {
      setError(`It could not be sent: ${e instanceof Error ? e.message : String(e)}`)
      setBusy(false)
    }
  }

  return (
    <Modal title="Send the letter of demand" subtitle={amount !== null ? `${formatAmount(amount)} · ${letter.debtor || 'the debtor'}` : undefined} onClose={onClose} width={640}
      footer={(
        <div className="flex flex-wrap items-center justify-end gap-2">
          {error && <span className="mr-auto text-sm text-red-600" data-testid="lod-send-error">{error}</span>}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={<Send size={14} />} disabled={!canSend} onClick={() => void send()} data-testid="lod-send-confirm">{busy ? 'Sending…' : 'Send'}</Button>
        </div>
      )}>
      <div className="space-y-3" data-testid="lod-send-modal">
        {blockers.length > 0 && (
          <p className="rounded-lg bg-gold-50 border border-gold-200 px-3 py-2 text-sm text-gold-800" data-testid="lod-send-blockers">
            A letter of demand goes out complete. Still to fill in: {blockers.join(', ')}. (You can still download it as a draft.)
          </p>
        )}
        <Field label="To">
          <input className={inputClass} value={to} list="lod-debtor-emails" placeholder="The debtor’s email address" onChange={(e) => setTo(e.target.value)} data-testid="lod-send-to" />
          <datalist id="lod-debtor-emails">{debtorEmails.map((e) => <option key={e} value={e} />)}</datalist>
        </Field>
        {debtorEmails.length > 0 && (
          <div className="flex flex-wrap gap-1.5 -mt-1">
            {debtorEmails.map((e) => (
              <button key={e} type="button" onClick={() => setTo(e)} className={`rounded-full border px-2 py-0.5 text-xs ${to === e ? 'border-brand-500 bg-brand-50 text-brand-800' : 'border-slate-200 text-slate-600'}`}>{e}</button>
            ))}
          </div>
        )}
        <Field label="From">
          <select className={inputClass} value={mailbox} onChange={(e) => setMailbox(e.target.value as 'own' | 'central')} data-testid="lod-send-from">
            <option value="own">{own === undefined ? 'Your mailbox (checking…)' : own ? `Your mailbox · ${own}` : 'Your mailbox (not connected)'}</option>
            {central !== null && <option value="central">{central === undefined ? 'The firm’s central mailbox (checking…)' : `The firm’s central mailbox · ${central}`}</option>}
          </select>
        </Field>
        {mailbox === 'own' && own === null && <p className="-mt-1 text-xs text-red-600">Connect your mailbox under Settings → Integrations to send from it, or download the letter and send it yourself.</p>}
        <Field label="Subject"><input className={inputClass} value={subject} onChange={(e) => setSubject(e.target.value)} data-testid="lod-send-subject" /></Field>
        <Field label="Message"><textarea className={`${inputClass} min-h-[9rem]`} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
        <p className="text-xs text-slate-500" data-testid="lod-send-note">
          The letter goes as a PDF, with your signature under the message.{' '}
          {letter.accountId || letter.clientId
            ? `A copy is filed ${[letter.accountId && 'on the account', letter.clientId && 'on the client'].filter(Boolean).join(' and ')}.`
            : 'It is not linked to a client or an account in Raptor, so no copy is filed here: keep your own.'}
          {letter.accountId && ' As every email to a debtor about their account, it is charged R25 under item 1(a), and their reply comes back to the account.'}
        </p>
      </div>
    </Modal>
  )
}
