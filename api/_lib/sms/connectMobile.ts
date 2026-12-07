import { PAUSED_MESSAGE, sendingPaused } from '../sendingPaused.js'

/**
 * Connect Mobile's HTTP SMS API.
 *
 * One call, documented by the firm's own sample:
 *
 *   GET https://sms.connect-mobile.co.za/submit/single/?api_token=…&da=27761363038&ud=hello&id=01
 *
 *   da  destination, international format, no plus
 *   ud  the message, URL-encoded
 *   id  our own identifier, which comes back on the delivery report
 *
 * Chosen over SMPP because Raptor runs on serverless functions that live for seconds: an SMPP bind
 * is a long-lived TCP session with keepalives and would need a machine of its own doing nothing
 * else. HTTP costs nothing to hold and the delivery reports arrive as webhooks, which is the same
 * shape the rest of the app already uses.
 *
 * The token is read from the environment and never leaves the server. It travels in a query
 * string because that is the API the provider published — worth knowing, because query strings
 * end up in access logs in a way headers do not.
 */

export const CONNECT_MOBILE_URL =
  (process.env.CONNECT_MOBILE_URL ?? 'https://sms.connect-mobile.co.za/submit/single/').replace(/\/*$/, '/')

/**
 * The token, out of whatever was pasted into the environment variable.
 *
 * A secret almost never arrives clean. A vault hands over a labelled block —
 *
 *     Username: someone
 *     API_Token: abc123…
 *
 * — and the whole thing goes into the box, because that is what was copied. The provider then
 * rejects a credential that looks perfectly correct to the person who set it, and the error says
 * nothing about why. It has happened twice on this project with two different secrets.
 *
 * So: if the value names the token, take what it names; otherwise take the value, trimmed. This is
 * not an invitation to paste blocks — the variable should hold the token and nothing else — it is
 * a refusal to fail over a stray newline that nobody can see.
 */
export function readToken(raw: string | undefined | null): string {
  const value = (raw ?? '').trim()
  if (!value) return ''
  const labelled = /(?:^|\n)\s*(?:api[_\s-]?token|token|api[_\s-]?key)\s*[:=]\s*(\S+)/i.exec(value)
  if (labelled) return labelled[1]
  // A bare multi-line value: the last non-empty line is the likelier secret, since labels and
  // usernames come first.
  const lines = value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  return lines.length > 1 ? lines[lines.length - 1] : value
}

export class SmsError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'SmsError'
    this.status = status
  }
}

/**
 * A South African number as the network wants it: international, digits only, no plus.
 *
 * Deliberately strict about length. A mistyped nine-digit number is not worth sending to a
 * stranger's handset, and a debtor's number typed into a free-text field is exactly where that
 * happens.
 */
export function toMsisdn(raw: string, defaultCountry = '27'): string | null {
  const digits = raw.replace(/[^\d+]/g, '')
  let n = digits.startsWith('+') ? digits.slice(1) : digits
  if (n.startsWith('00')) n = n.slice(2)
  // 0821234567 -> 27821234567
  if (n.startsWith('0') && n.length === 10) n = defaultCountry + n.slice(1)
  if (!/^\d{10,15}$/.test(n)) return null
  // A local number that never got a country code would be 9 digits here; refuse rather than guess.
  if (n.startsWith('0')) return null
  return n
}

export interface SendResult {
  /** Whatever the provider said, kept verbatim for the first real send. */
  raw: string
  /** The provider's own id for the message, where it gives one. */
  providerId: string | null
}

/**
 * Hand one message to Connect Mobile.
 *
 * `reference` is ours and comes back on the delivery report, which is how a DLR finds the row it
 * belongs to. The response body is returned untouched rather than parsed into a shape we guessed
 * at: the documentation is not reachable from here, so the first real send is what teaches us what
 * comes back.
 */
export async function sendSms(input: {
  to: string
  text: string
  reference: string
  token?: string
}): Promise<SendResult> {
  /*
   * SENDING PAUSED (sendingPaused.ts). Here rather than in each caller, because every SMS Raptor sends --
   * the SMS box, a workflow step, a campaign, a debtor portal code -- comes through this one function, and
   * a guard in four places is a guard missing from the fifth. Every caller already treats a thrown
   * SmsError as "not sent, nothing charged". 423 Locked: the request is fine, the resource is switched off.
   */
  if (await sendingPaused()) throw new SmsError(423, PAUSED_MESSAGE)

  const token = readToken(input.token ?? process.env.CONNECT_MOBILE_API_TOKEN)
  if (!token) {
    /*
     * Says what to DO, not just what is missing.
     *
     * The first time this fired, the variable had in fact been set — a few minutes after the
     * deployment was built. A Vercel deployment carries the environment it was built with, so a
     * variable added afterwards reaches the next build and not this one. That is the answer
     * almost every time this message appears, and the message is where somebody will look.
     */
    throw new SmsError(500,
      'Connect Mobile is not configured on this deployment. Add CONNECT_MOBILE_API_TOKEN in '
      + 'Vercel — tick Production AND Preview — and then redeploy, because a deployment keeps the '
      + 'settings it was built with.')
  }
  const msisdn = toMsisdn(input.to)
  if (!msisdn) throw new SmsError(400, `"${input.to}" is not a number an SMS can be sent to.`)
  if (!input.text.trim()) throw new SmsError(400, 'An SMS needs a message.')

  const url = new URL(CONNECT_MOBILE_URL)
  url.searchParams.set('da', msisdn)
  url.searchParams.set('ud', input.text)
  url.searchParams.set('id', input.reference)

  /*
   * THE TOKEN GOES IN A HEADER, NOT THE QUERY STRING.
   *
   * Connect Mobile's own credential sheet documents `Authorization: Bearer <token>` and shows a
   * sample URL with no token in it at all. Their first email had shown `?api_token=`, which is
   * what this sent, and it worked — but a secret in a query string is a secret in every access
   * log, proxy log and error report it passes through on the way, at both ends. This token has
   * now been reissued twice; there is no reason to keep writing it into URLs.
   *
   * The query parameter is kept as well, deliberately and temporarily. Sending is working today
   * on that form, and dropping it on the strength of a PDF would risk breaking the one thing we
   * know works. Once a real send has gone out and been delivered on the header alone, delete the
   * `api_token` line below — and then the token stops appearing in anybody's logs.
   */
  url.searchParams.set('api_token', token)

  let res: Response
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch {
    throw new SmsError(502, 'Could not reach Connect Mobile.')
  }
  const raw = (await res.text()).trim()
  if (!res.ok) {
    // Never echo the URL back: it carries the token.
    throw new SmsError(res.status === 401 || res.status === 403 ? 400 : 502,
      `Connect Mobile refused the message (HTTP ${res.status}). ${raw.slice(0, 200)}`)
  }
  return { raw: raw.slice(0, 2000), providerId: providerIdFrom(raw) }
}

/**
 * Pull a provider message id out of the response.
 *
 * Written to be forgiving because the exact response format is not documented to us yet: JSON with
 * an id field, or a bare identifier on one line, are both understood, and anything else simply
 * yields null — the message still sent, and `raw` keeps whatever came back for whoever wires this
 * up properly once a real response has been seen.
 */
export function providerIdFrom(raw: string): string | null {
  try {
    const body = JSON.parse(raw) as Record<string, unknown>
    for (const key of ['id', 'message_id', 'messageId', 'reference', 'msgid']) {
      const v = body[key]
      if (typeof v === 'string' && v) return v
      if (typeof v === 'number') return String(v)
    }
  } catch {
    // Not JSON. Fall through to the plain-text reading.
  }
  const line = raw.split(/\r?\n/)[0]?.trim() ?? ''
  return /^[A-Za-z0-9._:-]{4,64}$/.test(line) ? line : null
}
