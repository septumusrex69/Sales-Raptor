import type { SupabaseClient } from '@supabase/supabase-js'
import { adminClient } from './auth.js'

/**
 * SENDING PAUSED (Raptor H22, S24 -- Stephan, 4 Dec).
 *
 * THE FIRM: "Can we make it for now that it doesn't send out any emails and messages as we are testing
 * bringing the book over starting with 3 clients." `firm_settings.sending_paused_at` is the switch
 * (schema.sql, migration `sending_paused`); this is the one place the server reads it. Every sender
 * asks here:
 *
 *   - the workflow runner (step.ts): a step that would have gone is recorded 'skipped' -- no message,
 *     no fee -- exactly as a staging clock jump records one;
 *   - sendAsUser: every email, from the mail screen, a campaign, the portals, the welcome, a signed copy;
 *   - sendSms: every SMS, whoever asks;
 *   - drainMarketing: a campaign's rows stay QUEUED, so resuming sends them rather than losing them.
 *
 * NOT PAUSED, on purpose: the login code (a staff member's own way in -- pausing it locks the firm out
 * of the app that is protecting the debtors) and the firm's own error alerts. Neither reaches a client
 * or a debtor. And an email whose every recipient is at the sender's own domain still goes, so the
 * firm can test a template by sending it to itself; nothing outside the building can be reached that way.
 *
 * AND A LETTER TO NOBODY ON THE BOOK (Stephan, 7 Dec -- stopped replying to a supplier: "I'm trying to send
 * an email. What the hell is going on here?", then "Yes, build it on the test site"). The pause protects
 * clients and debtors; it was never meant to stop the firm writing to its own suppliers. So one more email
 * goes: one a PERSON wrote on the mail screen, on a message matched to no record, where no recipient is an
 * address Raptor holds for a debtor, a client, a client's people or a prospect (`address_on_the_book`, in
 * the database, which is the control -- the screen's say-so that the message is matched to nothing only
 * ever narrows it). Workflows, campaigns, the portals, letters and SMS are untouched: they never ask.
 *
 * FAILS CLOSED. A row that cannot be read reads as paused: while real debtors' details are being
 * loaded, a database hiccup that let one notice through is the worse mistake. A send needs the
 * database to work anyway, so after the pause is lifted this costs nothing.
 */
export const PAUSED_MESSAGE =
  'Sending is paused while the book is brought over, so nothing goes to clients or debtors. '
  + 'An Administrator can resume it under Settings → Data Import.'

export async function sendingPaused(admin?: SupabaseClient | null): Promise<boolean> {
  const db = admin ?? adminClient()
  if (!db) return true
  const { data, error } = await db.from('firm_settings').select('sending_paused_at').eq('id', true).maybeSingle()
  if (error || !data) return true
  return (data as { sending_paused_at: string | null }).sending_paused_at !== null
}

/** Every address in `to` and `cc`, bare and lower-cased. "Name <a@b.co.za>, c@d.com; e@f" gives three. */
export function recipientsOf(to: string, cc?: string | null): string[] {
  return `${to},${cc ?? ''}`.split(/[,;]/).map((s) => s.trim()).filter(Boolean)
    .map((a) => (a.match(/<([^>]+)>/)?.[1] ?? a).trim().toLowerCase())
}

/**
 * Whether Raptor holds any of these recipients as somebody's contact detail (see the header).
 *
 * FAILS CLOSED, like the switch: no recipient we can read, a database that will not answer, or anything
 * but a plain `false` back, and the address is treated as a debtor's.
 */
export async function onTheBook(admin: SupabaseClient, to: string, cc?: string | null): Promise<boolean> {
  const addresses = recipientsOf(to, cc)
  if (addresses.length === 0) return true
  const { data, error } = await admin.rpc('address_on_the_book', { p_addresses: addresses })
  return error ? true : data !== false
}

export const PAUSED_ON_THE_BOOK_MESSAGE =
  'Sending is paused while the book is brought over, and this address belongs to a client, a debtor or a '
  + 'prospect on Raptor, so it is held. Mail to anybody else still goes. '
  + 'An Administrator can resume sending under Settings → Data Import.'

/**
 * Whether every address in `to` and `cc` is at `from`'s own domain -- the one email a pause lets through.
 * "Name <a@b.co.za>, c@d.com; e@f" is split on commas and semicolons and the address inside angle
 * brackets is taken where there is one. An empty list is NOT internal: a message with no recipient
 * we can read is not one we can vouch for.
 */
export function onlyToOwnDomain(from: string, to: string, cc?: string | null): boolean {
  const domainOf = (a: string) => {
    const bare = (a.match(/<([^>]+)>/)?.[1] ?? a).trim().toLowerCase()
    const at = bare.lastIndexOf('@')
    return at > 0 ? bare.slice(at + 1) : ''
  }
  const own = domainOf(from)
  if (!own) return false
  const all = `${to},${cc ?? ''}`.split(/[,;]/).map((s) => s.trim()).filter(Boolean)
  return all.length > 0 && all.every((a) => domainOf(a) === own)
}
