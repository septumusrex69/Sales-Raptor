/**
 * READING WHAT META SENDS (Raptor H22, S24, 30 Nov). PURE, so the shapes are checked without a
 * network -- api/_lib/whatsapp/webhook.ts is the half that verifies the signature and writes.
 *
 * Three things arrive on the WhatsApp Business webhook and each is one change in the payload:
 *
 *   messages             a debtor wrote to one of the firm's numbers        -> inbound
 *   smb_message_echoes   a clerk sent from the WhatsApp Business app on a
 *                        number that is also connected to the Cloud API     -> outbound, as it went
 *   statuses             Meta's delivered / read / failed for a message      -> a status
 *
 * The second is what lets a clerk keep using their own WhatsApp while Raptor keeps the record:
 * Meta calls that arrangement coexistence. Messages sent that way stay free; Raptor sends nothing
 * through the API itself.
 *
 * TOTAL, LIKE EVERY PARSER HERE: an entry this does not recognise is skipped and the rest of the
 * delivery is still read. A message type nobody listed (a poll, an order) is kept as 'other' with
 * no words rather than dropped -- "something arrived" is still worth a notification.
 */

export type WebhookEvent =
  | {
    kind: 'message'
    direction: 'inbound' | 'outbound'
    /** Meta's id for the message; what makes a second delivery the same message. */
    waMessageId: string
    /** The debtor's number, digits only. */
    msisdn: string
    /** The firm's number it arrived on or left from, digits only; null where Meta did not say. */
    businessNumber: string | null
    at: string
    type: 'text' | 'document' | 'image' | 'audio' | 'video' | 'other'
    body: string
    documentName: string | null
  }
  | { kind: 'status'; waMessageId: string; status: 'sent' | 'delivered' | 'read' | 'failed' }

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const digits = (v: unknown): string => str(v).replace(/\D/g, '')

/** Meta stamps a message in seconds since 1970, as a string. Now, where it is unreadable. */
function when(v: unknown, now: Date): string {
  const s = Number(str(v))
  return Number.isFinite(s) && s > 0 ? new Date(s * 1000).toISOString() : now.toISOString()
}

/**
 * The words of a message, whatever kind it is. A picture's caption is its words; a button press
 * is the button's label, because that is what the debtor chose to say.
 */
function content(m: Obj): { type: Extract<WebhookEvent, { kind: 'message' }>['type']; body: string; documentName: string | null } {
  const type = str(m.type)
  const media = obj(m[type])
  switch (type) {
    case 'text': return { type: 'text', body: str(obj(m.text)?.body), documentName: null }
    case 'document': return { type: 'document', body: str(media?.caption), documentName: str(media?.filename) || null }
    case 'image': case 'sticker': return { type: 'image', body: str(media?.caption), documentName: null }
    case 'audio': case 'voice': return { type: 'audio', body: '', documentName: null }
    case 'video': return { type: 'video', body: str(media?.caption), documentName: null }
    case 'button': return { type: 'text', body: str(obj(m.button)?.text), documentName: null }
    case 'interactive': {
      const i = obj(m.interactive)
      return { type: 'text', body: str(obj(i?.button_reply)?.title) || str(obj(i?.list_reply)?.title), documentName: null }
    }
    case 'location': {
      const l = obj(m.location)
      return { type: 'other', body: ['Location', str(l?.name), str(l?.address)].filter(Boolean).join(': '), documentName: null }
    }
    default: return { type: 'other', body: '', documentName: null }
  }
}

export function parseWebhook(payload: unknown, now: Date = new Date()): WebhookEvent[] {
  const out: WebhookEvent[] = []
  for (const entry of list(obj(payload)?.entry)) {
    for (const change of list(obj(entry)?.changes)) {
      const value = obj(obj(change)?.value)
      if (!value) continue
      const business = digits(obj(value.metadata)?.display_phone_number) || null

      for (const raw of list(value.messages)) {
        const m = obj(raw)
        const id = str(m?.id), from = digits(m?.from)
        /* A reaction is a thumb on an old message, not a message; a delivery of our own number's
           traffic back to itself is nothing either. */
        if (!m || !id || !from || str(m.type) === 'reaction' || from === business) continue
        out.push({ kind: 'message', direction: 'inbound', waMessageId: id, msisdn: from, businessNumber: business, at: when(m.timestamp, now), ...content(m) })
      }

      for (const raw of list(value.message_echoes)) {
        const m = obj(raw)
        const id = str(m?.id), to = digits(m?.to)
        if (!m || !id || !to || str(m.type) === 'reaction') continue
        out.push({ kind: 'message', direction: 'outbound', waMessageId: id, msisdn: to, businessNumber: digits(m.from) || business, at: when(m.timestamp, now), ...content(m) })
      }

      for (const raw of list(value.statuses)) {
        const s = obj(raw)
        const id = str(s?.id), status = str(s?.status)
        if (id && (status === 'sent' || status === 'delivered' || status === 'read' || status === 'failed')) {
          out.push({ kind: 'status', waMessageId: id, status })
        }
      }
    }
  }
  return out
}
