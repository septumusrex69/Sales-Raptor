import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

/**
 * SENDING PAUSED, AS THE SCREEN SEES IT (Raptor H22, S24 -- Stephan, 4 Dec: "for now ... it doesn't send
 * out any emails and messages as we are testing bringing the book over").
 *
 * The server is what enforces it (api/_lib/sendingPaused.ts, every sender); this only READS it for the
 * banner and the switch, and sets it through `set_sending_paused`, the only way the database accepts.
 * A screen that got it wrong would show the wrong banner, never let a message out.
 */
export interface SendingPause {
  /** Null: Raptor sends. A time: paused since then. */
  pausedAt: string | null
  /** Who pressed it; null when the migration paused it, or the person has since gone. */
  pausedByName: string | null
}

const CHANGED = 'raptor:sending-pause'

export async function fetchSendingPause(): Promise<SendingPause | null> {
  const { data, error } = await supabase.from('firm_settings')
    .select('sending_paused_at, sending_paused_by').eq('id', true).maybeSingle()
  if (error || !data) return null
  const row = data as { sending_paused_at: string | null; sending_paused_by: string | null }
  let name: string | null = null
  if (row.sending_paused_at && row.sending_paused_by) {
    const { data: p } = await supabase.from('profiles').select('name').eq('id', row.sending_paused_by).maybeSingle()
    name = ((p as { name?: string } | null)?.name ?? '').trim() || null
  }
  return { pausedAt: row.sending_paused_at, pausedByName: name }
}

export async function setSendingPaused(paused: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_sending_paused', { p_paused: paused })
  if (error) throw new Error(error.message)
  /* The banner on this page hears it at once rather than at the next page load. */
  window.dispatchEvent(new Event(CHANGED))
}

/** The pause, re-read whenever somebody on this page switches it. Null until read (or unreadable). */
export function useSendingPause(): { pause: SendingPause | null; reload: () => void } {
  const [pause, setPause] = useState<SendingPause | null>(null)
  const reload = useCallback(() => { void fetchSendingPause().then(setPause) }, [])
  useEffect(() => {
    reload()
    window.addEventListener(CHANGED, reload)
    return () => window.removeEventListener(CHANGED, reload)
  }, [reload])
  return { pause, reload }
}
