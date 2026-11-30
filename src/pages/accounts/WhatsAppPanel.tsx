import { useEffect, useMemo } from 'react'
import { ArrowDownLeft, ArrowUpRight, FileText, MessageCircle } from 'lucide-react'
import { Card } from '../../components/ui/Card'
import { smsWhen } from '../../lib/smsView'
import { whatsAppLink } from '../../lib/whatsapp'
import { localNumber, whatsAppFullText, type WhatsAppMessage } from '../../lib/whatsappMessages'

const STATUS_WORDS: Record<string, string> = {
  sent: 'Sent', delivered: 'Delivered', read: 'Read by the debtor', failed: 'Not delivered', received: 'Received',
}

/**
 * THE WHATSAPP CONVERSATION WITH THIS DEBTOR, KEPT ON THE ACCOUNT (Raptor H22, S24, 30 Nov).
 *
 * The firm: "keep history of the whatsapps from a debtor, by checking the phone numbers." Every
 * message either way on any number the account has on file, newest first like the Emails and SMS
 * tabs beside it, each shown whole -- a WhatsApp is a few lines and the words are what somebody
 * opens this to read.
 *
 * ONE NUMBER, ONE HEADING. A debtor reached on two cellphones has two chats in WhatsApp and has
 * two here, each with its own button back into that chat: the firm asked that Raptor "open their
 * whatsapp on the correct chats", and the correct chat is a number, not an account.
 */
export function WhatsAppPanel({ messages, onSeen }: {
  messages: WhatsAppMessage[]
  /** The debtor's messages nobody had opened, now in front of somebody. */
  onSeen: (ids: string[]) => void
}) {
  const unread = useMemo(() => messages.filter((m) => m.direction === 'inbound' && !m.readAt).map((m) => m.id), [messages])
  const unreadKey = unread.join(',')
  /* Marked once per set of unread, not on every render: onSeen changes the list it was read from. */
  useEffect(() => { if (unread.length) onSeen(unread) }, [unreadKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const chats = useMemo(() => {
    const by = new Map<string, WhatsAppMessage[]>()
    for (const m of messages) {
      const key = m.msisdn.slice(-9)
      by.set(key, [...(by.get(key) ?? []), m])
    }
    return [...by.values()]
  }, [messages])
  const sent = messages.filter((m) => m.direction === 'outbound').length

  return (
    <Card>
      <h3 className="text-[11px] uppercase tracking-wide text-slate-400">WhatsApp</h3>
      <p className="text-lg text-slate-700 mb-3">{sent} sent · {messages.length - sent} received</p>
      {messages.length === 0 && (
        <p className="text-sm text-slate-400 py-6 text-center">No WhatsApp with this debtor is on record yet.</p>
      )}
      {chats.map((chat) => (
        <section key={chat[0].msisdn} className="mb-4 last:mb-0" data-testid="whatsapp-chat">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
            <p className="text-sm font-medium text-slate-700">{localNumber(chat[0].msisdn)}</p>
            <a href={whatsAppLink(chat[0].msisdn)} target="_blank" rel="noopener noreferrer" data-testid="whatsapp-open-chat"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700">
              <MessageCircle size={12} /> Open this chat in WhatsApp
            </a>
          </div>
          <ul className="divide-y divide-slate-100">
            {chat.map((m) => {
              const inbound = m.direction === 'inbound'
              return (
                <li key={m.id} className="py-2.5 flex gap-3" data-testid="whatsapp-row" data-direction={m.direction}>
                  <div className={`w-6 h-6 rounded-full grid place-items-center shrink-0 ${inbound ? 'bg-positive-50' : 'bg-brand-50'}`}>
                    {inbound ? <ArrowDownLeft size={12} className="text-positive" /> : <ArrowUpRight size={12} className="text-brand-500" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-slate-500">
                      <span className="font-medium text-slate-700">{inbound ? 'Received' : 'Sent'}</span>
                      {' · '}<span className="tabular-nums">{smsWhen(m.at)}</span>
                      {!inbound && m.clerkName ? ` · ${m.clerkName}` : ''}
                      {!inbound && m.messageCount > 1 ? ` · ${m.messageCount} messages` : ''}
                      {/* A message Raptor only handed to WhatsApp has no delivery report to quote. */}
                      {!inbound && m.source === 'app' ? ` · ${STATUS_WORDS[m.status] ?? m.status}` : ''}
                      {inbound && !m.readAt && <span className="ml-1.5 rounded bg-brand-600 px-1.5 py-0.5 text-[10px] font-medium text-white">New</span>}
                    </p>
                    {m.documentName && (
                      <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-[var(--c-gold-deep)]">
                        <FileText size={11} /> {m.documentName}
                      </p>
                    )}
                    <p className="text-sm text-slate-800 whitespace-pre-wrap wrap-anywhere mt-0.5">{whatsAppFullText(m)}</p>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </Card>
  )
}
