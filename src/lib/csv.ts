/**
 * A CSV reader that copes with what Swordfish actually exports.
 *
 * Written rather than installed because the requirement is small and exact: quoted fields
 * containing commas (client names all do), embedded newlines (action comments do), doubled
 * quotes as an escape, and a UTF-8 BOM on the first header. A dependency would bring more
 * behaviour than that, and this has to be auditable — the migration's numbers rest on it.
 */
export type CsvRow = Record<string, string>

/*
 * QUOTES ONLY OPEN A FIELD (S24 · Raptor H22). THE FIRM, 4 Dec: the import still died ("Aw, Snap") on the real
 * actions export after it was streamed. A test file with ONE comment reading `pipe is 5" short` -- an inch mark, in
 * a field nobody quoted -- reproduced it: the reader took that mark as the start of a quoted passage, and every
 * comma and line after it, hundreds of megabytes, went into one cell until the tab ran out of memory. Swordfish
 * quotes a field that needs it from its first character, as RFC 4180 does and as Excel reads a CSV; a '"' anywhere
 * else is the character itself. Both readers keep that rule and check-csv-stream holds them to it.
 *
 * A field that DOES open with a quote and never closes it would do the same, so past MAX_QUOTED characters of one
 * quoted field the read stops and names the line, rather than taking the tab with it. No real comment is a
 * million characters long.
 */
export const MAX_QUOTED = 1_000_000
function runawayQuote(line: number): Error {
  return new Error(`Line ${line} of the file starts a field with a quote mark (") that is never closed, so the rest `
    + 'of the file would be read as one cell. Open the file, find that line, and remove or close the quote mark.')
}

export function parseCsv(text: string): CsvRow[] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  /* A quote opens a quoted field only as the field's FIRST character (see QUOTES ONLY OPEN A FIELD, below). */
  let atStart = true
  let line = 1
  let openedOn = 0
  let quotedLength = 0
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue }
        quoted = false; i++; continue
      }
      if (ch === '\n') line += 1
      if (++quotedLength > MAX_QUOTED) throw runawayQuote(openedOn)
      field += ch; i++; continue
    }
    if (ch === '"' && atStart) { quoted = true; atStart = false; openedOn = line; quotedLength = 0; i++; continue }
    if (ch === ',') { row.push(field); field = ''; atStart = true; i++; continue }
    if (ch === '\r') { i++; continue }
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; atStart = true; line += 1; i++; continue }
    field += ch; atStart = false; i++
  }
  // A file not ending in a newline still has a last row worth keeping.
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row) }
  if (rows.length === 0) return []
  const header = rows[0].map((h) => h.trim())
  return rows.slice(1)
    .filter((r) => r.length > 1 || (r[0] ?? '').trim() !== '')
    .map((r) => Object.fromEntries(header.map((h, n) => [h, r[n] ?? ''])))
}

/**
 * THE SAME READER, A PIECE AT A TIME (S24 · Raptor H22).
 *
 * THE FIRM, 4 Dec: the "Actions performed per Client" export is 386 MB. parseCsv needs it as ONE string -- about
 * 770 MB in a browser, which stores text as UTF-16 -- then an array of every row as strings, then an object per
 * row: several gigabytes, past what Chrome lets one tab have, and the tab died with nothing saved. This takes the
 * text in pieces (a file's stream) and hands each finished row to `onRow` as soon as it ends, so a caller that
 * keeps only some rows (importPlan.worker.ts keeps only the accounts being imported) never holds the rest.
 *
 * THE RULES ARE parseCsv's EXACTLY, and check-csv-stream holds the two against each other with the text cut at
 * every position: quoted fields, embedded newlines, doubled quotes, \r dropped, a BOM, a last row with no newline,
 * blank lines after the header skipped, the header trimmed. The one thing a piece boundary can split that a
 * whole string cannot is a quote inside a quoted field -- the closing quote or the first half of a doubled one --
 * so a quote that ends a piece is held until the next piece says which it was.
 */
export class CsvRowStream {
  private header: string[] | null = null
  private row: string[] = []
  private field = ''
  private quoted = false
  private atStart = true
  private line = 1
  private openedOn = 0
  /** Characters read inside the quoted field now open (MAX_QUOTED). */
  private quotedLength = 0
  /** A '"' inside a quoted field was the last character of the previous piece. */
  private pendingQuote = false
  private started = false
  private readonly onRow: (row: CsvRow) => void

  constructor(onRow: (row: CsvRow) => void) {
    this.onRow = onRow
  }

  push(text: string): void {
    if (text.length === 0) return
    if (!this.started) {
      this.started = true
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
      if (text.length === 0) return
    }
    let i = 0
    if (this.pendingQuote) {
      this.pendingQuote = false
      if (text[0] === '"') { this.field += '"'; i = 1 } else { this.quoted = false }
    }
    let field = this.field
    while (i < text.length) {
      const ch = text[i]
      if (this.quoted) {
        if (ch === '"') {
          if (i + 1 === text.length) { this.pendingQuote = true; i++; continue }
          if (text[i + 1] === '"') { field += '"'; i += 2; continue }
          this.quoted = false; i++; continue
        }
        if (ch === '\n') this.line += 1
        if (++this.quotedLength > MAX_QUOTED) throw runawayQuote(this.openedOn)
        field += ch; i++; continue
      }
      if (ch === '"' && this.atStart) {
        this.quoted = true; this.atStart = false; this.openedOn = this.line; this.quotedLength = 0; i++; continue
      }
      if (ch === ',') { this.row.push(field); field = ''; this.atStart = true; i++; continue }
      if (ch === '\r') { i++; continue }
      if (ch === '\n') { this.row.push(field); field = ''; this.atStart = true; this.line += 1; this.endRow(); i++; continue }
      field += ch; this.atStart = false; i++
    }
    this.field = field
  }

  /** The end of the text: a last row with no newline still counts, as in parseCsv. */
  end(): void {
    if (this.pendingQuote) { this.pendingQuote = false; this.quoted = false }
    if (this.field.length > 0 || this.row.length > 0) { this.row.push(this.field); this.field = ''; this.endRow() }
  }

  /** The header, once read; null before the first line has ended. */
  columns(): string[] | null {
    return this.header
  }

  private endRow(): void {
    const r = this.row
    this.row = []
    if (!this.header) { this.header = r.map((h) => h.trim()); return }
    if (!(r.length > 1 || (r[0] ?? '').trim() !== '')) return
    const header = this.header
    this.onRow(Object.fromEntries(header.map((h, n) => [h, r[n] ?? ''])))
  }
}

/** Swordfish writes empty numerics as "", "N/A" and "-". All three mean "no figure", not zero. */
export function num(v: unknown): number | undefined {
  if (v === undefined || v === null) return undefined
  const s = String(v).trim()
  if (s === '' || s === 'N/A' || s === '-') return undefined
  const n = Number(s.replace(/[R\s,]/g, ''))
  return Number.isFinite(n) ? n : undefined
}

/** Dates arrive as yyyy/mm/dd, sometimes with a time. Returns an ISO date or undefined. */
export function isoDate(v: unknown): string | undefined {
  const s = String(v ?? '').trim()
  if (!s) return undefined
  const m = /^(\d{4})[/-](\d{2})[/-](\d{2})/.exec(s)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined
}

/**
 * The same "no value" vocabulary for text. 571 accounts carry a Sub-status of literally "N/A";
 * storing that would put the string on screen wherever a sub-status is shown, and make
 * `sub_status is null` the wrong test forever.
 */
export function text(v: unknown): string | null {
  const s = String(v ?? '').trim()
  return s === '' || s === 'N/A' || s === '-' ? null : s
}
