import type { VercelRequest, VercelResponse } from '@vercel/node'
import webhook from '../_lib/whatsapp/webhook.js'

/**
 * Every WhatsApp route, behind one function, as api/sms/[action].ts is.
 *
 *   GET  /api/whatsapp/webhook   Meta checking the address when the webhook is set up
 *   POST /api/whatsapp/webhook   Meta delivering a debtor's message, a clerk's own, or a status
 */
const ROUTES: Record<string, (req: VercelRequest, res: VercelResponse) => Promise<void>> = { webhook }

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const action = typeof req.query.action === 'string' ? req.query.action : ''
  /* hasOwnProperty, as api/email does: `?action=constructor` must not find Object.prototype. */
  const route = Object.prototype.hasOwnProperty.call(ROUTES, action) ? ROUTES[action] : undefined
  if (!route) {
    res.status(404).json({ error: `Unknown WhatsApp route: ${action || '(none)'}` })
    return
  }
  await route(req, res)
}
