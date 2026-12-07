/**
 * WHO AN ACCOUNT'S EMAIL GOES TO, CHOSEN OFF THE FILE (Raptor · Handover 22).
 *
 * Stephan, 3 Dec: "if you want to send a section 129 and there are multiple email addresses on the account ... can it
 * immediately ask you which email addresses you want to send this email, from all the stuff that's loaded on?" -- and,
 * shown this design, "Put it in like this." Before it, an email from the account had one To address (the others were
 * in the Cc box's suggestions, easy to miss), and a section 129 went to the PRIMARY address alone, with every later
 * notice in the sequence following it there. An account with three addresses had two that never saw the notice.
 *
 * THE RULES, each the firm's or the law's:
 *  - Every live email address on the account is offered; a retired one never is (it was retired because it was wrong).
 *  - The PRIMARY is ticked and nothing else is: everything loaded is visible, and nothing goes to an address nobody
 *    chose. (Asked whether the debtor's other addresses should start ticked, the firm approved the design as put.)
 *  - On an INDIVIDUAL, anybody with a name against their address is somebody else -- a next of kin, a sister
 *    (contactPeople.otherPeople says the same of numbers). Telling a third party about a debt is a POPIA and
 *    conduct problem, so such an address is marked, never ticked by default, and warned about when ticked. On a
 *    COMPANY the named people are the company's own, which is how a company is reached at all.
 *  - One email to everybody chosen, not a copy each: ONE item 1(a) fee (R25), whatever the number of addresses.
 *
 * PURE, AND IMPORTED BY THE SERVER: the workflow runner reads the run's chosen list through `emailRecipients`, so the
 * screen that offers and the runner that sends cannot disagree about which addresses are live.
 */

/** The fields of an account contact this needs -- AccountContact and the runner's ContactRow both carry them. */
export interface SendToContact {
  kind: string
  value: string | null
  isPrimary: boolean | null
  retiredAt: string | null
  label?: string | null
  personName?: string | null
  personRole?: string | null
}

export interface SendToOption {
  address: string
  primary: boolean
  /** Whose it is where somebody's name is against it, and what they are to the debtor. */
  person: string | null
  role: string | null
  /** The caption somebody typed ("the one he reads"), shown beside it. */
  label: string | null
  /** Not the debtor: an individual's address with a person's name on it. Never ticked unasked. */
  notDebtor: boolean
}

const norm = (a: string) => a.trim().toLowerCase()

/** Every live email address on the account, once each, the primary first and then as the file holds them. */
export function sendToOptions(contacts: SendToContact[], debtorKind: 'individual' | 'company'): SendToOption[] {
  const seen = new Set<string>()
  const out: SendToOption[] = []
  const live = contacts.filter((c) => c.kind === 'email' && !c.retiredAt && (c.value ?? '').trim())
  /* Stable: the primary first, everything else in the order the file returned it. */
  const ordered = [...live.filter((c) => c.isPrimary), ...live.filter((c) => !c.isPrimary)]
  for (const c of ordered) {
    const address = (c.value ?? '').trim()
    if (seen.has(norm(address))) continue
    seen.add(norm(address))
    const person = c.personName?.trim() || null
    out.push({
      address,
      primary: out.length === 0 && !!c.isPrimary,
      person,
      role: c.personRole?.trim() || null,
      label: c.label?.trim() || null,
      notDebtor: debtorKind === 'individual' && person !== null,
    })
  }
  /* No address marked primary: the first live one is what the runner has always fallen back to, so it is what is
     ticked -- but it is not CALLED primary, because nobody said it was. */
  return out
}

/**
 * What is ticked when the box opens: the address the message was already going to (a reply), else the primary,
 * else the first of the debtor's own. Never somebody else's.
 */
export function defaultSendTo(options: SendToOption[], already?: string | null): string[] {
  if (already) {
    const hit = options.find((o) => norm(o.address) === norm(already))
    if (hit) return [hit.address]
  }
  const first = options.find((o) => o.primary) ?? options.find((o) => !o.notDebtor)
  return first ? [first.address] : []
}

/** The ticked addresses that belong to somebody other than the debtor, for the warning under the list. */
export function thirdPartiesChosen(options: SendToOption[], chosen: string[]): SendToOption[] {
  const picked = new Set(chosen.map(norm))
  return options.filter((o) => o.notDebtor && picked.has(norm(o.address)))
}

/** The warning, worded once for both places that ask. Null when nobody but the debtor is ticked. */
export function thirdPartyWarning(options: SendToOption[], chosen: string[]): string | null {
  const others = thirdPartiesChosen(options, chosen)
  if (others.length === 0) return null
  const who = others.map((o) => (o.role ? `${o.person} (${o.role})` : o.person)).join(' and ')
  return `${who} ${others.length === 1 ? 'is' : 'are'} not the debtor. Telling somebody else about a debt is a POPIA `
    + 'and conduct risk -- send only if the debtor has agreed to it.'
}

/**
 * THE RUNNER'S HALF: the addresses a workflow email goes to.
 *
 * `chosen` is what was ticked when the run was started (workflow_runs.email_to). Kept only where the address is STILL
 * live on the account -- an address retired since (a bounce, a correction) is dropped rather than written to again --
 * and in the account's own order, so the same choice reads the same way on every step. Nothing chosen, or nothing
 * chosen still live, is the primary alone: exactly what every run started before this did.
 */
export function emailRecipients(contacts: SendToContact[], chosen: string[] | null | undefined): string[] {
  const live = sendToOptions(contacts, 'company')
  const wanted = new Set((chosen ?? []).map(norm))
  const kept = live.filter((o) => wanted.has(norm(o.address))).map((o) => o.address)
  if (kept.length > 0) return kept
  return live.length > 0 ? [live[0].address] : []
}

/** One line for the To header: nodemailer and every mail server take a comma-separated list as it is. */
export const toLine = (addresses: string[]): string => addresses.join(', ')
