/**
 * A WHATSAPP MESSAGE ON AN ACCOUNT, AS A PERSON READS IT (Raptor H22, S24, 30 Nov).
 *
 * The firm (Stephan, 30 Nov): "in the actions log, we want to be able to see: Whatsapp Message Sent
 * (for messages sent from Raptor), Whatsapp Message Received (for messages sent from the debtor) ...
 * if we click on the Message sent or Received, then the box does drop down and we can see the full
 * message that was sent or received."
 *
 * PURE: the row, its two titles and the line beside them, so a check can hold the wording without a
 * database. whatsappHistory.ts is the half that reads and writes.
 */

/** public.whatsapp_messages, column for column. Named by hand -- see CLAUDE.md on silent drops. */
export interface WhatsAppRow {
  id: string
  account_id: string | null
  direction: string
  msisdn: string
  body: string
  kind: string
  document_name: string | null
  template_name: string | null
  source: string
  message_count: number
  wa_message_id: string | null
  business_number: string | null
  clerk_id: string | null
  clerk_name: string | null
  status: string
  read_at: string | null
  read_by: string | null
  occurred_at: string
  created_at: string
}

export interface WhatsAppMessage {
  id: string
  /** Null where no account knew the number when it arrived. */
  accountId: string | null
  direction: 'outbound' | 'inbound'
  /** The debtor's number, digits only, country code first. */
  msisdn: string
  body: string
  kind: 'text' | 'document' | 'image' | 'audio' | 'video' | 'other'
  documentName: string | null
  templateName: string | null
  /** raptor: opened from Raptor by link. app: seen leaving the clerk's WhatsApp. debtor: theirs. */
  source: 'raptor' | 'app' | 'debtor'
  /** How many the clerk said went on that press. */
  messageCount: number
  clerkId: string | null
  clerkName: string | null
  status: string
  readAt: string | null
  at: string
}

export function toWhatsAppMessage(r: WhatsAppRow): WhatsAppMessage {
  return {
    id: r.id,
    accountId: r.account_id,
    direction: r.direction === 'inbound' ? 'inbound' : 'outbound',
    msisdn: r.msisdn,
    body: r.body ?? '',
    kind: (['text', 'document', 'image', 'audio', 'video'].includes(r.kind) ? r.kind : 'other') as WhatsAppMessage['kind'],
    documentName: r.document_name,
    templateName: r.template_name,
    source: r.source === 'debtor' ? 'debtor' : r.source === 'app' ? 'app' : 'raptor',
    messageCount: r.message_count ?? 1,
    clerkId: r.clerk_id,
    clerkName: r.clerk_name,
    status: r.status,
    readAt: r.read_at,
    at: r.occurred_at,
  }
}

/** The firm's two titles, word for word as they asked for them. */
export const WHATSAPP_SENT_TITLE = 'WhatsApp Message Sent'
export const WHATSAPP_RECEIVED_TITLE = 'WhatsApp Message Received'

export function whatsAppTitle(m: Pick<WhatsAppMessage, 'direction'>): string {
  return m.direction === 'inbound' ? WHATSAPP_RECEIVED_TITLE : WHATSAPP_SENT_TITLE
}

/** 27821234567 -> 082 123 4567, the way the number is written everywhere else on the account. */
export function localNumber(msisdn: string): string {
  const d = msisdn.replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('27')) return `0${d.slice(2, 4)} ${d.slice(4, 7)} ${d.slice(7)}`
  return d ? `+${d}` : msisdn
}

const KIND_WORDS: Record<string, string> = {
  document: 'a document', image: 'a picture', audio: 'a voice note', video: 'a video', other: 'something WhatsApp did not describe',
}

/**
 * THE GREY LINE BESIDE THE TITLE: which number, how many where the clerk counted more than one,
 * and what went with it. Never the words themselves -- those are what the row opens to.
 */
export function whatsAppDetail(m: WhatsAppMessage): string {
  return [
    `${m.direction === 'inbound' ? 'from' : 'to'} ${localNumber(m.msisdn)}`,
    m.messageCount > 1 ? `${m.messageCount} messages` : null,
    m.documentName ? `with ${m.documentName}` : m.kind !== 'text' ? KIND_WORDS[m.kind] ?? null : null,
    m.templateName ? `template: ${m.templateName}` : null,
    /* Where the words are the ones that left the clerk's WhatsApp, and where they are only what
       Raptor typed into the chat: the difference matters the day a debtor disputes what was said. */
    m.direction === 'outbound' && m.source === 'app' ? 'seen in WhatsApp' : null,
  ].filter(Boolean).join(' · ')
}

/**
 * WHAT THE ROW OPENS TO. A picture or a voice note has no words, and an empty box under "Message
 * Received" reads as a message that was lost; say what it was instead.
 */
export function whatsAppFullText(m: WhatsAppMessage): string {
  const words = m.body.trim()
  if (words) return words
  if (m.documentName) return `(${m.documentName}, no message with it)`
  return `(${KIND_WORDS[m.kind] ?? 'a message'} with no text -- it is in the WhatsApp chat)`
}
