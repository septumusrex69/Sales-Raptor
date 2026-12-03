import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type React from 'react'
import { X } from 'lucide-react'
import { inputClass } from './ui/Modal'
import { supabase } from '../lib/supabase'
import {
  isRecipient, joinRecipientLine, looksLikeAddress, splitRecipientLine, suggestRecipients, type Suggestion,
} from '../lib/recipientSuggest.ts'

/**
 * The To box, which now remembers.
 *
 * REPLACES A `<datalist>`, and had to: a datalist's matching belongs to the browser, it cannot
 * show a name beside an address, and there is no way to take an entry out of it. The firm asked
 * for all three — "it picks it up and shows me automatically... you should be able to press a
 * little X button next to it if it's wrong".
 *
 * AND IT OFFERS THE RECORD BEFORE A LETTER IS TYPED. THE FIRM: "if you're on a debtor's file and
 * it asks you to CC someone and there's an alternative email address, it should kind of give you
 * the option to do that." Only what is on the record — remembered addresses still wait for the
 * first letter, which is the firm's other instruction and the reason this is affordable.
 *
 * IT STAYS A TEXT BOX. Not a locked picker: the person who needs a quotation is often somebody
 * whose address is in the salesperson's head and not yet in the CRM, and refusing to send until
 * they stop and create a contact is how a CRM gets worked around instead of used. The suggestions
 * are an offer.
 */
export function RecipientField({ value, onChange, contextual, colleagues, taken, autoFocus, required, id, multiple }: {
  value: string
  onChange: (next: string) => void
  /** Whoever is already known on the client, lead or deal in front of you. Offered first. */
  contextual?: { email: string; label?: string }[]
  /** The firm's own people, found by name from the first letter -- see Suggestion.colleague. */
  colleagues?: { email: string; name: string }[]
  /**
   * SEVERAL PEOPLE (S21 · Raptor H19) -- the Cc line. Each one chosen becomes a chip with its own X, the box
   * under the cursor is for the next one, and `value` stays one comma-separated string (recipientSuggest's
   * splitRecipientLine) so the draft, the reply-all pre-fill and the send route are unchanged. Off for To: a
   * notice goes to one debtor.
   */
  multiple?: boolean
  /**
   * Addresses the message already goes to, from the other boxes on the same form.
   *
   * NOT OFFERED, BECAUSE OFFERING THEM IS OFFERING A MISTAKE: a Cc to the address already on the
   * To line sends the debtor two copies of one notice. It only ever hides a SUGGESTION -- the box
   * stays a text box and will take whatever somebody types into it.
   */
  taken?: string[]
  autoFocus?: boolean
  required?: boolean
  id?: string
}) {
  const listId = useId()
  const [history, setHistory] = useState<Suggestion[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [focused, setFocused] = useState(false)
  /*
   * WHAT IS CHOSEN AND WHAT IS BEING TYPED. Single: the whole value is being typed. Several: everything before
   * the last comma is chosen, and the last piece is the box -- except a finished address sitting there with
   * nobody typing (a reply-all pre-fill, a restored draft), which is drawn as the chip it is.
   */
  const line = useMemo(() => {
    if (!multiple) return { chosen: [] as string[], draft: value }
    const { chosen, draft } = splitRecipientLine(value)
    if (!focused && isRecipient(draft)) return { chosen: [...chosen, draft.trim()], draft: '' }
    return { chosen, draft }
  }, [multiple, value, focused])
  const query = line.draft

  /*
   * Fetched once when the box appears rather than on every keystroke. The list is a few hundred
   * rows at most and the matching is done here, so a request per letter would be three hundred
   * requests to answer a question already sitting in memory.
   */
  useEffect(() => {
    let cancelled = false
    supabase.rpc('mail_recipient_history', { p_limit: 200 }).then(({ data, error }) => {
      if (cancelled || error || !Array.isArray(data)) return
      setHistory(data.map((r: { address: string; name: string | null; uses: number; last_used: string | null }) => ({
        address: r.address, name: r.name, uses: r.uses, lastUsed: r.last_used,
      })))
    })
    return () => { cancelled = true }
  }, [])

  /*
   * Everyone already on the record comes first, with a use count that puts them above history.
   * Somebody composing from inside a deal almost always means one of that deal's own people, and
   * the address they wrote to last week is the second guess rather than the first.
   */
  const all = useMemo<Suggestion[]>(() => {
    const seen = new Set<string>()
    for (const t of taken ?? []) { const a = t.trim().toLowerCase(); if (a) seen.add(a) }
    /* Nobody already on this line is offered again: a second copy of one notice to the same person. */
    for (const c of line.chosen) seen.add(c.toLowerCase())
    const out: Suggestion[] = []
    /*
     * MINUS THE INDEX, so the record's own order survives the sort. fetchWorkspace returns
     * contacts primary first and then oldest; one shared use count makes every contextual entry a
     * tie, and the tiebreak below it is alphabetical by address — which would put a gmail
     * alternative above the address the firm actually writes to.
     */
    for (const c of contextual ?? []) {
      const address = c.email.trim().toLowerCase()
      if (!address || seen.has(address)) continue
      seen.add(address)
      out.push({
        address, name: c.label ?? null, lastUsed: null,
        uses: Number.MAX_SAFE_INTEGER - out.length,
        onRecord: true,
      })
    }
    /*
     * COLLEAGUES BESIDE HISTORY, ONE ROW EACH. Somebody already written to keeps their use count (so the person
     * mailed every week still leads) and gains the name on the staff list where history had none.
     */
    const staff = new Map<string, string>()
    for (const c of colleagues ?? []) {
      const a = c.email.trim().toLowerCase()
      if (a) staff.set(a, c.name)
    }
    for (const h of history) {
      if (seen.has(h.address)) continue
      seen.add(h.address)
      const name = staff.get(h.address)
      out.push(name ? { ...h, name: h.name ?? name, colleague: true } : h)
    }
    for (const [address, name] of staff) {
      if (seen.has(address)) continue
      seen.add(address)
      out.push({ address, name, uses: 0, lastUsed: null, colleague: true })
    }
    return out
  }, [contextual, colleagues, history, taken, line.chosen])

  const shown = useMemo(() => suggestRecipients(all, query, 6), [all, query])
  /*
   * AN OFFER READS DIFFERENTLY FROM A SEARCH RESULT, so it is labelled as one. With nothing typed
   * these rows are not matches — the person has not asked for anything yet — and a bare list
   * appearing under an empty box is the thing the firm objected to. One line saying where they
   * came from is the difference between "here is everything" and "these two are on this file".
   */
  const offering = query.trim() === '' && shown.length > 0

  /* A click anywhere else closes it, which is what everybody expects of a panel like this. */
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  /**
   * The X. Remembered in the database, because the alternative is a joke: the address is derived
   * from sent mail that is still there, so anything less than a stored dismissal brings it back on
   * the next query.
   *
   * Removed from the list on the spot rather than after a refetch — the panel is open under the
   * cursor and a row that lingers for a round trip reads as a button that did not work.
   */
  async function forget(address: string) {
    setHistory((rows) => rows.filter((r) => r.address !== address))
    await supabase.from('mail_recipient_hidden').insert({
      user_id: (await supabase.auth.getUser()).data.user?.id,
      address,
    })
  }

  /* Everybody already finished on the line -- a pre-filled "Name <address>" left last with no comma after it included
     -- so nothing anybody chose is ever written over. */
  const finished = (): string[] => {
    const { chosen, draft } = splitRecipientLine(value)
    return isRecipient(draft) ? [...chosen, draft.trim()] : chosen
  }

  function take(s: Suggestion) {
    if (multiple) {
      /* ADDED to the line, and the cursor stays for the next person. */
      onChange(joinRecipientLine([...finished(), s.address]))
      input.current?.focus()
    } else {
      onChange(s.address)
    }
    setOpen(false)
  }

  /*
   * A TAP MUST TAKE THE ADDRESS ON THE iPAD (Raptor H22). Stephan, sending a section 129 from an account: "I want to
   * CC someone ... it just doesn't put that email address in there if I click on it." A plain onClick waits for the
   * click, and on a touchscreen the click comes LAST -- after the tap has already moved focus out of the box, the
   * keyboard has gone down and the dialog has moved up to fill the screen (Modal follows the visual viewport). The
   * click then lands on whatever is now under the finger, and the address is never taken. Seen in a touch browser:
   * the tap did nothing, where a mouse click worked every time.
   *
   * So a touch takes on POINTER-UP, before any of that, and cancels the ghost mouse events that would follow
   * (touchend's preventDefault); a finger that scrolled the list instead gets pointercancel and takes nothing. A
   * mouse keeps the box focused (mousedown's preventDefault) and takes on click, and Enter on the button still works.
   */
  /* Which kind of pointer pressed last. NOT a time window: a clock-based guard is one a pinned clock (the tests'
     own) or a slow device turns into a button that ignores the mouse. */
  const lastPointer = useRef<string | null>(null)
  const press = (act: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => { lastPointer.current = e.pointerType },
    onPointerUp: (e: React.PointerEvent) => { if (e.pointerType !== 'mouse') act() },
    onTouchEnd: (e: React.TouchEvent) => { if (e.cancelable) e.preventDefault() },
    onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
    /* detail 0 is Enter or Space on the focused button; otherwise only a mouse's click, a touch having taken already. */
    onClick: (e: React.MouseEvent) => { if (e.detail === 0 || lastPointer.current === 'mouse') act() },
  })

  /* A finished address in the box becomes a chip: on a comma, a semicolon, Enter with nothing highlighted, or
     leaving the box. Anything that is not yet an address stays where it is, to be finished or corrected. */
  function commitDraft(): boolean {
    if (!multiple) return false
    const { chosen, draft } = splitRecipientLine(value)
    if (!isRecipient(draft)) return false
    onChange(joinRecipientLine([...chosen, draft.trim()]))
    return true
  }

  function removeChosen(address: string) {
    onChange(joinRecipientLine(line.chosen.filter((a) => a !== address), line.draft))
    input.current?.focus()
  }

  function typed(next: string) {
    if (multiple) {
      const m = /^(.*?)[,;]\s*$/.exec(next)
      if (m && isRecipient(m[1])) { onChange(joinRecipientLine([...line.chosen, m[1].trim()])); return }
      onChange(joinRecipientLine(line.chosen, next))
    } else {
      onChange(next)
    }
    setActive(0)
    setOpen(true)
  }

  const field = (
    <input
      ref={input}
      id={id}
      /* type="email" is ONE address to the browser; the several-people box is text, and Send checks each one. */
      type={multiple ? 'text' : 'email'}
      inputMode="email"
      className={multiple ? 'min-w-[10rem] flex-1 bg-transparent py-0.5 text-sm outline-none' : inputClass}
      value={query}
      onChange={(e) => typed(e.target.value)}
      onFocus={() => {
        /* A finished person waiting last on the line (a reply-all's pre-fill) becomes a chip before anything is typed. */
        if (multiple) commitDraft()
        setFocused(true)
        if (!looksLikeAddress(query)) setOpen(true)
      }}
      onBlur={() => { setFocused(false); commitDraft() }}
      onKeyDown={(e) => {
        if (multiple && e.key === 'Backspace' && query === '' && line.chosen.length > 0) {
          /* Backspace in an empty box takes the last person off, as every mail client does. */
          e.preventDefault()
          onChange(joinRecipientLine(line.chosen.slice(0, -1)))
          return
        }
        if (multiple && e.key === 'Enter' && !(open && shown[active])) {
          /* Enter finishes the address rather than submitting the form under it. */
          if (commitDraft()) { e.preventDefault(); return }
        }
        if (!open || shown.length === 0) return
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % shown.length) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + shown.length) % shown.length) }
        /* Enter takes the highlighted one rather than submitting the form under it. */
        else if (e.key === 'Enter' && shown[active]) { e.preventDefault(); take(shown[active]) }
        else if (e.key === 'Escape') { setOpen(false) }
      }}
      placeholder={multiple && line.chosen.length > 0 ? 'Add someone else' : 'name@company.co.za'}
      autoComplete="off"
      role="combobox"
      aria-expanded={open && shown.length > 0}
      aria-controls={listId}
      aria-autocomplete="list"
      required={required && (!multiple || line.chosen.length === 0)}
      autoFocus={autoFocus}
    />
  )

  return (
    <div ref={box} className="relative">
      {multiple ? (
        /* Drawn as one box: the chips and the place to type, wrapping onto a second line when the line is long. */
        <div className={`${inputClass} flex flex-wrap items-center gap-1.5 !py-1.5 cursor-text`}
          data-testid="recipient-line" onClick={() => input.current?.focus()}>
          {line.chosen.map((a) => (
            <span key={a} data-testid="recipient-chip"
              className="inline-flex max-w-full items-center gap-1 rounded-md bg-slate-100 py-0.5 pl-2 pr-1 text-xs text-slate-700">
              <span className="truncate">{a}</span>
              <button type="button" aria-label={`Take ${a} off`} onClick={(e) => { e.stopPropagation(); removeChosen(a) }}
                className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700">
                <X size={11} />
              </button>
            </span>
          ))}
          {field}
        </div>
      ) : field}

      {open && shown.length > 0 && (
        <ul id={listId} role="listbox"
          className="absolute z-20 mt-1 w-full max-h-64 overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {/* role="presentation": a heading is not something to arrow onto, and inside a listbox
              anything without a role of its own is announced as an option. */}
          {offering && (
            <li role="presentation"
              className="px-3 pt-2 pb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">
              Already on this file
            </li>
          )}
          {shown.map((s, i) => (
            <li key={s.address} role="option" aria-selected={i === active}
              className={`flex items-center gap-2 px-3 py-2 ${i === active ? 'bg-brand-50' : 'hover:bg-slate-50'}`}
              onMouseEnter={() => setActive(i)}>
              {/*
                The row is a button and the X is a second one BESIDE it, not inside it. A button
                within a button is invalid markup and, more to the point, the browser gives the
                click to the outer one — so the X would have addressed the message to exactly the
                person somebody was trying to be rid of.
              */}
              <button type="button" {...press(() => take(s))} className="min-w-0 flex-1 text-left">
                {s.name && <span className="block text-sm text-slate-800 truncate">{s.name}</span>}
                <span className={`block truncate ${s.name ? 'text-xs text-slate-500' : 'text-sm text-slate-800'}`}>
                  {s.address}
                </span>
              </button>
              {/* Offered only on what was remembered. Removing somebody who is on the deal in
                  front of you would hide them until the record itself changed — so it reads
                  `onRecord` and not the use count, which is only how they are ordered. */}
              {s.colleague && !s.onRecord && (
                <span className="shrink-0 text-[10.5px] font-medium uppercase tracking-wide text-slate-400">Colleague</span>
              )}
              {!s.onRecord && !s.colleague && (
                <button type="button" aria-label={`Forget ${s.address}`}
                  {...press(() => { void forget(s.address) })}
                  className="shrink-0 rounded p-1 text-slate-300 hover:bg-slate-100 hover:text-slate-600">
                  <X size={13} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
