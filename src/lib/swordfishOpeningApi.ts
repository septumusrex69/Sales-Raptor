/**
 * The calls behind Trust settings -> Opening positions from Swordfish. The rules are in swordfishOpening.ts (pure);
 * this only carries them to the database, a batch at a time.
 */
import { supabase } from './supabase'
import type { OpeningCandidate } from './swordfishOpening'

const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v))

/* BATCHES, because a report is twenty-five thousand accounts: neither a URL nor a request body takes them at once,
   and a long call that dies takes its whole batch with it. */
const ASK = 400
const SEND = 150

export async function fetchOpeningCandidates(references: string[], asAt: string): Promise<OpeningCandidate[]> {
  const out: OpeningCandidate[] = []
  for (let i = 0; i < references.length; i += ASK) {
    const { data, error } = await supabase.rpc('swordfish_opening_candidates', { p_refs: references.slice(i, i + ASK), p_as_at: asAt })
    if (error) throw new Error(error.message)
    for (const r of (data ?? []) as Record<string, unknown>[]) {
      out.push({
        reference: String(r.reference), accountId: String(r.account_id), matches: n(r.matches),
        swordfishPayments: n(r.swordfish_payments), swordfishPaid: n(r.swordfish_paid), hasSplit: r.has_split === true,
        openingOn: (r.opening_on as string | null) ?? null, capitalHandedOver: n(r.capital_handed_over),
      })
    }
  }
  return out
}

export interface OpeningOutcome { reference: string; outcome: 'opened' | 'held'; detail: string | null }

/**
 * Open them. Each batch is one call and each account in it is its own attempt, so what comes back says of every
 * account whether it was opened or why not. `onProgress` is told how many have been answered for.
 */
export async function applyOpenings(
  rows: Record<string, string | number>[], asAt: string, onProgress?: (done: number) => void,
): Promise<OpeningOutcome[]> {
  const out: OpeningOutcome[] = []
  for (let i = 0; i < rows.length; i += SEND) {
    const { data, error } = await supabase.rpc('set_swordfish_openings', { p_rows: rows.slice(i, i + SEND), p_as_at: asAt })
    if (error) throw new Error(`${out.length} of ${rows.length} accounts were answered for before this stopped: ${error.message}`)
    for (const r of (data ?? []) as Record<string, unknown>[]) {
      out.push({ reference: String(r.reference), outcome: r.outcome === 'opened' ? 'opened' : 'held', detail: (r.detail as string | null) ?? null })
    }
    onProgress?.(out.length)
  }
  return out
}
