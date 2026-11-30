import crypto from 'node:crypto'
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { adminClient } from '../auth.js'
import { parseWebhook } from '../../../src/lib/whatsappWebhook.js'

/**
 * /api/whatsapp/webhook -- A DEBTOR WROTE, OR A CLERK DID, AND META IS TELLING US (Raptor H22, S24).
 * ANONYMOUS, and Meta's signature is the authority.
 *
 * The firm (Stephan, 30 Nov): "should a debtor send a whatsapp to the clerk, raptor will auto
 * magically see it, and then notify the clerk in their messages tab." This is the only way Raptor
 * can see one: nothing reads a message out of the WhatsApp app, and the libraries that pretend to
 * get numbers banned (docs/whatsapp-integration.md). Receiving costs nothing per message.
 *
 * GET is Meta's check when the webhook is saved: it sends hub.verify_token and expects
 * hub.challenge back, as plain text, only if the token is ours (WHATSAPP_VERIFY_TOKEN).
 *
 * POST is a delivery. THE SIGNATURE IS CHECKED BEFORE THE BODY IS READ AS ANYTHING BUT BYTES:
 * X-Hub-Signature-256 is HMAC-SHA256 of the raw body under the Meta app's secret
 * (WHATSAPP_APP_SECRET). Without it anybody who learns this address could write "the debtor said
 * he will pay Friday" onto an account. With no secret configured nothing is accepted at all.
 *
 * WRITTEN ONCE: whatsapp_record_message is idempotent on Meta's message id, so Meta's retries --
 * it retries anything not answered 200 for days -- cannot put a message on the timeline twice.
 * A failure to write IS a 500, so that the retry happens rather than the message being lost.
 *
 * THE WORDS ARE NEVER LOGGED. A debtor's message is personal information; the runtime log says
 * how many messages a delivery held and nothing they said.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'GET') {
    const token = process.env.WHATSAPP_VERIFY_TOKEN?.trim()
    const q = (k: string) => { const v = req.query[k]; return Array.isArray(v) ? v[0] : v ?? '' }
    if (token && q('hub.mode') === 'subscribe' && safeEqual(q('hub.verify_token'), token)) {
      res.status(200).setHeader('Content-Type', 'text/plain').send(q('hub.challenge'))
      return
    }
    res.status(403).json({ error: 'Forbidden' })
    return
  }
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return }

  const secret = process.env.WHATSAPP_APP_SECRET?.trim()
  if (!secret) { res.status(503).json({ error: 'WHATSAPP_APP_SECRET is not set, so no WhatsApp delivery is accepted.' }); return }
  const raw = await rawBody(req)
  const given = req.headers['x-hub-signature-256']
  if (!verifyMetaSignature(secret, Array.isArray(given) ? given[0] : given ?? '', raw)) {
    res.status(401).json({ error: 'Signature does not match.' })
    return
  }
  const admin = adminClient()
  if (!admin) { res.status(500).json({ error: 'Server is missing Supabase configuration.' }); return }

  let payload: unknown
  try { payload = JSON.parse(raw) } catch { res.status(400).json({ error: 'Not JSON.' }); return }

  let messages = 0, statuses = 0
  for (const event of parseWebhook(payload)) {
    if (event.kind === 'status') {
      const { error } = await admin.rpc('whatsapp_record_status', { p_wa_message_id: event.waMessageId, p_status: event.status })
      if (error) { res.status(500).json({ error: error.message }); return }
      statuses += 1
      continue
    }
    const { error } = await admin.rpc('whatsapp_record_message', {
      p_wa_message_id: event.waMessageId, p_direction: event.direction, p_msisdn: event.msisdn,
      p_business_number: event.businessNumber, p_body: event.body.slice(0, 8000), p_kind: event.type,
      p_document_name: event.documentName, p_at: event.at,
    })
    if (error) { res.status(500).json({ error: error.message }); return }
    messages += 1
  }
  console.log(`[whatsapp] delivery: ${messages} message(s), ${statuses} status(es)`)
  res.status(200).json({ ok: true, messages, statuses })
}

/** "sha256=<hex>" over the raw body, under the app secret; compared in constant time. */
export function verifyMetaSignature(secret: string, header: string, body: string): boolean {
  if (!secret || !header.startsWith('sha256=')) return false
  const expected = crypto.createHmac('sha256', secret).update(body, 'utf8').digest()
  const given = Buffer.from(header.slice('sha256='.length), 'hex')
  return given.length === expected.length && crypto.timingSafeEqual(given, expected)
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

/**
 * The body as Meta signed it. The stream first, before anything touches req.body and asks the
 * helper to parse it -- the same care resendWebhook takes, and for the same reason: the signature
 * is over bytes, and a re-serialised object is only the same bytes by luck. Where the helper got
 * there first, re-serialising is the best there is, and a mismatch fails closed.
 */
async function rawBody(req: VercelRequest): Promise<string> {
  if (req.readable && !req.readableEnded) {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    if (chunks.length) return Buffer.concat(chunks).toString('utf8')
  }
  if (typeof req.body === 'string') return req.body
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8')
  return req.body === undefined ? '' : JSON.stringify(req.body)
}
