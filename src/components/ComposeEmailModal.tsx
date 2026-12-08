import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent } from 'react'
import { Loader2, Paperclip, Plus, X } from 'lucide-react'
import { Modal, FormField, inputClass } from './ui/Modal'
import { draftKeyFor, dropDraft, findDraft, saveDraft, type MailDraft } from '../lib/mailDrafts'
import { AttachLetter } from './letters/AttachLetter'
import { UseTemplate } from './library/UseTemplate'
import { buildLetterAttachment } from '../lib/letterAttachment.ts'
import { fileSize } from '../lib/fileSize.ts'
import { fetchLibrary } from '../lib/templateLibrary.ts'
import { missingFieldsNote } from '../lib/messageTemplates'
import { RecipientField } from './RecipientField'
import { SendToChecklist } from './SendToChecklist'
import { defaultSendTo, toLine, type SendToOption } from '../lib/sendTo.ts'
import { DictateButton } from './ui/Dictate'
import { DICTATION_LANGUAGES, storedLanguage } from '../lib/dictation'
import { useAuth } from '../store/AuthContext'
import { FIRM_UNSET, emailBodyCss, fetchFirmSettings, type FirmSettings } from '../lib/firmSettings'
import { emailBodyHtml, emailBodyStyle } from '../lib/emailStyle.ts'
import { QUOTE_MARK, composeBody, signatureHtml } from '../lib/emailSignature.ts'
import { normaliseRecipients, notAddresses, recipientList } from '../lib/recipientSuggest.ts'
import { useAppStore } from '../store/AppStore'
import { fetchAttachment } from '../lib/userMail'
import { fetchForwardAttachments, leftOffNote } from '../lib/forwardAttachments'
import { useSpellGate } from './SpellGate'
import { spellCheckEnabled } from '../lib/spellCheck'

/**
 * How much may travel with one message.
 *
 * Vercel caps a serverless request body at 4.5 MB and base64 adds a third, so the real ceiling is
 * around 3 MB of files. Refused HERE, with the number said out loud, because the alternative is a
 * 413 from the platform that arrives as "Could not reach the server" after the wait -- and a
 * collector who has just attached a debtor's bank statements deserves better than that.
 */
const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024

/**
 * And how much the whole request may be.
 *
 * Vercel refuses a serverless body over 4.5 MB at the EDGE: the function never runs, so there is
 * nothing in its logs and the browser gets a 413 with no JSON in it. Held just under, so the
 * refusal is ours and says what to do -- see the check at the point of sending, which measures the
 * JSON rather than the files, because a forwarded message's inline pictures are in it too.
 */
const MAX_REQUEST_BYTES = 4 * 1024 * 1024

/** How long one forwarded file may take to come out of the mailbox before the forward stops waiting for it (S21). */
const FORWARD_FETCH_MS = 45_000

interface Attached { filename: string; contentType: string; size: number; content: string }

/**
 * Sends via the current user's connected mailbox (Settings → Integrations) and, on success,
 * hands the sent subject/body back to the caller to log as an Activity.
 */
export function ComposeEmailModal({
  to,
  recipients,
  sendTo,
  letterContext,
  initialSubject,
  initialBody,
  initialAttachments,
  forwardAttachments,
  initialMissing,
  quotedHtml,
  appendHtml,
  appendNote,
  title,
  contextNote,
  inReplyTo,
  initialCc,
  quoted,
  onClose,
  onSent,
  quotedLoading = false,
  quoteKind = 'forward',
  draftKey: draftKeyProp,
  forwardOf,
}: {
  /** Pre-filled recipient. Optional: a deal often has no contact of its own to default to. */
  to?: string
  /**
   * Addresses to offer as suggestions — everyone already known on the client, lead or deal.
   *
   * The field stays typeable rather than becoming a locked dropdown. A deal frequently has no
   * contact of its own, and the person who needs to receive a quotation is often someone whose
   * address is in the salesperson's head and not yet in the CRM. Refusing to send until they
   * stop and create a contact record is how a CRM gets worked around instead of used.
   */
  recipients?: { email: string; label?: string }[]
  /**
   * EVERY EMAIL ADDRESS ON THE ACCOUNT, OFFERED AS A LIST TO TICK (Raptor H22), where this is an account's email.
   *
   * Stephan: "can it immediately ask you which email addresses you want to send this email, from all the stuff that's
   * loaded on." Given, the To line is a checklist of the file's addresses -- the primary ticked, nobody else; anybody
   * not on the file goes on the Cc line. Absent (the mailbox, a client, a deal), To is the one text box it was.
   * Everybody ticked goes on the one email, so it is one item 1(a) fee. See src/lib/sendTo.ts.
   */
  sendTo?: SendToOption[]
  /**
   * What a letter would be merged against, where this message is about an account.
   *
   * ABSENT EVERYWHERE ELSE, and that is the rule rather than an oversight: a letter is written
   * against a debtor account, and the merge fields on the sales side are a different set
   * entirely. A quotation follow-up to a lead has nothing to attach a section 129 to.
   */
  /**
   * The account this email is about, where there is one.
   *
   * `audience` rides along HERE rather than as a prop of its own because this modal is opened
   * from leads, deals, clients and the mail page as well, and none of those has a debtor kind.
   * letterContext is already the bundle that means "this is about a debtor account", so anything
   * only true of an account belongs in it rather than as an eighth optional prop everybody else
   * has to ignore.
   */
  letterContext?: {
    values: Record<string, string>
    reference: string | null
    audience?: 'individual' | 'company'
  }
  /**
   * Where this message will end up, said before it is sent rather than discovered afterwards.
   *
   * Sending from inside a deal files the message on the deal, the client and the lead at once,
   * which is not obvious from a modal that only shows a To field — and someone who assumes it
   * vanished into the deal alone will go and send it from somewhere else instead.
   */
  contextNote?: string
  /** Pre-filled subject, e.g. "Re: ..." when replying to a received email. */
  initialSubject?: string
  /**
   * Pre-filled body, for a template or a standard wording. No caller passes one today.
   *
   * Deliberately NOT used to quote the message being replied to, which is what it was for and
   * which was removed: a debtor's reply already carries their client's own quoted chain, so
   * quoting it again opened the box with two layers of "> " before the agent typed anything.
   */
  initialBody?: string
  /**
   * FILES THE BOX OPENS WITH, already drawn.
   *
   * FOR THE ONE DOCUMENT THAT CANNOT BE PICKED FROM THE LIBRARY. Every other attachment here is a
   * stored letter merged against the account, and the picker handles those. A payment simulation
   * is built out of ARITHMETIC -- its length is the answer -- and the only screen that has the
   * figures is the calculator beside the promise form. So the calculator draws the PDF and opens
   * this box with it already on the message, rather than this box learning how to run a
   * projection.
   *
   * SEEDED, NOT LOCKED. It goes into the same `files` list as everything else, which means it can
   * be removed like everything else -- a collector who opens the box, decides the figures are
   * wrong and writes an ordinary email instead must not be left attaching a simulation they no
   * longer mean.
   */
  initialAttachments?: Attached[]
  /**
   * THE FILES ON A MESSAGE BEING FORWARDED, fetched out of the mailbox when the box opens (the
   * firm, R-8: a forward "removes the attachment"). Seeded into the same list as everything else,
   * so each can still be removed by hand, and sending waits until they have arrived -- a forward
   * that goes before its files do is the bug this fixes.
   */
  forwardAttachments?: { mailId?: string; accountEmailId?: string; names: string[] }
  /**
   * Fields the caller's own merge could not fill, where it merged the wording itself.
   *
   * SEEDED FOR THE SAME REASON THE PICKER SETS IT: a covering email arriving with "{{sim_start}}"
   * in the middle of a sentence reads as a mistake somebody made rather than as a field the app
   * could not answer, and the difference is whether the collector fixes it or sends it.
   */
  initialMissing?: string[]
  /**
   * The original, as MARKUP, to be sent underneath whatever is typed.
   *
   * FOR A FORWARD, and it is not editable on purpose. THE FIRM: "I forwarded this email from
   * Raptor and this is what it looks like" -- the corrections table arriving as a column of
   * stacked lines, because a forward quoted the message's plain-text part.
   *
   * It cannot go in the textarea: that box is prose and its contents are escaped into <br>s on
   * send, so markup put there would either be shown to the client as angle brackets or would let
   * anything in a received message be re-sent as live HTML. So it rides alongside, the person
   * writes their covering note above it, and the two are joined only at the moment of sending.
   * Already sanitised by the caller -- see forwardQuoteHtml.
   */
  quotedHtml?: string
  /**
   * MARKUP TO PUT UNDER WHAT SOMEBODY TYPES -- a button, not a quoted message.
   *
   * THE FIRM, of the acknowledgement of debt going out for signature: "in the link, make it nice
   * and big, like just don't make it a link and highlight it blue -- make it like a picture, or
   * like a button that you can see."
   *
   * IT CANNOT COME THROUGH `body`. The box is prose and emailBodyHtml ESCAPES it, which is a fix
   * that stays (a debtor called "Smit & Seun" put a raw ampersand into the markup of a legal
   * notice) -- so a table typed into the message would arrive as the text of a table.
   *
   * SEPARATE FROM quotedHtml although both are appended markup, because the two are different
   * things to the person sending: one is the message being passed on and the sentence under the
   * box says so, and this is something Raptor is adding. Sharing the prop would have the composer
   * telling somebody their acknowledgement of debt "is included below, exactly as it was written".
   */
  appendHtml?: string
  /** One line saying what was added, so nobody wonders what is going out under their words. */
  appendNote?: string
  /** The window's heading. A subject given up front is not always a reply (a mandate, say). */
  title?: string
  /**
   * The Message-ID being replied to, where this is a reply.
   *
   * Passed through to the server, which puts it in the In-Reply-To header so the recipient's own
   * mail client shows the answer inside the thread rather than as a fresh message.
   */
  inReplyTo?: string | null
  /**
   * Everyone else who was on the message being answered, for a reply-all.
   *
   * Shown and EDITABLE, because the list is the part somebody has to be able to check: a
   * reply-all that quietly copied a debtor's attorney would be the firm's mistake, not the
   * sender's, and the only moment to catch it is before Send.
   */
  initialCc?: string
  /**
   * The message being answered, shown UNDER the box and never inside it.
   *
   * The firm: "make it bigger, like Outlook, and you could see at the bottom the previous email
   * that it is going to reply to." Which is what Outlook does -- the quoted original sits below
   * the cursor, readable, and is not something you have to scroll past to start typing.
   *
   * Still not pasted INTO the box, which was tried and removed: a debtor's reply already carries
   * their own client's quoted chain, so quoting it again opened the composer with two layers of
   * "> " before anybody had typed a word.
   */
  quoted?: string
  onClose: () => void
  /**
   * `emailMessageId` is the sent message's own Message-ID, so a reply can be threaded back.
   * `from` is the mailbox it actually left by, which decides where that reply will land.
   */
  onSent: (subject: string, bodyText: string, emailMessageId?: string, from?: string, filedInSent?: boolean,
    /** Who it actually went to, as sent -- the To line after any change in the box, not the address it opened with. */
    sentTo?: string) => void
  /** The forwarded original is still being fetched (S15): the box opens at once and says so. */
  quotedLoading?: boolean
  /**
   * WHAT THE ORIGINAL UNDERNEATH IS (S22): a message passed on, or the one being answered. Only the words change --
   * both ride in the same editable box, because a reply sometimes means filling in the client's own table.
   */
  quoteKind?: 'forward' | 'reply'
  /** Which draft this box is (mailDrafts.ts). Derived from what the box is when not given. */
  draftKey?: string
  /** The message a forward is of, so its draft is told apart from a forward of another. */
  forwardOf?: string
}) {
  const { session, currentUser } = useAuth()
  /*
   * THE FIRM'S OWN PEOPLE, FOUND BY NAME (S21 · Raptor H19). Stephan: "I try to add Rinda ... multiple people to
   * CC." Only the active ones with an address, and never the person writing -- copying yourself is what Sent is for.
   */
  const { users } = useAppStore()
  const colleagues = users
    .filter((u) => u.status === 'Active' && !!u.email && u.id !== currentUser?.id)
    .map((u) => ({ email: u.email, name: u.name }))
  const [address, setAddress] = useState(to ?? recipients?.[0]?.email ?? '')
  /* THE FILE'S ADDRESSES, TICKED (Raptor H22). `address` stays the one string everything else reads (the draft, the
     title, the send), written from the ticks.

     ONE PLACE TO ADD SOMEBODY ELSE, AND IT IS Cc. There was a second box under the list for an address not on the
     file; Stephan, 3 Dec: "there's already a CC function ... and there's another CC thing. Just keep one of them,
     just the CC is fine." So the list is only ticks, and anybody else goes on the Cc line.

     OPENED TO SOMEBODY NOT ON THE FILE (a reply to a stranger who wrote in about the account), there is no list:
     To is the plain box it always was, holding that address. The debtor is never ticked onto a message that was
     opened for somebody else. */
  const toOnFile = !to || (sendTo ?? []).some((o) => o.address.toLowerCase() === to.trim().toLowerCase())
  const listed = !!sendTo && sendTo.length > 0 && toOnFile
  const [chosen, setChosen] = useState<string[]>(() => (listed && sendTo ? defaultSendTo(sendTo, to) : []))
  useEffect(() => {
    if (!listed) return
    setAddress(toLine(chosen))
  }, [listed, chosen])
  const [cc, setCc] = useState(initialCc ?? '')
  /*
   * Open on a reply-all, offered on everything else.
   *
   * The firm: "when you forward an email you should be able to Cc other people." It was reply-all
   * only, which was the wrong half of the rule -- forwarding a debtor's dispute to the client is
   * exactly the message their attorney should be copied on, and an agent who cannot do it here
   * does it in Outlook, which is how mail managed in one place stops being managed in one place.
   *
   * Still not a box on every message. Collapsed it is one quiet line; open by default it is a
   * field nobody fills in and everybody reads past, which is what it was before.
   */
  const [showCc, setShowCc] = useState(initialCc !== undefined)
  const [subject, setSubject] = useState(initialSubject ?? '')
  const [body, setBody] = useState(initialBody ?? '')
  /*
   * THE BOX GROWS WITH WHAT IS TYPED, LIKE OUTLOOK (S21 · Raptor H19). Stephan, 9 Nov, with a screenshot: "The signature
   * is way below the text ... I think do it like Outlook does it." A twelve-row textarea put a one-line message twelve
   * rows above the signature. The textarea is now as tall as its words (two rows at least), the signature follows one
   * blank line under the last of them, and the room for writing is the space below, which a press brings back to the
   * text -- one document, as in Outlook.
   */
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [body])
  const spell = useSpellGate()
  /*
   * THE FIRM'S OWN FACE, IN THE BOX SOMEBODY TYPES IN.
   *
   * The firm asked for Charter "on the letters and… the letters in the emails", and the letters
   * were the easy half -- a PDF carries its font. An email is read in whatever the recipient's
   * machine has, which is why the stored stack names Georgia behind Charter; what this fixes is
   * the end nearer home. The outgoing message has always been wrapped in the firm's face at the
   * firm's size and this box has always been the app's sans-serif, so a paragraph that looked
   * right while it was written broke somewhere else in the inbox.
   *
   * FIRM_UNSET UNTIL IT ARRIVES, which is the same default the account screen uses: the box is
   * usable in the fallback face for the moment the fetch takes rather than blank or jumping in
   * from something obviously wrong.
   */
  const [fetchingForward, setFetchingForward] = useState((forwardAttachments?.names.length ?? 0) > 0)
  const [forwardNote, setForwardNote] = useState('')
  /*
   * A FORWARD NEVER WAITS SILENTLY, OR FOR EVER (S21 · Raptor H19). Stephan, 10 Nov, forwarding the Thriftgen
   * partnership agreement to Julian: "it literally just doesn't want to send." No send ever reached the server: Send
   * was greyed out while the PDF was fetched from his mailbox -- slow that morning, the mailbox sync itself running into
   * the five-minute limit -- and the only word of it was a small "Fetching the attachments" beside Attach. Each file
   * now has FORWARD_FETCH_MS to arrive and is otherwise left off with the note saying so; the Send button says what it
   * is waiting for; and "Send without it" lets the message go at once, the files named as not attached.
   */
  const skipForward = useRef<() => void>(() => {})
  useEffect(() => {
    const wanted = forwardAttachments
    const token = session?.access_token
    if (!wanted || wanted.names.length === 0) return
    if (!token) { setForwardNote(leftOffNote(wanted.names)); setFetchingForward(false); return }
    let cancelled = false
    skipForward.current = () => {
      cancelled = true
      setForwardNote(leftOffNote(wanted.names))
      setFetchingForward(false)
    }
    const fetchOne = (a: Parameters<typeof fetchAttachment>[0]) => Promise.race([
      fetchAttachment(a),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('slow')), FORWARD_FETCH_MS)),
    ])
    void fetchForwardAttachments({ ...wanted, accessToken: token, maxBytes: MAX_ATTACHMENT_BYTES, fetchOne })
      .then(({ files: got, left }) => {
        if (cancelled) return
        setFiles((list) => [...list, ...got])
        setForwardNote(leftOffNote(left))
        setFetchingForward(false)
      })
    return () => { cancelled = true }
    // Once, on open: the message being forwarded does not change under an open box.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [firm, setFirm] = useState<FirmSettings>(FIRM_UNSET)
  useEffect(() => { void fetchFirmSettings().then(setFirm) }, [])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /* Seeded from the caller and then owned here. The initialiser runs once, so a re-render cannot
     put a removed attachment back on the message. */
  const [files, setFiles] = useState<Attached[]>(initialAttachments ?? [])
  /* Named once, when the template lands — not recomputed as the writer edits, because they may
     well be typing the missing figure in by hand and a warning that will not go away is one
     people learn to look past. */
  const [missing, setMissing] = useState<string[]>(initialMissing ?? [])
  /* Non-null while the letter a chosen template carries is being drawn into a PDF. The pick is
     not finished until it is: a covering email that says "please find attached" and attaches
     nothing is worse than no template at all. */
  const [attaching, setAttaching] = useState<string | null>(null)
  /*
   * The language this person dictates in, which is also the one their spelling is checked against.
   * Read once on open: DictateButton owns the picker and remembers the choice, so re-reading it
   * here on every keystroke would be a second source of truth for one setting.
   */
  const [lang] = useState(storedLanguage)
  const fileInput = useRef<HTMLInputElement>(null)
  /*
   * THE FORWARDED ORIGINAL, EDITABLE (S15). Stephan selected part of a forwarded message to delete it and
   * the draft vanished: the original was not on the screen at all -- it went out underneath, unseen -- so
   * there was nothing to edit and Backspace meant Back. It is shown now, as itself, in a box that can be
   * typed in, and what is SENT is what the box holds when Send is pressed. Filled by hand rather than by
   * React so that typing in it is never undone by a re-render.
   */
  const quoteRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (quoteRef.current && quotedHtml != null) quoteRef.current.innerHTML = quotedHtml
  }, [quotedHtml])

  /*
   * THE DRAFT (S15, mailDrafts.ts): saved as it is typed, offered back when the same box opens again, and
   * removed when it is sent. Only once something has been written -- a box opened and closed untouched
   * leaves nothing behind -- and a pause after typing, so a sentence is one save, not forty.
   */
  const draftKey = draftKeyProp ?? draftKeyFor({ title, to, subject: initialSubject, inReplyTo, forwardOf })
  const [waiting, setWaiting] = useState<MailDraft | null>(() => findDraft(draftKey))
  const touched = useRef(false)
  const [quoteTick, setQuoteTick] = useState(0)
  useEffect(() => {
    if (!touched.current) return
    const t = setTimeout(() => {
      if (!body.trim() && subject.trim() === (initialSubject ?? '').trim()) { dropDraft(draftKey); return }
      saveDraft({ key: draftKey, title: title ?? (forwardOf ? 'Forward' : inReplyTo ? `Reply to ${address}` : 'New Email'),
        to: address, cc, subject, body, inReplyTo: inReplyTo ?? null, quotedHtml: quotedHtml ? (quoteRef.current?.innerHTML ?? quotedHtml) : null })
    }, 700)
    return () => clearTimeout(t)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, cc, subject, body, quoteTick])
  const touch = () => { touched.current = true }
  function restore(d: MailDraft) {
    touched.current = true
    setAddress(d.to)
    if (listed && sendTo) {
      /* A restored draft's To line, back as ticks. */
      const parts = recipientList(d.to)
      setChosen(sendTo.map((o) => o.address).filter((a) => parts.some((p) => p.toLowerCase() === a.toLowerCase())))
    }
    setCc(d.cc); if (d.cc) setShowCc(true); setSubject(d.subject); setBody(d.body)
    if (d.quotedHtml && quoteRef.current) quoteRef.current.innerHTML = d.quotedHtml
    setWaiting(null)
  }

  /*
   * Read in the browser and sent as base64 in the same JSON body as the message.
   *
   * Not a separate upload: a file that reaches storage and then fails to send is a file nobody
   * asked for sitting in a bucket, and the message either goes with its attachments or does not go.
   */
  async function attach(e: ChangeEvent<HTMLInputElement>) {
    const chosen = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (chosen.length === 0) return
    setError(null)

    const already = files.reduce((n, f) => n + f.size, 0)
    const adding = chosen.reduce((n, f) => n + f.size, 0)
    if (already + adding > MAX_ATTACHMENT_BYTES) {
      setError(`That is more than ${fileSize(MAX_ATTACHMENT_BYTES)} of attachments, which is as `
        + 'much as one message can carry. Send the larger files in a second email, or share a link.')
      return
    }

    try {
      const read = await Promise.all(chosen.map((file) => new Promise<Attached>((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(new Error(`${file.name} could not be read.`))
        reader.onload = () => resolve({
          filename: file.name,
          contentType: file.type || 'application/octet-stream',
          size: file.size,
          /* A data: URL, so everything up to and including the comma is not the file. */
          content: String(reader.result ?? '').split(',')[1] ?? '',
        })
        reader.readAsDataURL(file)
      })))
      setFiles((list) => [...list, ...read])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That file could not be read.')
    }
  }

  /**
   * One attachment onto the message, through the one size gate.
   *
   * SHARED, because a letter can now arrive two ways — chosen by hand from Attach a letter, or
   * brought along by the email template that carries it. Written twice, one of them would
   * eventually forget the ceiling, and the failure is a 413 from the platform that arrives as
   * "Could not reach the server" after the wait.
   *
   * Returns whether it went on, so a caller that has more to say can tell.
   */
  function addAttachment(file: Attached): boolean {
    /* A two-page notice with a letterhead in it is around 70 KB, but a letterhead somebody
       exported at photographic resolution is not, and the message either goes with its
       attachments or does not go. */
    const already = files.reduce((n, f) => n + f.size, 0)
    if (already + file.size > MAX_ATTACHMENT_BYTES) {
      setError(`That is more than ${fileSize(MAX_ATTACHMENT_BYTES)} of attachments, `
        + 'which is as much as one message can carry.')
      return false
    }
    setError(null)
    setFiles((list) => [...list, file])
    return true
  }

  /**
   * A template chosen from the library: its words, and the letter it posts.
   *
   * THE ATTACHMENT IS THE HALF THAT MATTERS. `message_templates.attachment_id` is what makes a
   * covering email's claim true — the library marks these on the list precisely because an email
   * that says "please find the enclosed notice" and encloses nothing is a worse message than one
   * that says nothing at all. Picking it here has to bring the letter with it, or the link the
   * firm built in the library stops meaning anything the moment it is used.
   *
   * THE WORDS LAND EVEN IF THE LETTER WILL NOT DRAW. The error is shown and the subject and body
   * are kept: somebody who can see what went wrong can attach the letter by hand, and throwing
   * away their wording as well would help nobody.
   */
  /* Named `apply`, not `use`: a function whose name starts with "use" is read as a React hook by
     the rules-of-hooks lint, which then refuses to let it be called from a callback. */
  async function applyEmailTemplate(picked: {
    template: { id: string; name: string; attachmentId: string | null }
    subject: string | null
    body: string
    missing: string[]
  }) {
    setSubject(picked.subject ?? '')
    setBody(picked.body)
    setMissing(picked.missing)
    if (!picked.template.attachmentId || !letterContext) return

    setAttaching(picked.template.id)
    try {
      /* Read back rather than carried on the row: `attachment_id` is an id, and the letter it
         points at is a whole other template with its own body to parse. */
      const letter = (await fetchLibrary('collections'))
        .find((r) => r.id === picked.template.attachmentId)
      if (!letter) {
        setError(`${picked.template.name} posts a letter that is no longer in the library.`)
        return
      }
      addAttachment(await buildLetterAttachment({
        template: letter,
        values: letterContext.values,
        reference: letterContext.reference,
      }))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setAttaching(null)
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    /*
     * NOTHING HERE MAY RETURN WITHOUT SAYING SO, and this is the fix for the worst kind of bug
     * this box can have.
     *
     * THE FIRM PRESSED SEND ON A REPLY WITH TWO PHOTOGRAPHS ON IT AND NOTHING HAPPENED AT ALL --
     * no error, no spinner, no request. `/api/email/send` was never called, which the deployment's
     * own logs confirm, so the fault was one of the three bare `return`s that used to stand here
     * plus the browser silently refusing to submit an invalid form. A dead button teaches people
     * that the app is broken, and there is no way for them to tell us which of the four it was.
     *
     * So: every failure sets a sentence, and the sentence names what to do about it.
     */
    const missingField = !address.trim() ? 'who it goes to'
      : !subject.trim() ? 'a subject'
      /* A REPLY NEEDS SOMETHING SAID OR SOMETHING CHANGED (S22): typed above, or the original edited -- filling in
         the client's own table is the answer. The original sent back untouched with nothing added is a blank reply. */
      : (!body.trim() && (!quotedHtml || (quoteKind === 'reply' && quoteTick === 0))) ? 'a message' : null
    if (missingField) {
      setError(`This needs ${missingField} before it can go.`)
      return
    }
    /* EVERY ONE ON THE CC LINE IS AN ADDRESS (S21), named when it is not: half a name left in the box goes to a
       mail server as a recipient and comes back as a bounce on a notice somebody thought had gone. */
    /* With the checklist the To line can be several people, and anything typed under it must be an address too. */
    const badTo = listed ? notAddresses(address) : []
    if (badTo.length > 0) {
      setError(`“${badTo[0]}” is not an email address. Finish it or clear the box.`)
      return
    }
    const badCc = notAddresses(cc)
    if (badCc.length > 0) {
      setError(`${badCc.map((a) => `“${a}”`).join(', ')} on the Cc line ${badCc.length === 1 ? 'is not an email address' : 'are not email addresses'}. Finish ${badCc.length === 1 ? 'it' : 'them'} or take ${badCc.length === 1 ? 'it' : 'them'} off.`)
      return
    }
    /*
     * THE SESSION, WHICH IS THE ONE THAT COULD NOT BE GUESSED FROM THE SCREEN. An iPad left on a
     * page for an afternoon can come back with the token refreshed away underneath it; everything
     * already drawn keeps working, and the next thing that needs a bearer token does not. It said
     * nothing at all. The Escalate box has said this since it was built -- the same words here,
     * because it is the same fact about the same session.
     */
    const accessToken = session?.access_token
    if (!accessToken) {
      setError('Your session has expired. Sign in again — what you have typed stays in this box.')
      return
    }
    /* THE SPELL CHECK (S18) says its own sentence when it stops the press: the list, right above this button. */
    if (!(await spell.clear([subject, body]))) { setError(null); return }
    setSubmitting(true)
    setError(null)
    try {
      const payload = JSON.stringify({
          to: listed ? normaliseRecipients(address) : address.trim(),
          /* Absent rather than empty, so a cleared box sends to the one recipient only. */
          /* Each address once, joined by ", " -- the box keeps a trailing comma while somebody types. */
          ...(normaliseRecipients(cc) ? { cc: normaliseRecipients(cc) } : {}),
          subject: subject.trim(),
          /* The note somebody typed, then the original underneath it. The typed half is prose and
             becomes <br>s; the quoted half is markup that came in already cleaned. */
          /* A blank line is a paragraph and a single newline is a line -- see emailBodyHtml. It
             was one <br> for every newline, which drew a four-paragraph statutory notice as one
             unbroken block, and it did not escape what somebody typed. */
          /* The typed prose, then whatever Raptor added (a signing button), then the original on
             a forward. In that order because the button is about the message above it and the
             quoted history is underneath everything. */
          /* QUOTE_MARK in front of the original (S22): the server signs THERE, between the note and the quote, the way
             Outlook does -- not under a client's whole quoted chain. */
          bodyHtml: emailBodyHtml(body) + (appendHtml ?? '')
            + (quotedHtml ? QUOTE_MARK + (quoteRef.current?.innerHTML ?? quotedHtml) : ''),
          ...(files.length > 0
            ? { attachments: files.map(({ filename, contentType, content }) => ({ filename, contentType, content })) }
            : {}),
          ...(inReplyTo ? { inReplyTo } : {}),
      })
      /*
       * THE WHOLE BODY, NOT JUST THE FILES.
       *
       * MAX_ATTACHMENT_BYTES guards what somebody attached, which was the only large thing this
       * box carried when it was written. A FORWARD carries a second one: `quotedHtml` is the
       * original's markup with its inline pictures already turned into data: URIs, and a signature
       * with a logo and five social icons in it is most of a megabyte before anybody attaches
       * anything. Over the platform's 4.5 MB the FUNCTION NEVER RUNS -- the 413 comes from the
       * edge, so nothing appears in the server's logs and the only thing the person sees is a
       * generic failure after the wait.
       *
       * Measured on the JSON that is actually about to be posted, because that is the thing the
       * limit applies to, and said in the two halves somebody can act on: take a file off, or
       * forward it as a link.
       */
      if (payload.length > MAX_REQUEST_BYTES) {
        setError(`This message is ${fileSize(payload.length)}, and ${fileSize(MAX_REQUEST_BYTES)} `
          + 'is as much as one can carry. Take an attachment off and send it separately.')
        setSubmitting(false)
        return
      }
      const res = await fetch('/api/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: payload,
      })
      const responseBody = await res.json().catch(() => ({}))
      if (!res.ok) {
        /* 413 IS THE PLATFORM, NOT THE MAILBOX, and it arrives with no JSON in it -- so without
           this it wore "connect your mailbox", which sends somebody to Settings to fix a mailbox
           that was never the problem. */
        setError(res.status === 413
          ? 'That message is too large to send in one go. Take an attachment off and send it separately.'
          : responseBody.error ?? 'Could not send that email. Connect your mailbox in Settings → Integrations.')
        setSubmitting(false)
        return
      }
      dropDraft(draftKey)
      onSent(`Email sent: ${subject.trim()}`, body.trim(), responseBody.messageId ?? undefined, responseBody.from ?? undefined,
        responseBody.filedInSent === false ? false : undefined,
        listed ? normaliseRecipients(address) : address.trim())
      onClose()
    } catch {
      setError('Could not reach the server. Please try again.')
      setSubmitting(false)
    }
  }

  return (
    /*
      WIDER THAN A DIALOG, because it is a place somebody writes rather than a question they
      answer. The firm: "the one you made is very small -- make it bigger like Outlook." At 480 a
      reply to a debtor's three paragraphs was typed through a letterbox, and the quoted original
      below it would have been unreadable.
    */
    <Modal title={title ?? (quotedHtml && quoteKind === 'forward' ? 'Forward' : initialSubject && (to ?? address) ? `Reply to ${to ?? address}` : 'New Email')} onClose={onClose} width={760}>
      {/*
        noValidate: THE BROWSER MAY NOT BE THE ONE TO REFUSE.

        The controls keep their `required` attributes -- that is what a screen reader announces and
        what marks the field -- but the browser's own enforcement is turned off, because when it
        refuses it does so by blocking the submit and drawing a bubble on the offending control.
        Inside a modal that scrolls, on an iPad, with the person looking at the Send button, that
        bubble is off screen and the press reads as a dead button. Proved in a real browser: an
        empty message box made Send do nothing, with no error anywhere on the page.

        handleSubmit checks the same three fields and says which one is missing, where the errors
        on this form already appear -- directly above the button that was pressed.
      */}
      <form onSubmit={handleSubmit} noValidate>
        {/*
          A DATALIST UNTIL NOW, AND IT REMEMBERED NOTHING. It offered only whoever was already
          attached to the client, lead or deal in front of you, so the address of somebody written
          to last week was a thing to go and find again — the firm's complaint exactly. A datalist
          also cannot show a name beside an address, matches however the browser feels like it, and
          has no way to take an entry back out; RecipientField does all three.
        */}
        {waiting && (waiting.body.trim() || waiting.subject.trim()) && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gold-300 bg-gold-50 px-3 py-2 text-sm text-slate-700" data-testid="draft-waiting">
            <span>You have an unsent draft of this from {new Date(waiting.savedAt).toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.</span>
            <span className="flex gap-2">
              <button type="button" onClick={() => restore(waiting)} className="font-semibold text-brand-700 hover:underline" data-testid="draft-restore">Carry on with it</button>
              <button type="button" onClick={() => { dropDraft(draftKey); setWaiting(null) }} className="text-slate-500 hover:underline">Discard it</button>
            </span>
          </div>
        )}
        {listed && sendTo ? (
          /* THE FILE'S ADDRESSES TO TICK (Raptor H22). Anybody else goes on the Cc line under it. */
          <FormField label="Send to" required>
            <SendToChecklist options={sendTo} chosen={chosen} onChange={setChosen} />
          </FormField>
        ) : (
          <FormField label="To" required>
            <RecipientField value={address} onChange={setAddress}
              contextual={recipients} colleagues={colleagues} taken={recipientList(cc)} required autoFocus={!address} />
          </FormField>
        )}
        {/*
          OPEN ON A REPLY-ALL, where it is pre-filled with the people who were on the original and
          the whole point is that somebody can take one of them OUT before sending. Offered
          everywhere else, because forwarding a debtor's dispute to the client is exactly the
          message their attorney should be copied on.
        */}
        {showCc ? (
          <FormField label="Cc">
            {/*
              THE SAME PICKER AS "To", AND THE SAME LIST.

              THE FIRM, on writing to a client: "there's another person on the client's records as
              well, so there should also be an option to CC -- who from the client do you want to
              send it to."

              It was a bare text box, so copying the second person at a client meant knowing their
              address by heart and typing it correctly on a message that goes outside the building.
              The names were already in hand two fields above.

              AND THEY ARE OFFERED BEFORE A LETTER IS TYPED, which the picker alone did not do.
              THE FIRM: "if you're on a debtor's file and it asks you to CC someone and there's an
              alternative email address, it should kind of give you the option to do that." The
              suggestions needed a first letter, and the first letter of an address nobody has seen
              is not something to guess — RRC00004's alternative is a gmail address and the one
              above it is at urbanhausgroup.co.za. recipientSuggest answers an empty box with the
              record and not with history, which is the half that keeps this cheap.

              `taken`: WITHOUT THE ADDRESS IT IS ALREADY GOING TO. On a reply the To line is one of
              these same contacts, and offering it here as a Cc offers to send one notice twice.
            */}
            {/* SEVERAL PEOPLE (S21 · Raptor H19): each one chosen is a chip, and the box is for the next. */}
            {/* With the checklist the file's addresses are ticked above, not offered here: Cc is for people outside
                the file (Raptor H22), and the To line may now be several people, every one of them taken. */}
            <RecipientField multiple value={cc} onChange={setCc} contextual={listed ? [] : recipients} colleagues={colleagues}
              taken={recipientList(address)} autoFocus={initialCc === undefined} />
          </FormField>
        ) : (
          <button type="button" onClick={() => setShowCc(true)}
            className="-mt-2 mb-3.5 inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-700">
            <Plus size={12} /> Add Cc
          </button>
        )}
        <FormField label="Subject" required>
          {/* THE CURSOR STARTS AT THE TOP (the firm, 18 Oct, on the iPad: "it should start immediately
              where it's on the top ... to type the person's name, not the subject"). To and Subject
              both asked for focus on a new email and the later one won; Subject now takes it only
              when the address is already filled in. */}
          <input className={inputClass} value={subject} onChange={(e) => { touch(); setSubject(e.target.value) }} required
            autoFocus={!initialSubject && !!address} />
        </FormField>
        {/*
          ONE ROW OF TOOLS, ABOVE THE MESSAGE (Raptor H23). Stephan, 8 Dec: "if you want to attach something, you
          have to scroll all the way down to this other place and then attach something." With the original now
          inside the box, the bottom of the composer is the bottom of a whole email chain -- so the paperclip and
          the microphone sit where the cursor starts, and what is attached is listed right there.
        */}
        {/*
          THE SAME MICROPHONE AS THE REST OF RAPTOR. It has been on the diary and the account
          workspace since it was built and was never put on the one box people write most in.

          Free and private, which is why it is this and not a service: Chrome and Safari do the
          recognising themselves, nothing of ours is uploaded, there is no key and no bill -- and a
          debtor's email never leaves the building to be transcribed by somebody else.
        */}
        {/*
          FILES, which the mailbox could not send at all. Forwarding a debtor's proof of payment to
          the client, or a mandate to the attorney, meant opening Outlook -- and mail managed in
          two places is mail managed in neither.
        */}
        <div className="-mt-1 mb-3 flex flex-wrap items-center gap-2">
          <input ref={fileInput} type="file" multiple className="hidden"
            onChange={(e) => void attach(e)} />
          <button type="button" onClick={() => fileInput.current?.click()}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:border-[#c9a052] hover:bg-gold-50">
            <Paperclip size={13} /> Attach a file
          </button>
          <DictateButton size="small" value={body} onChange={setBody} />
          <span className="text-[11px] text-slate-400">
            Dictate in {DICTATION_LANGUAGES.find((l) => l.code === lang)?.label ?? 'English'}.
            Spelling is checked in the same language.
          </span>
          {/*
            THE FIRM'S OWN LETTER, AS A PDF, MADE HERE AND KEPT NOWHERE. Only where the message is
            about an account: a letter is merged against a debtor, a balance and a date, and a
            quotation follow-up to a lead has none of those.
          */}
          {/*
            THE FIRM'S OWN WORDING. Only where the message is about an account: the merge fields
            on the sales side are a different set entirely, and a quotation follow-up to a lead
            has no debtor to merge against.
          */}
          {letterContext && (
            <UseTemplate scope="collections" kind="email" audience={letterContext.audience}
              values={letterContext.values}
              disabled={attaching !== null}
              label={attaching ? 'Drawing the letter\u2026' : 'Use a template'}
              onPick={(p) => void applyEmailTemplate(p)} />
          )}
          {letterContext && (
            <AttachLetter values={letterContext.values} reference={letterContext.reference}
              onError={setError}
              onAttached={addAttachment} />
          )}
          {fetchingForward && (
            <span className="inline-flex flex-wrap items-center gap-2 text-xs text-slate-600" data-testid="forward-fetching">
              <Loader2 size={12} className="animate-spin" />
              Fetching {forwardAttachments?.names.join(', ') || 'the attachments'} from your mailbox{'\u2026'}
              <button type="button" onClick={() => skipForward.current()} data-testid="forward-skip"
                className="font-medium text-sky-700 underline-offset-2 hover:underline">Send without it</button>
            </span>
          )}
          {forwardNote && (
            <span role="status" className="basis-full text-xs text-negative-700">{forwardNote}</span>
          )}
          {files.length > 0 && (
            <div className="mt-2 basis-full flex flex-wrap gap-1.5">
              {files.map((f, i) => (
                <span key={`${f.filename}-${i}`}
                  className="inline-flex items-center gap-1.5 max-w-full text-xs px-2 py-1 rounded-md border border-slate-200 text-slate-600">
                  <Paperclip size={11} className="shrink-0 text-slate-400" />
                  <span className="truncate">{f.filename}</span>
                  <span className="shrink-0 text-slate-400">{fileSize(f.size)}</span>
                  {/* Removable, because the wrong file attached to a debtor's statement is not
                      something to discover after Send. */}
                  <button type="button" aria-label={`Remove ${f.filename}`}
                    onClick={() => setFiles((list) => list.filter((_, at) => at !== i))}
                    className="shrink-0 text-slate-400 hover:text-negative-700">
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Required on everything except a forward, where the original IS the message -- and the
            asterisk has to agree with the box, or it marks a field somebody can leave empty. */}
        {/*
          A DIV, NOT FormField's <label> (Raptor H23). Stephan, 8 Dec: "I can't click on the email if it was below ... I
          want to check something from there, or copy and paste something." Inside a <label>, a tap ANYWHERE sends focus
          to the label's first control -- the reply textarea -- so tapping the original underneath jumped the cursor back
          up to the top, and on an iPad text in it could not be selected. Same heading, drawn the same way.
        */}
        <div className="mb-3.5">
          <span className="block text-xs font-medium text-slate-500 mb-1.5">
            Message{!quotedHtml && <span className="text-red-500 ml-0.5">*</span>}
          </span>
          {/*
            SPELL-CHECKED IN THE LANGUAGE IT IS WRITTEN IN, which is not the same as spell-checked.
            The browser does this for nothing and has always done it here -- but with the page
            declaring lang="en" it checks an Afrikaans letter against an English dictionary and
            underlines every word of it, which teaches people to ignore the underlines entirely.
            Set to the language chosen for dictation, because somebody dictating in Afrikaans is
            writing in Afrikaans.
          */}
          {/* THE SIGNATURE IS PART OF THE MESSAGE, IN THE SAME BOX (S21 · Raptor H19). Stephan: "just make it part of the
              email. It's not necessary to have like a separate box for that." The box is drawn round both; the
              textarea inside it has no frame of its own, and the signature sits under what is typed as it will in
              the inbox. On a forward it goes under the original instead -- where composeBody puts it. */}
          <div className={`${inputClass} !p-0 overflow-hidden cursor-text ${quotedHtml || quotedLoading ? 'min-h-[9rem]' : 'min-h-[18rem]'} focus-within:ring-2 focus-within:ring-brand-500/40 focus-within:border-brand-500`} data-testid="message-box"
            onClick={(e) => { if (e.target === e.currentTarget) bodyRef.current?.focus() }}>
          <textarea ref={bodyRef} className="block w-full resize-none overflow-hidden border-0 bg-transparent px-3 pt-2 text-sm outline-none" rows={2} value={body} lang={lang}
            style={emailBodyCss(firm) as CSSProperties}
            spellCheck={spellCheckEnabled()} onChange={(e) => { touch(); setBody(e.target.value) }} required={!quotedHtml}
            placeholder={quotedHtml
              ? (quoteKind === 'reply' ? 'Your reply — or just fill in the message below and send it' : 'Anything you want to say above the forwarded message — optional')
              : undefined}
            /* ONLY ONCE SOMEBODY IS ADDRESSED (the firm, 23 Oct: a forward "starts typing with
               message. It doesn't say who do I want to send it to"). A forward has a subject and no
               address; To and Message both asked for focus and the later one won, as Subject once
               did above. */
            autoFocus={!!initialSubject && !!address} />
          {/* ABOVE THE ORIGINAL ON A REPLY OR A FORWARD TOO (S22), where composeBody now signs -- as Outlook does. */}
          <SignatureInline user={currentUser} firm={firm} />
          {/*
            THE ORIGINAL IS IN THE SAME BOX, UNDER THE SIGNATURE, AS OUTLOOK DRAWS IT (Raptor H23). Stephan, 8 Dec:
            "if you scroll down, then you go to a new box and then you scroll down again. So you've separated it,
            make it one." It was a second framed box with its own 28rem scroll inside a dialog that scrolls -- two
            scrolls, one inside the other, which on an iPad means the finger moves the wrong one. Now it has no
            height limit of its own: the dialog is the only thing that scrolls. Still editable (a reply sometimes
            means filling in the client's own table) and still exactly the markup that goes out.
          */}
          {(quotedHtml || quotedLoading) && (
            <div className="mx-3 mt-2 mb-3 border-t border-slate-200 pt-3">
              {quotedLoading && <p className="mb-1 text-xs text-slate-500">Fetching the original message…</p>}
              <div ref={quoteRef} contentEditable={!quotedLoading} suppressContentEditableWarning data-testid="forward-original"
                onInput={() => { touch(); setQuoteTick((n) => n + 1) }}
                /* A LINK IN THE ORIGINAL OPENS (Raptor H23: "I want to check something from there"). In an editable box a
                   browser only puts the caret in a link; opened in a new tab so the reply stays as it was. */
                onClick={(e) => {
                  const a = (e.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null
                  if (!a || !/^(https?:|mailto:)/i.test(a.href)) return
                  e.preventDefault()
                  window.open(a.href, '_blank', 'noopener,noreferrer')
                }}
                /* CELLS DRAWN, ON SCREEN ONLY (S22): a table that arrives without its own borders ran its cells
                   together here ("Your referenceFill this in"), and an empty cell to fill in was invisible. These are
                   classes on the box, not styles in the message -- what goes out is exactly the markup. */
                className="text-sm text-slate-700 [overflow-wrap:anywhere] focus:outline-none [&_table]:border-collapse [&_td]:border [&_td]:border-slate-300 [&_td]:px-2 [&_td]:py-1 [&_td]:min-w-[4rem] [&_th]:border [&_th]:border-slate-300 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left" />
            </div>
          )}
          {/* THE MESSAGE BEING ANSWERED, as text, where no markup came with it (a debtor's query). Shown, not sent --
              their reply already carries its own chain -- and in the same box for the same reason as above. */}
          {!quotedHtml && !quotedLoading && quoted && quoted.trim() !== '' && (
            <div className="mx-3 mt-2 mb-3 border-t border-slate-200 pt-3" contentEditable={false}>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">The message you are answering</p>
              <p className="text-xs text-slate-500 whitespace-pre-wrap break-words">{quoted.trim()}</p>
            </div>
          )}
          </div>
        </div>
        {/* SAID FOR THE SAME REASON the quoted original is said: something is going out under
            what they typed, and nobody should have to send one to find out what. */}
        {appendHtml && appendNote && (
          <p className="-mt-2 mb-3 text-xs text-slate-500">{appendNote}</p>
        )}

        {contextNote && <p className="text-[11.5px] text-slate-400 mb-3 -mt-1">{contextNote}</p>}
        {/*
          ONLY WHEN THERE IS SOMETHING THIS ACCOUNT COULD NOT ANSWER. renderTemplate leaves the
          placeholder standing in the box, so the fault is already visible -- but it is visible as
          "{{respond_by}}" in the middle of a sentence, which reads as a mistake somebody made
          rather than as a field the app could not fill. Naming it is what turns it into an
          instruction. And a warning that fired when nothing was wrong would be one nobody reads.
        */}
        {missingFieldsNote(missing) && (
          <p className="text-xs text-[var(--c-rust-deep)] mb-3">{missingFieldsNote(missing)}</p>
        )}
        {spell.panel([{ value: subject, set: setSubject }, { value: body, set: setBody }])}
        {error && <p className="text-xs text-red-600 mb-3">{error}</p>}
        {/* SEND STAYS ON SCREEN (Raptor H23). The original no longer scrolls in a box of its own -- the dialog is the
            one scroll, as Stephan asked -- so a long chain would otherwise push Send off the bottom. Pinned to the
            bottom of the dialog instead, like the header is pinned to the top. */}
        <div className="sticky bottom-0 z-10 -mx-5 -mb-5 flex justify-end gap-2 rounded-b-2xl border-t border-slate-100 bg-white px-5 py-3" data-testid="compose-actions">
          <button type="button" onClick={onClose} className="text-sm font-medium px-4 py-2 rounded-lg text-slate-500 hover:bg-slate-100">
            Cancel
          </button>
          <button type="submit" disabled={submitting || fetchingForward || quotedLoading} className="text-sm font-medium px-4 py-2 rounded-lg bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50">
            {submitting ? 'Sending…' : fetchingForward ? 'Fetching the attachment…' : quotedLoading ? 'Fetching the original…' : 'Send'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/*
 * THE SIGNATURE, IN THE MESSAGE (S21 · Raptor H19). Stephan, 5 Nov: "show me the email signature that I uploaded ...
 * how it will look relative to the text" -- then, 9 Nov: "just make it part of the email. It's not necessary to have
 * like a separate box for that." So it is drawn inside the message box, under what is typed, with no frame or label
 * of its own; on a forward, under the original, where composeBody appends it.
 *
 * DRAWN BY THE SEND'S OWN FUNCTIONS -- signatureHtml, composeBody and emailBodyStyle, the very three sendAsUser calls
 * -- so the gap, the face, the size and the picture's width and side are the send's. composeBody is given an empty
 * body: its two breaks are the gap between the last line typed and the signature. The picture shows from storage; the
 * send embeds the same file (cid:).
 *
 * IN A SANDBOXED FRAME, because the signature is stored HTML (signatureHtml does not escape it -- what is typed there is
 * what goes out) and the page must not run it. No allow-scripts; allow-same-origin only so the frame can be measured.
 * No signature: nothing is drawn.
 */
function SignatureInline({ user, firm, afterOriginal = false }: {
  user: { emailSignature?: string; emailSignatureImageUrl?: string; emailSignatureImageWidth?: number; emailSignatureImageAlign?: 'left' | 'center' | 'right' } | null
  firm: FirmSettings
  afterOriginal?: boolean
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(60)
  const url = user?.emailSignatureImageUrl ?? null
  const signature = signatureHtml(user?.emailSignature ?? null,
    url ? { width: user?.emailSignatureImageWidth ?? 160, align: user?.emailSignatureImageAlign ?? 'left' } : null, url)
  if (!signature) return null
  const style = firm.emailFont ? emailBodyStyle(firm) : null
  /* The page's own margin matches the textarea's padding, so the signature lines up under the text; the top padding is
     the one blank line composeBody puts between the message and the signature. */
  const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"></head><body style="margin:0;padding:1.5em 12px 10px;background:transparent">${
    /* The first two breaks are composeBody's gap after an empty body; the box's own space under the text stands in. */
    composeBody('', signature, style).replace('<br><br>', '')}</body></html>`
  const measure = () => {
    const h = frame.current?.contentDocument?.documentElement.scrollHeight
    if (h) setHeight(Math.min(h, 320))
  }
  return (
    <iframe ref={frame} title="Your signature" sandbox="allow-same-origin" srcDoc={doc} data-testid="signature-inline"
      onLoad={() => {
        measure()
        /* A picture that arrives after the page is measured makes it taller; measure again when it does. */
        for (const img of Array.from(frame.current?.contentDocument?.images ?? [])) img.addEventListener('load', measure)
      }}
      className={afterOriginal ? 'mb-3 block w-full border-0' : 'block w-full border-0'} style={{ height }} />
  )
}
