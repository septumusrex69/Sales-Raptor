/**
 * WHAT A CHANGE TO AN ACCOUNT'S RECORDS READS AS, ON THE ACCOUNT.
 *
 * Stephan, 11 Dec, taking the desk rule off an account's records: "anybody can change anything on any
 * account ... you should just be on the record who made the specific changes", and "if a phone number
 * is changed ... you can say, okay, phone number changed from 083 to this number." The database keeps
 * that record (`account_record_changes`, written by a trigger nobody else can write through); this
 * turns one row of it into the line the timeline draws.
 *
 * WHAT IS SHOWN AND WHAT IS NOT. A change and a removal are always shown -- those are the two that
 * were invisible. An ADDITION is shown only where nothing else on the timeline already says it: a
 * promise, a dispute, a contact and a document each have their own entry, and saying them twice makes
 * the second one look like a second event. Bookkeeping columns (ids, timestamps, who-stamps) are never
 * a line: "updated_at changed" under every real change teaches people to stop reading.
 *
 * Pure, and free of the Supabase client, so a check can import it.
 */

export interface RecordChangeRow {
  id: number | string
  at: string
  tableName: string
  op: 'insert' | 'update' | 'delete'
  /** For an update: field -> { from, to }. For an insert or delete: the row itself. */
  changed: Record<string, unknown>
  by: string | null
}

export interface RecordChangeLine {
  id: string
  at: string
  title: string
  detail: string | null
  by: string | null
}

/** The firm's word for each kind of record. */
const THING: Record<string, string> = {
  account_contacts: 'Contact detail',
  account_authorised_contacts: 'Authorised contact',
  account_judgments: 'Judgment',
  account_directors: 'Director',
  account_director_companies: 'Director’s company',
  account_traces: 'Trace',
  account_trace_items: 'Trace result',
  account_documents: 'Document',
  promises_to_pay: 'Promise to pay',
  account_queries: 'Dispute',
}

/** What account_contacts.kind is called, so a number reads as "Mobile number" and not "value". */
const CONTACT_KIND: Record<string, string> = {
  mobile: 'Mobile number', phone: 'Phone number', work: 'Work number', email: 'Email address', address: 'Address',
}

/** Additions the timeline already draws from their own table. */
const ADDITION_SHOWN_ELSEWHERE = new Set(['promises_to_pay', 'account_queries', 'account_contacts', 'account_documents', 'account_traces', 'account_trace_items'])

const BOOKKEEPING = /^(id|account_id|created_at|updated_at|created_by|updated_by|.*_id)$/

const isBookkeeping = (field: string) => BOOKKEEPING.test(field)

function words(field: string): string {
  const s = field.replace(/_/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function show(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'nothing'
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (typeof value === 'object') return JSON.stringify(value)
  const s = String(value)
  return s.length > 80 ? `${s.slice(0, 77)}...` : s
}

/** The few words that say WHICH record, off the row itself: a name, a number, a title. */
function which(row: Record<string, unknown>): string | null {
  for (const key of ['name', 'full_name', 'value', 'title', 'file_name', 'case_number', 'company_name']) {
    const v = row[key]
    if (typeof v === 'string' && v.trim()) return v.trim().length > 60 ? `${v.trim().slice(0, 57)}...` : v.trim()
  }
  return null
}

/**
 * One row of the record as a timeline line, or null where it is not one.
 *
 * `contactKind` is what kind of contact the row is, where the caller knows it -- an update to a
 * number carries only the fields that changed, and the kind is usually not one of them.
 */
export function recordChangeLine(row: RecordChangeRow, contactKind?: string | null): RecordChangeLine | null {
  const thing = THING[row.tableName]
  if (!thing) return null
  const base = { id: `change:${row.id}`, at: row.at, by: row.by }

  if (row.op === 'insert') {
    if (ADDITION_SHOWN_ELSEWHERE.has(row.tableName)) return null
    const name = which(row.changed)
    return { ...base, title: `${thing} added${name ? ` — ${name}` : ''}`, detail: null }
  }
  if (row.op === 'delete') {
    const name = which(row.changed)
    return { ...base, title: `${thing} removed${name ? ` — ${name}` : ''}`, detail: null }
  }

  const fields = Object.keys(row.changed).filter((f) => !isBookkeeping(f)).sort()
  if (fields.length === 0) return null
  const parts = fields.map((f) => {
    const pair = (row.changed[f] ?? {}) as { from?: unknown; to?: unknown }
    const label = row.tableName === 'account_contacts' && f === 'value'
      ? CONTACT_KIND[contactKind ?? ''] ?? 'Contact detail'
      : words(f)
    return `${label} changed from ${show(pair.from)} to ${show(pair.to)}`
  })
  /* One changed field IS the headline; several sit under the record's name. */
  if (parts.length === 1) return { ...base, title: parts[0], detail: thing === 'Contact detail' ? null : thing }
  return { ...base, title: `${thing} changed`, detail: parts.join('; ') }
}
