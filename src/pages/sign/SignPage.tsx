import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Check, ChevronLeft, ChevronRight, Loader2, PenLine, ShieldCheck, Type } from 'lucide-react'
import { SignaturePad } from '../../components/ui/SignaturePad'
import {
  acceptDocument, isOpen, openSigningRequest, signDocument, SIGNING_CLOSED, type SigningRequest,
} from '../../lib/signing.ts'
import {
  A4_LETTERHEAD, blankLetter, letterCss, letterToHtml,
} from '../../lib/letterDocument.ts'
import { amountOf, missingBlanks, totalOf, withFilled, type Blank } from '../../lib/signingBlanks.ts'
import {
  guideProgress, guideStops, hasStrayMarkers, initialsOf, nextStop, SIGN_STOP, slotHtml, slotValues,
} from '../../lib/signingGuide.ts'
import type { SignedMark } from '../../lib/signedMark.ts'
import { formatMoney } from '../../data/mockData'

/**
 * THE PAGE A DEBTOR OPENS FROM A LINK, SIGNS, AND NEVER SEES AGAIN.
 *
 * THE FIRM: "forget about the OTP for now. Just anyone with a link can open it, for testing."
 *
 * OUTSIDE EVERY SHELL THE REST OF RAPTOR LIVES IN -- no sidebar, no auth guard, no title slot, no
 * AppStore. It is mounted above RequireAuth in App.tsx for that reason and it is the only route
 * that is. A debtor has no login, and a page that flashed the firm's navigation at them before
 * redirecting would be showing an outsider the shape of the firm's system.
 *
 * IT DRAWS THE DOCUMENT WITH THE SAME RENDERER AS EVERYTHING ELSE. letterToHtml, filled, on the
 * same A4 sheet -- because what somebody signs has to be what the firm sent, and a second renderer
 * written "just for the signing page" is a second thing that can disagree with the notice. The
 * blocks came out of the database already frozen at send time, so nothing is merged here: the
 * values were resolved when the link was made.
 */
export default function SignPage() {
  const { token = '' } = useParams()
  const [request, setRequest] = useState<SigningRequest | null>(null)
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)
  const [signature, setSignature] = useState<string | null>(null)
  const [name, setName] = useState('')
  /**
   * WHAT THE SIGNER TYPES INTO THE DOCUMENT'S OWN BLANKS.
   *
   * THE FIRM: "there's a scenario where no PTP exists... you put a small line where the person can
   * fill in whatever it is that they need to fill in, based on an arrangement that they would like
   * to make."
   */
  const [filled, setFilled] = useState<Record<string, string>>({})
  /*
   * ONE NAME, ASKED ONCE (the firm, 18 Oct, looking at the mandate: "Name of the person signing" and
   * then "Your full name" under the signature). Where the document already asks who is signing, that
   * answer IS the signer's name, and the second box is not shown.
   */
  const SIGNATORY = 'mandate_signatory_name'
  const asksSignatory = !!request?.blanks?.some((b) => b.key === SIGNATORY)
  const signer = asksSignatory ? (filled[SIGNATORY] ?? '') : name
  const set = (key: string, value: string) => setFilled((f) => ({ ...f, [key]: value }))
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await openSigningRequest(token)
      setRequest(r)
      setMissing(r === null)
      /* Not on an acceptance, which asks for no name at all (below). */
      if (r?.signerName && !name && r.mode !== 'accept') setName(r.signerName)
      /* WHAT THE FIRM ALREADY KNEW, OFFERED AS THE STARTING ANSWER (S8: a mandate goes out with the
         client's name and email in), so the signer corrects rather than retypes. Their typing wins. */
      if (r?.state === 'sent' && r.filled && Object.keys(r.filled).length) setFilled((f) => ({ ...r.filled, ...f }))
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
    // `name` is deliberately not a dependency: re-running on every keystroke would reload the
    // document under somebody who is halfway through typing their own name into it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  useEffect(() => { void load() }, [load])

  /*
   * THE FIRM'S PAPER, ONCE, AT THE TOP OF THE SHEET.
   *
   * THREE ROUNDS OF THE FIRM LOOKING AT THIS, and it has landed back in the middle. First: "it's
   * not on a letterhead, the letters are all over the place, it's just not nice" -- the page drew
   * the blocks with no sheet at all, so a document written for 210mm ran the full width of a
   * browser. Then, with the letterhead on: "I'm not sure if it's necessary to show the entire
   * letterhead and the division of the pages to the person when they are signing online." So it
   * came off entirely. Now: "maybe it doesn't have to be on the letterhead when you don't have to
   * see the letterhead everywhere. It can just be on the top of that little thing that you've
   * created."
   *
   * WHICH IS WHAT letterCss ALREADY DRAWS. Its `.ltr-page` background is `no-repeat`, positioned
   * top left -- so on this page, which is ONE continuous unpaginated sheet, the letterhead prints
   * once at the head of the document and the rest is plain. The thing the firm objected to the
   * second time was the letterhead REPEATING across the middle of item 3, and that was the
   * editor's own repeating sheet, not this one.
   *
   * THE PAGE DIVISIONS STILL DO NOT SHOW. planPageBreaks is measured against the editor's sheet
   * and never ran here; this stays one scroll to read and sign. Where the pagination is real is
   * the PDF, which is on the full letterhead, every page -- see signedCopy.ts.
   */
  const page = request?.pageSetup ?? A4_LETTERHEAD

  /*
   * Drawn once per document rather than on every stroke of the signature pad -- the sheet is the
   * expensive part of this page and nothing about signing changes it.
   *
   * THE SIGNER'S OWN ANSWERS ARE MERGED IN AS THEY TYPE, so what they are about to sign is what
   * they are reading. `filled` is a dependency for that reason: the document is the preview.
   */
  /*
   * THE MARK, ONCE THERE IS ONE, so the document draws itself signed.
   *
   * THE FIRM, looking at the first one somebody signed: "the signature just like randomly hangs
   * down there. It's not put in the right place. It should be put in the block." This page used to
   * draw the agreement with empty rules and then put the PNG in a card underneath it -- a document
   * and a photograph of a squiggle, which is not a signed document. See signedMark.ts.
   */
  const mark: SignedMark | null = request?.signaturePng && request.signedName && request.signedAt
    ? {
      signaturePng: request.signaturePng,
      name: request.signedName,
      signedAt: request.signedAt,
      /* Drawn on the PDF's every page, not here: this sheet is one continuous document with no
         page boundaries to put them at. See LetterPlan.signedInitials. */
      initialsPng: request.initialsPng,
    }
    : null

  /*
   * WHERE THE SIGNER IS IN THE WALK. Null before Start; a blank's key; or SIGN_STOP. A document
   * with nothing to fill in starts on the signature -- there is nothing to be walked through, and
   * an acceptance has only ever been a tick and a button.
   */
  const [stop, setStop] = useState<string | null>(null)
  const [signMode, setSignMode] = useState<'draw' | 'type'>('draw')
  const open = !!request && isOpen(request.state)

  /*
   * DRAWN ONCE WITH THE MARKERS IN, THEN READ FOR THEM. `raw` is the renderer's own output with
   * each answer wrapped in its address; the stops are read off it (the order the AGREEMENT asks in)
   * and `html` is the same string with each address turned into a place that can be pointed at.
   * A document already answered is drawn the old way: nothing on a signed copy is a slot.
   */
  const raw = useMemo(() => {
    if (!request) return ''
    const doc = { ...blankLetter(), blocks: request.body }
    const merged = withFilled({}, request.blanks, filled)
    return letterToHtml(doc, {
      filled: true,
      values: open ? slotValues(merged, request.blanks, filled) : merged,
      signed: mark,
    })
  }, [request, filled, mark, open])
  const stops = useMemo(
    () => (request && open ? guideStops(request.blanks, raw) : []),
    // The ORDER is a property of the document, not of what has been typed into it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [request, open],
  )
  const html = useMemo(() => {
    if (!request || !open) return raw
    const drawn = slotHtml(raw, request.blanks, stop)
    /* A marker the reader would see as a box. Never expected; drawn plainly rather than shown. */
    return hasStrayMarkers(drawn) ? drawn.replace(/[\uE000-\uE002]/g, '') : drawn
  }, [request, open, raw, stop])
  const progress = useMemo(
    () => (request ? guideProgress(request.blanks, filled) : { done: 0, of: 0 }),
    [request, filled],
  )
  const current = request?.blanks.find((b) => b.key === stop) ?? null

  useEffect(() => {
    if (open && stops.length === 0 && stop === null) setStop(SIGN_STOP)
  }, [open, stops, stop])

  const bodyRef = useRef<HTMLDivElement | null>(null)
  const dockRef = useRef<HTMLDivElement | null>(null)
  const go = useCallback((to: string) => { setProblem(null); setStop(to) }, [])

  /*
   * THE PLACE IS BROUGHT TO THE SIGNER. On each stop its slot -- or, at the end, the rule the
   * signature goes on -- is scrolled to the middle of the window. After the paint, because the
   * ring is drawn by the same render that changed the stop.
   */
  useEffect(() => {
    if (!stop || !bodyRef.current) return
    const target = stop === SIGN_STOP
      ? [...bodyRef.current.querySelectorAll('.ltr-sig')].pop()
      : bodyRef.current.querySelector(`[data-slot="${stop}"]`)
    target?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    if (stop !== SIGN_STOP) dockRef.current?.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true })
  }, [stop])

  /*
   * THE SHEET FITS THE SCREEN IT IS READ ON. It is 210mm wide and a telephone is not; it used to
   * overflow sideways inside a box. `zoom`, not `transform: scale()` -- zoom reflows, so the sheet
   * takes the room it is drawn in and a tap lands on the slot under the finger. Nothing is typed
   * INTO the sheet here (the box is in the bar), which is the case CLAUDE.md's rule is about.
   */
  const deskRef = useRef<HTMLDivElement | null>(null)
  const [zoom, setZoom] = useState(1)
  useLayoutEffect(() => {
    const desk = deskRef.current
    if (!desk) return
    const fit = () => {
      const sheetPx = (page.widthMm * 96) / 25.4
      const room = desk.clientWidth - 16
      setZoom(room > 0 && room < sheetPx ? Math.max(0.35, room / sheetPx) : 1)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(desk)
    return () => observer.disconnect()
  }, [page.widthMm, request])

  async function submit() {
    setProblem(null)
    /*
     * THE BLANKS FIRST, because they are the document and the signature is the assent to it. Named
     * rather than counted: "fill in 2 more" is a sentence somebody reads twice and still has to
     * hunt for. The database checks these again -- this page is reachable by anybody holding the
     * link -- but being told here is how a person fixes it.
     */
    const short = request ? missingBlanks(request.blanks, filled) : []
    if (short.length > 0) {
      setProblem(`Fill in: ${short.map((b) => b.label.toLowerCase()).join(', ')}.`)
      setStop(short[0].key)
      return
    }
    /* CONFIRM AND ACCEPT (S9) asks for no drawing and no name -- the firm: "they should just click
       here to confirm and accept", then "They don't even have to type the name. They just tick the
       box and it's to the email address that was sent." The tick is the assent; what identifies the
       debtor is the one link, sent to their address, being used -- signing_accept writes both the
       name it was made out to and where it was sent into the document. */
    const accepting = request?.mode === 'accept'
    if (!accepting && !signer.trim()) { setProblem('Type your full name before submitting.'); return }
    /* A TYPED SIGNATURE IS DRAWN NOW, from the name as it stands at the moment of signing, so the
       mark on the document cannot be an earlier spelling of it. */
    const drawnMark = accepting ? null : signMode === 'type' ? inkImage(signer.trim(), 150, true) : signature
    if (!accepting && !drawnMark) { setProblem('Sign in the box before submitting.'); return }
    const initialsMark = accepting ? null : inkImage(initialsOf(signer), 90, false)
    if (!agreed) { setProblem(accepting ? 'Tick the box to confirm you accept the arrangement.' : 'Tick the box to confirm you intend to sign.'); return }
    setBusy(true)
    try {
      const done = accepting
        ? await acceptDocument({ token, name: '' })
        : await signDocument({ token, signaturePng: drawnMark!, initialsPng: initialsMark, name: signer, filled })
      /*
       * FALSE IS NOT AN ERROR. The link was already used -- a second tab, a double tap, a colleague
       * who signed first. Reloading shows the signed copy, which is the honest answer and the one
       * that stops somebody telephoning the firm about it.
       */
      if (!done) setProblem('This link has already been used. Reloading what was signed…')
      /*
       * AND THE SIGNED COPY GOES BACK, to the debtor and to the collector.
       *
       * THE FIRM: "it should go out as an email after it's signed in a PDF format to the debtor and
       * to the debt collector." This page cannot send it -- the signer is anonymous and has no
       * mailbox -- so it asks the server, which draws the PDF from the frozen request and sends it
       * from the collector's own box. The token is the only thing handed over; see signedCopy.ts.
       *
       * ONLY WHEN THE SIGNATURE TOOK. `done` false means the link was already used, and the copy
       * went with the signature that used it.
       *
       * AND A FAILURE IS NOT SHOWN. The document IS signed -- that is already in the database, and
       * it is what the debtor came here to do. An error about an email they were not told to
       * expect would read as the signing having failed. The firm's own panel still carries "Email
       * the signed copy", which is where an unsent one is noticed and sent.
       */
      if (done) {
        void fetch('/api/email/signed-copy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        }).catch(() => { /* see above */ })
      }
      await load()
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <Shell>
        <p className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 size={15} className="animate-spin" /> Opening the document…
        </p>
      </Shell>
    )
  }

  /*
   * A LINK THAT FINDS NOTHING SAYS SO WITHOUT SAYING WHY.
   *
   * "No document here" and not "no such token": this page is reachable by anybody, so the one
   * thing it must never do is confirm which tokens exist. That is the same reason a login says
   * "wrong email or password" rather than which of the two.
   */
  if (missing || !request) {
    return (
      <Shell>
        <h1 className="text-lg font-semibold text-slate-800">No document here</h1>
        <p className="text-sm text-slate-500 mt-2">
          This link is not one we can open. Check that it was copied whole &mdash; they are long,
          and mail programs sometimes cut them &mdash; or ask Bredell Ferreira to send it again.
        </p>
      </Shell>
    )
  }

  const closed = !isOpen(request.state)

  return (
    <Shell wide>
      <div className="mb-4">
        <h1 className="text-lg font-semibold text-slate-800">{request.title}</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Bredell Ferreira{request.signerName ? ` · for ${request.signerName}` : ''}
        </p>
      </div>

      {/*
        ON THE FIRM'S PAPER, AT 1:1. The same `.ltr-page` wrapper and the same letterCss the editor
        and the library preview use -- one renderer, so a debtor reading a notice and a collector
        writing one are looking at the same document.

        THE LETTERHEAD PRINTS ONCE, AT THE HEAD OF IT, which is the firm's third and current
        instruction and is what letterCss's own `no-repeat` already does on one continuous sheet.
        See the note on `page` above for how it got here and back.

        THE WHOLE DOCUMENT, DOWN THE PAGE, with the signing bar stuck to the foot of the window
        (Stephan, 3 Dec). It used to scroll in a box of its own with the controls below it; the
        guide now brings each place that needs an answer to the signer instead. The grey behind
        it is a desk, so the paper reads as paper.
      */}
      <style>{SLOT_CSS}</style>
      <div ref={deskRef} className="rounded-xl bg-slate-200/70 p-2 sm:p-4 mb-5 overflow-x-auto"
        onClick={(e) => {
          const slot = (e.target as HTMLElement).closest<HTMLElement>('[data-slot]')
          if (slot?.dataset.slot) go(slot.dataset.slot)
          else if (open && (e.target as HTMLElement).closest('.ltr-sig') && stops.every((k) => {
            const b = request.blanks.find((x) => x.key === k)
            return !b?.required || (filled[k] ?? '').trim() !== ''
          })) go(SIGN_STOP)
        }}>
        <div className="mx-auto shadow-lg relative" style={{ width: `${page.widthMm}mm`, zoom }}>
          <style>{letterCss({ ...blankLetter(), blocks: request.body }, page)}</style>
          {/*
            ONE CONTINUOUS SHEET. `minHeight: 0` undoes letterCss's own page height, which would
            otherwise pad a short document out to a full A4 and leave the signing controls below
            the fold on a one-paragraph mandate.
          */}
          {/*
            THE LETTERHEAD'S HEAD AT THE TOP AND ITS FOOT AT THE BOTTOM, NOTHING IN BETWEEN. Drawn as
            one whole A4 behind a continuous sheet, page one's footer landed 297mm down -- across
            clause 5 of the mandate (the firm circled it, 18 Oct). The sheet is one scroll with no
            page ends, so it carries the two bands the letterhead is made of: the head cut from the
            top of the image, the foot from the bottom of it, each the height of its margin. The PDF
            is where the full letterhead goes on every page.
          */}
          <div className="ltr-page" style={{ minHeight: 0, backgroundImage: 'none', position: 'relative' }}>
            {page.backgroundUrl && (
              <>
                <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0" data-testid="sign-letterhead-head"
                  style={{ height: `${page.marginTopMm}mm`, backgroundImage: `url("${page.backgroundUrl}")`, backgroundSize: `${page.widthMm}mm ${page.heightMm}mm`, backgroundRepeat: 'no-repeat', backgroundPosition: 'top left' }} />
                <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0" data-testid="sign-letterhead-foot"
                  style={{ height: `${page.marginBottomMm}mm`, backgroundImage: `url("${page.backgroundUrl}")`, backgroundSize: `${page.widthMm}mm ${page.heightMm}mm`, backgroundRepeat: 'no-repeat', backgroundPosition: 'bottom left' }} />
              </>
            )}
            <div ref={bodyRef} className="ltr-body relative" dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        </div>
      </div>

      {closed ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-start gap-2 text-sm text-slate-700">
            <Check size={16} className="mt-0.5 shrink-0 text-[var(--c-green)]" />
            <span>
              {SIGNING_CLOSED[request.state as Exclude<typeof request.state, 'sent'>]}
              {request.signedName && request.signedAt && (
                <span className="block text-xs text-slate-500 mt-1">
                  Signed by {request.signedName} on{' '}
                  {new Date(request.signedAt).toLocaleDateString('en-ZA')}.
                </span>
              )}
            </span>
          </p>
          {/* THE MARK IS NOT REPEATED HERE. It is on the rules it was made on, in the document
              above -- see the note on `mark`. A second copy of it in a card would be the firm's
              "it just randomly hangs down there" put back under a different heading. */}
        </div>
      ) : (
        /*
          THE BAR THAT WALKS THEM THROUGH IT (Stephan, 3 Dec -- see signingGuide.ts).

          STUCK TO THE FOOT OF THE WINDOW, so the document above is the whole of what the signer
          reads and the one thing being asked is always in the same place. It used to be a form
          UNDER the document: nineteen boxes, two drawings, a tick and a button, met only after
          scrolling past four pages.

          ONE THING AT A TIME, AND THE DOCUMENT SHOWS WHERE. Each stop scrolls its place in the
          agreement into view and rings it; what is typed here is drawn there as it is typed, so
          what is being signed is still what is being read.
        */
        <div ref={dockRef} data-testid="sign-dock"
          className="sticky bottom-3 z-10 rounded-xl border border-slate-200 bg-white p-4 space-y-3
            shadow-[0_8px_30px_rgba(15,23,42,0.18)]">
          {stops.length > 0 && (
            <div className="flex items-center gap-3">
              <div className="h-1.5 flex-1 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full rounded-full bg-[#c9a052] transition-[width]"
                  style={{ width: `${progress.of === 0 ? 100 : Math.round((progress.done / progress.of) * 100)}%` }} />
              </div>
              <span className="text-[11px] text-slate-500 tabular-nums" data-testid="sign-progress">
                {progress.done} of {progress.of} filled in
              </span>
            </div>
          )}

          {stop === null && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-700">
                {progress.of > progress.done
                  ? `There ${progress.of - progress.done === 1 ? 'is 1 thing' : `are ${progress.of - progress.done} things`} to fill in, then your signature. We will take you to each one.`
                  : 'Check the details in the document, then sign.'}
              </p>
              <button type="button" onClick={() => go(nextStop(stops, request.blanks, filled, null))}
                className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-lg bg-navy-900 text-white">
                Start <ChevronRight size={15} />
              </button>
            </div>
          )}

          {current && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); go(nextStop(stops, request.blanks, filled, current.key)) }}>
              <BlankField b={current} filled={filled} set={set} />
              <div className="flex items-center justify-between gap-2">
                <button type="button" disabled={stops.indexOf(current.key) === 0}
                  onClick={() => go(stops[stops.indexOf(current.key) - 1])}
                  className="inline-flex items-center gap-1 text-sm px-3 py-2 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-40">
                  <ChevronLeft size={15} /> Back
                </button>
                <span className="text-[11px] text-slate-400">
                  {stops.indexOf(current.key) + 1} of {stops.length}
                  {!current.required && ' · optional'}
                </span>
                <button type="submit"
                  className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-lg bg-navy-900 text-white">
                  Next <ChevronRight size={15} />
                </button>
              </div>
            </form>
          )}

          {stop === SIGN_STOP && (<>
          {request?.mode !== 'accept' && (<>
          {/*
            DRAW IT OR TYPE IT, AND ONE BOX INSTEAD OF TWO (Stephan, 3 Dec). A finger on a
            telephone draws a poor signature and some people will not try; a typed name set as a
            signature is the alternative every signing service offers. The mark is still an image
            on the document either way, and the name is still typed -- ECTA s13's two limbs.

            THE INITIALS ARE NOT ASKED FOR. They were a second drawing, "these go at the foot of
            every page"; they are now made from the name (initialsOf), which is what initials are.
          */}
          <div className="flex items-center gap-1.5" role="tablist" aria-label="How to sign">
            {(['draw', 'type'] as const).map((m) => (
              <button key={m} type="button" role="tab" aria-selected={signMode === m}
                onClick={() => setSignMode(m)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-sm ${signMode === m
                  ? 'border-[#c9a052] bg-gold-50 text-slate-900' : 'border-slate-200 text-slate-600'}`}>
                {m === 'draw' ? <PenLine size={14} /> : <Type size={14} />}
                {m === 'draw' ? 'Draw' : 'Type'}
              </button>
            ))}
          </div>
          {signMode === 'draw' ? (
            <SignaturePad label="Your signature" height={130} onChange={setSignature} />
          ) : (
            <div>
              <span className="text-xs font-medium text-slate-600">Your signature</span>
              <div data-testid="sign-typed" className="mt-1 rounded-lg border-2 border-dashed border-slate-300 bg-white
                h-[130px] flex items-center justify-center px-4 overflow-hidden">
                <span style={{ fontFamily: SCRIPT, fontStyle: 'italic', fontSize: 40, lineHeight: 1 }}
                  className={signer.trim() ? 'text-slate-900 whitespace-nowrap' : 'text-slate-400 text-sm not-italic'}>
                  {signer.trim() || 'Type your full name and it is set here'}
                </span>
              </div>
            </div>
          )}
          </>)}

{(!asksSignatory || signMode === 'type') && request?.mode !== 'accept' && (
          <label className="block">
            <span className="text-xs font-medium text-slate-600">{asksSignatory ? 'Name of the person signing' : 'Your full name'}</span>
            <input value={signer} onChange={(e) => (asksSignatory ? set(SIGNATORY, e.target.value) : setName(e.target.value))}
              placeholder="As it appears on your ID"
              className="mt-1 w-full text-sm rounded-lg border border-slate-200 px-3 py-2" />
            {/*
              THE DRAWING IS THE MARK AND THE NAME IS THE IDENTIFICATION. ECTA s13 wants a method
              that identifies the person AND indicates their approval; a squiggle alone identifies
              nobody, which is why both are asked for and both are required.
            */}
            <span className="block text-[11px] text-slate-400 mt-1">
              Typed, so the document says who signed it as well as carrying the mark.
            </span>
          </label>
          )}

          <label className="flex items-start gap-2 text-sm text-slate-700 cursor-pointer select-none">
            <input type="checkbox" className="mt-1 shrink-0" checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)} />
            <span>
              {request?.mode === 'accept'
                ? `I${request.signerName ? `, ${request.signerName},` : ''} have read this payment arrangement and I confirm and accept it.`
                : 'I have read this document and I intend my signature above to be my signature on it.'}
            </span>
          </label>

          {problem && <p className="text-sm text-negative-700">{problem}</p>}

          <div className="flex items-center gap-2">
            {stops.length > 0 && (
              <button type="button" onClick={() => go(stops[stops.length - 1])}
                className="inline-flex items-center gap-1 text-sm px-3 py-2 rounded-lg border border-slate-200 text-slate-600">
                <ChevronLeft size={15} /> Back
              </button>
            )}
            <button type="button" onClick={() => void submit()} disabled={busy}
              className="inline-flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-lg
                bg-navy-900 text-white disabled:opacity-50">
              {busy ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
              {busy ? 'Submitting…' : request?.mode === 'accept' ? 'Confirm and accept' : 'Sign this document'}
            </button>
            <span className="text-[11px] text-slate-400">{request?.mode === 'accept' ? 'It can only be accepted once.' : 'It can only be signed once.'}</span>
          </div>
          </>)}
        </div>
      )}
    </Shell>
  )
}

/** The page's own frame. Nothing from the app's shell: a signer is not a user. See the header. */
/**
 * ONE BOX, FOR ONE THING THE DOCUMENT COULD NOT ANSWER.
 *
 * THE FIRM: "if there's any missing documentation, make provisions for that being filled in by the
 * individual completing the document." These used to be one long list under the document; the
 * guide now shows them one at a time. Typing into one redraws the sheet above, so what is being
 * signed is what is being read.
 */
/** A script face every device has one of. A typed signature is drawn in it, here and on the document. */
const SCRIPT = "'Snell Roundhand', 'Segoe Script', 'Bradley Hand', 'Brush Script MT', 'Apple Chancery', cursive"

/**
 * WORDS AS AN IMAGE: a typed signature, and the initials for the foot of every page.
 *
 * A PNG, because that is what a drawn signature is and everything downstream -- the signed copy,
 * the PDF, the stamp -- takes one image and does not care how it was made. Sized to the text, with
 * the type shrunk until a long name fits rather than cut off at the edge.
 */
function inkImage(text: string, height: number, script: boolean): string | null {
  if (!text.trim()) return null
  const canvas = document.createElement('canvas')
  const ratio = 2
  const width = 600
  canvas.width = width * ratio
  canvas.height = height * ratio
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(ratio, ratio)
  let size = Math.round(height * 0.5)
  const face = (px: number) => (script ? `italic ${px}px ${SCRIPT}` : `600 ${px}px Georgia, 'Times New Roman', serif`)
  ctx.font = face(size)
  while (size > 14 && ctx.measureText(text).width > width - 40) { size -= 2; ctx.font = face(size) }
  ctx.fillStyle = '#0f172a'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 20, height / 2)
  return canvas.toDataURL('image/png')
}

/**
 * A PLACE IN THE DOCUMENT THAT WANTS AN ANSWER. Gold where it is still empty, quiet once it is
 * answered, ringed while it is the one being asked. Scoped under `.ltr-body` and never part of
 * letterCss: these exist on the signing page's own copy and nowhere else.
 */
const SLOT_CSS = `
/* INLINE-BLOCK, because Charter's own ascent and descent make an inline box two thirds the height
   of its letters: the outline of a plain inline span ran through the middle of the words. */
.ltr-body .sign-slot { cursor: pointer; display: inline-block; max-width: 100%; vertical-align: baseline; line-height: 1.35; border-radius: 2px; padding: 0 1.2mm; }
.ltr-body .sign-slot.is-empty { background: #fdf3d7; color: #8a6a1c; font-style: italic; outline: 1px dashed #c9a052; }
.ltr-body .sign-slot.is-empty.is-optional { background: #f1f5f9; color: #64748b; outline-color: #cbd5e1; }
.ltr-body .sign-slot.is-answered { background: #f6f8fb; }
.ltr-body .sign-slot.is-active { outline: 2px solid #0f172a; outline-offset: 1px; background: #fff7df; }
`

function BlankField({ b, filled, set }: {
  b: Blank
  filled: Record<string, string>
  set: (key: string, value: string) => void
}) {
  return (
    <label className="block" data-testid="sign-field">
      <span className="block text-xs text-slate-500 mb-1">
        {b.label}
        {!b.required && <span className="text-slate-400"> — optional</span>}
      </span>
      {b.kind === 'lines' ? (
        <textarea rows={3} value={filled[b.key] ?? ''}
          onChange={(e) => set(b.key, e.target.value)}
          className="w-full text-sm rounded-lg border border-slate-200 px-2 py-1.5" />
      ) : b.kind === 'choice' ? (
        /*
          A CHOICE RATHER THAN A SENTENCE. THE FIRM: "rather give the option, for
          example, monthly, weekly, or bi-weekly, or other, and then you can type in
          other." A typed frequency is forty spellings of four things, and the one that
          reaches an arrangement decides when the firm expects to be paid.
        */
        <div className="flex flex-wrap gap-1.5">
          {(b.options ?? []).map((option) => {
            const chosen = (filled[b.key] ?? '').trim() === option
              || (option === 'Other' && !!(filled[b.key] ?? '').trim()
                  && !(b.options ?? []).includes((filled[b.key] ?? '').trim()))
            return (
              <button key={option} type="button"
                onClick={() => set(b.key, option === 'Other' ? '' : option)}
                className={`px-3 py-1.5 rounded-lg border text-sm ${chosen
                  ? 'border-[#c9a052] bg-gold-50 text-slate-900'
                  : 'border-slate-200 text-slate-600'}`}>
                {option}
              </button>
            )
          })}
          {/* "OTHER" IS A BOX, not a dead end: picking it has to leave somewhere to say
              what it is, or the choice is three options and a refusal. */}
          {!(b.options ?? []).includes((filled[b.key] ?? '').trim()) && (
            <input value={filled[b.key] ?? ''} aria-label={`${b.label} — other`}
              placeholder="Say how often"
              onChange={(e) => set(b.key, e.target.value)}
              className="flex-1 min-w-[10rem] text-sm rounded-lg border border-slate-200 px-2 py-1.5" />
          )}
        </div>
      ) : b.kind === 'total' ? (
        /*
          A TOTAL IS SHOWN, NOT ASKED.
          
          The firm's own form has "Total income" under three lines and "Total expenses"
          under eight, as boxes. A debtor who types a total that does not equal their
          own lines gives the firm a figure it cannot use -- and the gap between the two
          totals is the whole of what an affordability assessment is read for. So it
          adds itself up, in front of them, as they type.
          
          AND IT IS NOT AN INPUT AT ALL. Disabled would still post a value; this draws
          no field, so there is nothing for a browser to send and withFilled recomputes
          it regardless -- the one figure on this form a debtor would gain by editing.
        */
        <div className="flex items-center justify-between gap-2 rounded-lg
          border border-slate-200 bg-slate-50 px-2 py-1.5">
          <span className="text-xs text-slate-500">Worked out for you</span>
          <span className="text-sm font-medium tabular-nums text-slate-800">
            {totalOf(b, filled) === null
              ? '—'
              : formatMoney(totalOf(b, filled) ?? 0)}
          </span>
        </div>
      ) : b.kind === 'count' ? (
        /*
          A COUNT HAS NO RAND SIGN. The firm's own form prints "Number of instalments
          proposed  R ___", and a form that draws an R in front of a count is a form
          somebody answers in rands -- which would reach a collector as an offer to pay
          twelve rand.
        */
        <input type="text" inputMode="numeric" value={filled[b.key] ?? ''}
          placeholder="12"
          onChange={(e) => set(b.key, e.target.value.replace(/\D/g, '').slice(0, 3))}
          className="w-full text-sm rounded-lg border border-slate-200 px-2 py-1.5" />
      ) : b.kind === 'amount' ? (
        /*
          THE R IS DRAWN, NOT TYPED. THE FIRM: "there is an R -- some people can put R
          for rand and others could not. That might influence the way that the payment
          is captured." So the box takes digits and the rand sign is part of the form;
          amountOf still reads a pasted "R 1 500,00" because somebody will paste one.
        */
        <div className="flex items-center gap-2">
          <span className="text-sm text-slate-500">R</span>
          <input type="text" inputMode="decimal" value={filled[b.key] ?? ''}
            placeholder="0,00"
            onChange={(e) => set(b.key, e.target.value)}
            className="flex-1 text-sm rounded-lg border border-slate-200 px-2 py-1.5" />
          {/* SAID BACK AS A FIGURE, so a debtor sees what the firm will read. A typo is
              obvious here and invisible in the raw string. */}
          {amountOf(filled[b.key] ?? '') !== null && (
            <span className="text-xs text-slate-500 tabular-nums">
              = {formatMoney(amountOf(filled[b.key] ?? '') ?? 0)}
            </span>
          )}
        </div>
      ) : (
        /*
          A DATE PICKER FOR A DATE, on an iPad and on a telephone alike -- the first
          payment date is the field a debtor is most likely to write as "next Friday",
          which is not something the firm can diarise.
        */
        <input type={b.kind === 'date' ? 'date' : 'text'} value={filled[b.key] ?? ''}
          onChange={(e) => set(b.key, e.target.value)}
          className="w-full text-sm rounded-lg border border-slate-200 px-2 py-1.5" />
      )}
    </label>
  )
}

function Shell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8">
      <div className={`mx-auto ${wide ? 'max-w-3xl' : 'max-w-lg'}`}>{children}</div>
    </div>
  )
}
