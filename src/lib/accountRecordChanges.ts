/**
 * The record of who changed what on an account's records, read for the timeline.
 *
 * The words are in `recordChangeWords.ts` (pure, so a check can hold them); this is only the read.
 * A failure costs the timeline these lines and nothing else -- the caller swallows it.
 */
import { supabase } from './supabase'
import { recordChangeLine, type RecordChangeLine, type RecordChangeRow } from './recordChangeWords'

export async function fetchRecordChanges(accountId: string): Promise<RecordChangeLine[]> {
  const { data, error } = await supabase.from('account_record_changes')
    .select('id, at, by_user, table_name, row_id, op, changed')
    .eq('account_id', accountId).order('at', { ascending: false }).limit(500)
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as {
    id: number; at: string; by_user: string | null; table_name: string; row_id: string | null
    op: RecordChangeRow['op']; changed: Record<string, unknown>
  }[]

  const people = [...new Set(rows.map((r) => r.by_user).filter(Boolean))] as string[]
  /* What kind of contact a changed number is: the update carries only the field that changed. */
  const contactIds = [...new Set(rows.filter((r) => r.table_name === 'account_contacts' && r.op === 'update' && r.row_id)
    .map((r) => r.row_id))] as string[]
  const [{ data: names }, { data: kinds }] = await Promise.all([
    people.length ? supabase.from('profiles').select('id, name').in('id', people) : Promise.resolve({ data: [] }),
    contactIds.length ? supabase.from('account_contacts').select('id, kind').in('id', contactIds) : Promise.resolve({ data: [] }),
  ])
  const nameOf = new Map(((names ?? []) as { id: string; name: string | null }[]).map((p) => [p.id, p.name]))
  const kindOf = new Map(((kinds ?? []) as { id: string; kind: string }[]).map((c) => [c.id, c.kind]))

  const lines: RecordChangeLine[] = []
  for (const r of rows) {
    const line = recordChangeLine({
      id: r.id, at: r.at, tableName: r.table_name, op: r.op, changed: r.changed ?? {},
      /* No login behind it means the server or an import did it, which is worth saying. */
      by: r.by_user ? nameOf.get(r.by_user) ?? 'Somebody no longer on Raptor' : 'Raptor',
    }, r.row_id ? kindOf.get(r.row_id) ?? null : null)
    if (line) lines.push(line)
  }
  return lines
}
