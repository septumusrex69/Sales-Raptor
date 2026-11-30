/**
 * Reading and writing public.whatsapp_messages (Raptor H22). Kept apart from whatsappMessages.ts
 * because this pulls in the Supabase client and a check cannot import it.
 */
import { supabase } from './supabase'
import { toWhatsAppMessage, type WhatsAppMessage, type WhatsAppRow } from './whatsappMessages.ts'
import { whatsAppNumber } from './whatsapp.ts'

/**
 * Every WhatsApp on the account AND on any number the account has on file -- account_whatsapp()
 * is where "by checking the phone numbers" is decided. Newest first.
 */
export async function fetchAccountWhatsApp(accountId: string): Promise<WhatsAppMessage[]> {
  const { data, error } = await supabase.rpc('account_whatsapp', { p_account: accountId })
  if (error) throw new Error(error.message)
  return ((data ?? []) as WhatsAppRow[]).map(toWhatsAppMessage)
}

/**
 * A message Raptor wrote and handed to the clerk's WhatsApp. The policy lets the browser write
 * exactly this and nothing else: outbound, source 'raptor', in the clerk's own name.
 */
export async function logWhatsAppSent(input: {
  accountId: string
  number: string
  body: string
  count: number
  documentName?: string | null
  templateName?: string | null
  actor: { id: string | null; name: string | null }
}): Promise<void> {
  const { error } = await supabase.from('whatsapp_messages').insert({
    account_id: input.accountId,
    direction: 'outbound',
    /* As WhatsApp addresses it, so the debtor's answer finds this row by the same digits. */
    msisdn: whatsAppNumber(input.number) ?? input.number.replace(/\D/g, ''),
    body: input.body,
    kind: input.documentName ? 'document' : 'text',
    document_name: input.documentName ?? null,
    template_name: input.templateName ?? null,
    source: 'raptor',
    message_count: Math.max(1, input.count),
    clerk_id: input.actor.id,
    clerk_name: input.actor.name,
    status: 'sent',
  })
  if (error) throw new Error(error.message)
}

/** A debtor's WhatsApp nobody has opened, for the Messages menu, with whose account it is. */
export interface UnreadWhatsApp extends WhatsAppMessage {
  debtorName: string | null
  caseNumber: string | null
}

interface UnreadRow extends WhatsAppRow {
  debtor_accounts: { case_number: string | null; debtor_first_name: string | null; debtor_surname: string | null } | null
}

/** Sent to THIS clerk's WhatsApp, and unread. Somebody else's is theirs to open. */
export async function fetchUnreadWhatsApp(userId: string): Promise<UnreadWhatsApp[]> {
  const { data, error } = await supabase
    .from('whatsapp_messages')
    .select(`
      id, account_id, direction, msisdn, body, kind, document_name, template_name, source, message_count,
      wa_message_id, business_number, clerk_id, clerk_name, status, read_at, read_by, occurred_at, created_at,
      debtor_accounts ( case_number, debtor_first_name, debtor_surname )
    `)
    .eq('direction', 'inbound')
    .eq('clerk_id', userId)
    .is('read_at', null)
    .order('occurred_at', { ascending: false })
    .limit(50)
  if (error) throw new Error(error.message)
  return ((data ?? []) as unknown as UnreadRow[]).map((r) => ({
    ...toWhatsAppMessage(r),
    debtorName: [r.debtor_accounts?.debtor_first_name, r.debtor_accounts?.debtor_surname].filter(Boolean).join(' ') || null,
    caseNumber: r.debtor_accounts?.case_number ?? null,
  }))
}

export async function markWhatsAppRead(ids: string[], userId: string | null): Promise<void> {
  if (ids.length === 0) return
  const { error } = await supabase.from('whatsapp_messages')
    .update({ read_at: new Date().toISOString(), read_by: userId })
    .in('id', ids)
    .is('read_at', null)
  if (error) throw new Error(error.message)
}
