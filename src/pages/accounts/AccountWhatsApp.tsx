import { useEffect, useMemo, useState } from 'react'
import { FileText, Loader2, MessageCircle } from 'lucide-react'
import { Modal } from '../../components/ui/Modal'
import { FileActions } from '../../components/ui/FileActions'
import { downloadBlob } from '../../lib/fileSave'
import { RecordAction } from '../../components/record/RecordShell'
import { WhatsAppSentModal } from '../../components/record/WhatsAppButton'
import { fetchLibrary, type LibraryTemplate } from '../../lib/templateLibrary.ts'
import { parseLetter } from '../../lib/letterDocument.ts'
import { letterPdfBytes } from '../../lib/letterAttachment.ts'
import { letterFilename } from '../../lib/letterPdf.ts'
import { missingFieldsNote, renderTemplate } from '../../lib/messageTemplates'
import { UseTemplate } from '../../components/library/UseTemplate'
import { whatsAppLink, whatsAppNumber } from '../../lib/whatsapp'
import { letterKindOf, letterNameForDebtor, whatsAppLetterTemplate } from '../../lib/whatsappLetters'

/**
 * WHATSAPP FROM A DEBTOR'S ACCOUNT: A MESSAGE, OR A LETTER (S9, 19 Oct). The firm: "it would say,
 * okay, I wanna send a section 129 via WhatsApp. It copies that text that needs to be there, and then
 * it downloads the attachment ... so that you can upload it on WhatsApp."
 *
 * One box: the number (asked only where there is more than one cellphone), then what to send -- a
 * message, or any letter in the library written for this debtor. A letter is drawn as the same PDF
 * the email would attach the moment the letter is chosen, and then ONE PRESS does the rest: the PDF
 * downloads, the letter's short covering line (whatsappLetters.ts) is copied, and WhatsApp opens on
 * the debtor's number with that line typed in. The firm, after a first version that asked for two
 * presses and so sent a final notice with nothing attached: "automatically, you should copy the
 * message and then open the person on WhatsApp ... and it should download the PDF so you can just
 * attach it."
 *
 * ONE PRESS IS POSSIBLE ONLY BECAUSE THE PDF IS ALREADY DRAWN. Safari starts neither a download nor
 * another app from the end of an `await`, so all three happen synchronously inside the tap, on a
 * blob made before it. The download is a plain `download` link in THIS tab -- not the share sheet,
 * which is a modal the WhatsApp link would close, and not a new tab, which Safari would count as a
 * second popup and block -- and the WhatsApp link is the real `<a>` the tap landed on, so the one
 * navigation Safari allows a tap is WhatsApp's. The Save button stays underneath for the device
 * that still does not keep the file.
 *
 * And on the way back, how many messages went -- the same question as a plain WhatsApp, charged the
 * same way by the page (recordWhatsApp), with the letter named on the timeline.
 *
 * THE MESSAGE IS WRITTEN HERE, NOT IN WHATSAPP (Raptor H22, S24, 30 Nov). The firm asked for the
 * timeline to show "Whatsapp Message Sent" opening to "the full message that was sent" -- and
 * Raptor can only keep words it has seen. So the box holds the message: the opening line, or any
 * of the library's short messages through Use a template (WhatsApp takes the SMS wording, as
 * kindForChannel says), or a letter's covering line, each editable before the press. What is in
 * the box at the press is what is typed into WhatsApp and what is recorded. A clerk can still
 * change it in the chat; where their number is connected (docs/whatsapp-integration.md) the
 * record is then corrected to what actually went.
 *
 * A TEMPLATE THAT NEEDS A DOCUMENT BRINGS IT (Stephan, 30 Nov: "when a template is selected and a
 * document is needed to be sent along with the message, then the document is auto downloaded").
 * Choosing a letter draws its PDF there and then, and the one press downloads it. It cannot be
 * put INTO the chat from here: a wa.me link carries words only, and the one way to attach a file
 * without a hand is to send through Meta's API, which Meta charges for per message.
 */
export function AccountWhatsApp({ numbers, opening, values, audience, reference, onSent, className }: {
  numbers: { label: string; value: string }[]
  /** The opening line for a plain message. */
  opening: string
  /** The account's merge values, which fill a template, the letter and its covering line. */
  values: Record<string, string>
  audience: 'individual' | 'company'
  /** For the PDF's filename. */
  reference: string | null
  /** How many went, said on the way back; which letter if one did; and the words handed to WhatsApp. */
  onSent: (number: string, count: number, letter: { name: string; seedKey: string | null } | null,
    message: { text: string; templateName: string | null }) => void
  className: string
}) {
  const reachable = useMemo(() => numbers
    .map((n) => ({ ...n, wa: whatsAppNumber(n.value) }))
    .filter((n): n is typeof n & { wa: string } => !!n.wa)
    .filter((n, i, all) => all.findIndex((m) => m.wa === n.wa) === i), [numbers])
  const [open, setOpen] = useState(false)
  const [to, setTo] = useState(0)
  const [letters, setLetters] = useState<LibraryTemplate[] | null>(null)
  /* The message as it will be typed into WhatsApp, and the library template it came from. */
  const [text, setText] = useState(opening)
  const [templateName, setTemplateName] = useState<string | null>(null)
  const [missing, setMissing] = useState<string[]>([])
  /* The letter chosen and, once drawn, the PDF. */
  const [chosen, setChosen] = useState<LibraryTemplate | null>(null)
  const [ready, setReady] = useState<{ blob: Blob; filename: string } | null>(null)
  const [drawing, setDrawing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState<{ number: string; letter: { name: string; seedKey: string | null } | null; text: string; templateName: string | null } | null>(null)

  useEffect(() => {
    if (!open || letters) return
    fetchLibrary('collections')
      .then((rows) => setLetters(rows.filter((r) => r.kind === 'letter' && r.format === 'document' && r.active
        && (r.audience === null || r.audience === audience))))
      .catch(() => setLetters([]))
  }, [open, letters, audience])

  if (reachable.length === 0) {
    return <RecordAction icon={MessageCircle} label="WhatsApp"
      title={numbers.length ? 'None of the numbers on file is a cellphone WhatsApp can reach' : 'No cellphone number on file yet'} />
  }
  const number = reachable[Math.min(to, reachable.length - 1)]

  async function draw(t: LibraryTemplate) {
    setChosen(t); setReady(null); setError(null); setDrawing(true)
    try {
      const doc = parseLetter(t.body)
      if (!doc) throw new Error(`${t.name} could not be read back.`)
      /* THE SAME PDF THE EMAIL WOULD ATTACH, refused the same way where a field cannot be filled. */
      const bytes = await letterPdfBytes({ doc, scope: 'collections', values, filled: true, name: t.name })
      const name = letterNameForDebtor(t.name)
      /* The letter's covering line replaces what was in the box: the PDF is the notice and this is
         what introduces it. Still editable, like any other message here. */
      const line = renderTemplate(whatsAppLetterTemplate(t.seedKey), { ...values, letter_name: name })
      setText(line.text)
      /* A field the line could not fill is named under the box, as a template's is. */
      setTemplateName(null); setMissing(line.missing)
      setReady({ blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }), filename: letterFilename(t.name, reference) })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setDrawing(false)
    }
  }

  const reset = () => { setChosen(null); setReady(null); setError(null); setText(opening); setTemplateName(null); setMissing([]) }
  const close = () => { setOpen(false); reset() }
  const letter = chosen && ready ? { name: chosen.name, seedKey: chosen.seedKey ?? null } : null
  const message = text.trim()

  return (
    <>
      <button type="button" onClick={() => { setText(opening); setOpen(true) }} className={className} data-testid="account-whatsapp">
        <MessageCircle size={14} /> WhatsApp
      </button>
      {open && (
        <Modal title="WhatsApp the debtor" onClose={close} width={480}>
          <div className="space-y-4" data-testid="account-whatsapp-box">
            {reachable.length > 1 && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-slate-500">Which number?</p>
                <div className="flex flex-wrap gap-1.5">
                  {reachable.map((n, i) => (
                    <button key={n.wa} type="button" onClick={() => setTo(i)} aria-pressed={i === to}
                      className={`rounded-lg border px-2.5 py-1.5 text-left text-sm ${i === to ? 'border-emerald-600 bg-emerald-50 text-slate-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                      <span className="block font-medium">{n.value}</span>
                      <span className="block text-[11px] text-slate-400">{n.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-500">The message</p>
                {/* THE LIBRARY'S SHORT MESSAGES, filled in against this account. The SMS wording,
                    because it is the only short-text kind the firm writes -- see kindForChannel. */}
                <UseTemplate scope="collections" kind="sms" audience={audience} values={values}
                  onPick={(p) => { setText(p.body); setTemplateName(p.template.name); setMissing(p.missing) }} />
              </div>
              <textarea rows={5} value={text} data-testid="whatsapp-text" aria-label="The WhatsApp message"
                onChange={(e) => setText(e.target.value)}
                className="w-full rounded-lg border border-slate-200 p-2.5 text-[13px] text-slate-800 focus:border-emerald-600 focus:outline-none" />
              {missing.length > 0 && <p className="mt-1 text-xs text-negative-700">{missingFieldsNote(missing)}</p>}
            </div>

            {!chosen ? (
              <div>
                <p className="mb-1.5 text-xs font-medium text-slate-500">Send a letter with it</p>
                {letters === null ? <Loader2 size={16} className="animate-spin text-slate-400" /> : letters.length === 0 ? (
                  <p className="text-sm text-slate-400">No letters in the library for this debtor.</p>
                ) : (
                  <div className="max-h-44 space-y-1 overflow-y-auto" data-testid="whatsapp-letters">
                    {letters.map((t) => (
                      <button key={t.id} type="button" onClick={() => void draw(t)}
                        className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50">
                        <FileText size={14} className="shrink-0 text-slate-400" /> {t.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2 rounded-lg border border-slate-200 p-3" data-testid="whatsapp-letter-ready">
                <div className="flex items-center justify-between gap-2">
                  <p className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-800"><FileText size={14} className="text-slate-400" /> {chosen.name}</p>
                  <button type="button" onClick={reset} className="text-xs text-slate-500 hover:text-slate-700">Take the letter off</button>
                </div>
                {drawing && <p className="inline-flex items-center gap-2 text-sm text-slate-500"><Loader2 size={14} className="animate-spin" /> Drawing the PDF…</p>}
                {error && <p className="text-sm text-negative-700">{error}</p>}
                {ready && (
                  <div>
                    <p className="mb-1.5 text-xs text-slate-500">The PDF did not download? Save it here</p>
                    <FileActions name={ready.filename} fetchFile={async () => ready.blob} testId="whatsapp-letter-pdf" />
                  </div>
                )}
              </div>
            )}

            <div>
              {/* A letter still being drawn, or one that could not be: no press until it is settled,
                  because the press with nothing to download is the final notice sent bare. */}
              {chosen && !ready ? (
                <span className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg bg-slate-200 px-3.5 py-2 text-sm font-medium text-slate-500">
                  <MessageCircle size={14} /> Send on WhatsApp
                </span>
              ) : (
                <a href={whatsAppLink(number.wa, message)} target="_blank" rel="noopener noreferrer" data-testid="whatsapp-link" data-number={number.wa}
                  onClick={() => {
                    if (ready) {
                      /* IN THIS ORDER, all inside the tap and before the link navigates: the file, then the line. */
                      downloadBlob(ready.blob, ready.filename, { sameTab: true })
                      void navigator.clipboard?.writeText(message).catch(() => {})
                    }
                    setAsking({ number: number.value, letter, text: message, templateName })
                    close()
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-700">
                  <MessageCircle size={14} /> {ready ? 'Send on WhatsApp' : 'Open WhatsApp'}
                </a>
              )}
              <p className="mt-2 text-xs text-slate-500">
                {ready
                  ? `Downloads the PDF, copies this message and opens WhatsApp on ${number.value}. In the chat, attach the PDF with + then Document (on an iPad it is in Files, under Downloads).`
                  : `Opens WhatsApp on ${number.value} with this message typed in. It goes on the account as written here.`}
              </p>
            </div>
          </div>
        </Modal>
      )}
      {asking && (
        <WhatsAppSentModal number={asking.number}
          charged={`Each message is charged R25 under Annexure B item 1(a), as correspondence${asking.letter ? `, the ${asking.letter.name} with it` : ''}.${
            letterKindOf(asking.letter?.seedKey) === 'aod' ? ' The acknowledgement of debt is also charged under item 4(a).' : ''}`}
          onDone={(count) => { onSent(asking.number, count, asking.letter, { text: asking.text, templateName: asking.templateName }); setAsking(null) }}
          onClose={() => setAsking(null)} />
      )}
    </>
  )
}
