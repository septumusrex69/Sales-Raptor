/**
 * THE SWORDFISH IMPORT'S READING AND PLANNING, OFF THE PAGE (S24 · Raptor H22).
 *
 * THE FIRM, importing the first real clients on 4 Dec: "Why do i keep getting page unresponsive with import".
 * Reading the exports (the actions file alone is tens of megabytes) and building the plan over every account,
 * payment, action and interest line were each one long run on the page's own thread. The browser could neither
 * draw nor answer for that long, so Chrome offered "Page Unresponsive -- Wait / Exit", and Exit kills the import.
 * Here the same work runs in the background and the page stays alive (importPlanClient.ts).
 *
 * NOTHING ABOUT THE IMPORT CHANGES. The parsers and buildImportPlan are the same functions the checks hold; this
 * file only carries messages. Two things a worker does not have, and how each is handled:
 *
 *   - NO DOMParser, which readXlsx needs. A workbook is read here too, by xlsxStream.ts, which needs none: the
 *     firm's exports are a mix of Excel and CSV, and a big workbook read whole on the page killed the tab as
 *     surely as a big CSV did. Only the old .xls is left to the page, which refuses it with a message.
 *   - ITS OWN COPY OF THE FIRM'S CLOCK, starting at the real date. On staging the clock may have been moved, and
 *     swordfishDebtors reads clockNow() for what counts as overdue -- so the page's clock is applied here first,
 *     and `now` is passed to the plan explicitly. Without that a promise could be "broken" in the page's July
 *     and "live" in the worker's December.
 */
import { CsvRowStream, parseCsv, type CsvRow } from './csv.ts'
import { readSingleCsvFromZip } from './zip.ts'
import { readXlsxStreamed } from './xlsxStream.ts'
import { applyClock, type FirmClock } from './clock.ts'
import { ACTION_COLUMNS, buildImportPlan, clientMatcher, type BuildOptions, type ImportPlan, type SwordfishExports } from './swordfishImport.ts'
import { missingHeadings, openingSums, openingsForImport, type OpeningReport } from './swordfishOpening.ts'

export interface PlanAsk {
  clock: FirmClock | null
  /** The page's clockNow(), as ISO. */
  now: string
  /** Files still to read, by the import's source key, with the label the progress line uses. */
  files: { key: string; label: string; file: File }[]
  /** Workbooks the page has already read (no DOMParser here). */
  parsed: Record<string, CsvRow[]>
  options: Omit<BuildOptions, 'now'>
}

export type PlanAnswer =
  | { type: 'phase'; step: string }
  | { type: 'done'; plan: ImportPlan; openings: { report: OpeningReport; without: number } | null }
  | { type: 'error'; message: string }

/**
 * A ROW CUT DOWN TO THE COLUMNS THE PLAN READS (ACTION_COLUMNS). The rest -- a long comment on every action line --
 * is let go the moment the row ends instead of being held for the whole read. A column the file lacks stays
 * absent, exactly as it would have been in the full row.
 */
function slim(r: CsvRow, only: readonly string[]): CsvRow {
  const out: CsvRow = {}
  for (const k of only) if (k in r) out[k] = r[k]
  return out
}

/* Per export, the columns kept. Only the actions file: it is the one that is hundreds of megabytes. */
const KEEP_COLUMNS: Record<string, readonly string[]> = { actions: ACTION_COLUMNS }

const ctx = self as unknown as { onmessage: ((e: MessageEvent<PlanAsk>) => void) | null; postMessage: (m: PlanAnswer) => void }

/**
 * A FILE, READ A PIECE AT A TIME, KEEPING ONLY THE ROWS `keep` WANTS (S24 · Raptor H22).
 *
 * THE FIRM'S ACTIONS EXPORT IS 386 MB. Read whole -- file.text(), then parseCsv -- it was several gigabytes in
 * memory and the tab died (csv.ts, CsvRowStream). Streamed, the text is never held whole and a row the import
 * does not want is dropped the moment it ends. A .zip is still unpacked whole (the reader in zip.ts works on the
 * whole archive); the big exports arrive as .csv. TextDecoder drops a UTF-8 BOM, as parseCsv did.
 */
export async function readFileAsTable(
  file: File, wanted?: Set<string> | null, progress?: (note: string) => void, only?: readonly string[] | null,
): Promise<{ rows: CsvRow[]; dropped: number; columns: string[] }> {
  /* A WORKBOOK, streamed and filtered on the same rule as a CSV (xlsxStream.ts). */
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.xlsx') || lower.endsWith('.xlsm')) {
    const read = await readXlsxStreamed(file, wanted ? { column: REF, wanted } : null, progress)
    return only ? { ...read, rows: read.rows.map((r) => slim(r, only)) } : read
  }
  /* A FILE WITHOUT THE REFERENCE COLUMN IS KEPT WHOLE: it cannot be judged, and dropping it would be silent. */
  const keep = wanted ? (r: CsvRow) => !(REF in r) || wanted.has((r[REF] ?? '').trim()) : undefined
  const rows: CsvRow[] = []
  let dropped = 0
  /* HOW FAR, every 200 000 lines: the step a crashed tab is left showing (importBreadcrumb.ts). */
  const take = (r: CsvRow) => {
    if (!keep || keep(r)) rows.push(only ? slim(r, only) : r); else dropped += 1
    const seen = rows.length + dropped
    if (progress && seen % 200_000 === 0) progress(`${seen.toLocaleString('en-ZA')} lines read, ${rows.length.toLocaleString('en-ZA')} kept`)
  }
  if (file.name.toLowerCase().endsWith('.zip')) {
    const all = parseCsv(await readSingleCsvFromZip(await file.arrayBuffer()))
    for (const r of all) take(r)
    return { rows, dropped, columns: Object.keys(all[0] ?? {}) }
  }
  const stream = new CsvRowStream(take)
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    stream.push(value)
  }
  stream.end()
  return { rows, dropped, columns: stream.columns() ?? [] }
}

/**
 * THE FILES THAT SAY WHICH ACCOUNTS ARE IN, READ FIRST: the account summary (whose "Client" the trial-run names
 * are matched against, by the plan's own rule) and the client register. Both are small. Everything else is keyed
 * by "Swordfish Reference" and is read after them, keeping only the references being imported.
 */
const FIRST = new Set(['accounts', 'clients'])
const REF = 'Swordfish Reference'

ctx.onmessage = async (e) => {
  const ask = e.data
  try {
    if (ask.clock) applyClock(ask.clock)
    const parsed: Record<string, CsvRow[]> = { ...ask.parsed }
    /* Each file's headings, read before any row is dropped: a report filtered down to no rows still has them. */
    const headings: Record<string, string[]> = Object.fromEntries(
      Object.entries(ask.parsed).map(([k, rows]) => [k, Object.keys(rows[0] ?? {})]))
    const first = ask.files.filter((f) => FIRST.has(f.key))
    const rest = ask.files.filter((f) => !FIRST.has(f.key))
    for (const f of first) {
      ctx.postMessage({ type: 'phase', step: `Reading ${f.label}` })
      parsed[f.key] = (await readFileAsTable(f.file, null,
        (note) => ctx.postMessage({ type: 'phase', step: `Reading ${f.label}: ${note}` }))).rows
    }
    /*
     * ONLY THESE CLIENTS: the references of the accounts the plan will take, by clientMatcher -- the very rule
     * buildImportPlan applies, so no line the plan needs is ever dropped here. A line for any other account is
     * one the plan would have skipped anyway (it joins every export on the reference). With no names, nothing is
     * filtered: the whole book is the whole book, streamed so it is at least not held twice.
     */
    const inOnly = clientMatcher(ask.options.only)
    const wanted = inOnly && parsed.accounts
      ? new Set(parsed.accounts.filter((r) => inOnly(r['Client'] ?? '')).map((r) => (r[REF] ?? '').trim()))
      : null
    const keep = wanted ? (r: CsvRow) => !(REF in r) || wanted.has((r[REF] ?? '').trim()) : undefined
    for (const f of rest) {
      ctx.postMessage({ type: 'phase', step: wanted
        ? `Reading ${f.label} (only the ${wanted.size} accounts being imported)`
        : `Reading ${f.label}` })
      const step = wanted ? `Reading ${f.label} (only the ${wanted.size} accounts being imported)` : `Reading ${f.label}`
      const read = await readFileAsTable(f.file, wanted,
        (note) => ctx.postMessage({ type: 'phase', step: `${step}: ${note}` }), KEEP_COLUMNS[f.key] ?? null)
      parsed[f.key] = read.rows
      headings[f.key] = read.columns
    }
    /* ANYTHING THE PAGE READ is filtered the same way, so the result does not depend on the file's format. */
    if (keep) for (const k of Object.keys(ask.parsed)) if (!FIRST.has(k)) parsed[k] = parsed[k].filter(keep)
    /* A DIFFERENT WORKBOOK IN THAT BOX IS REFUSED BEFORE ANYTHING IS PLANNED: read as the report, a sheet without
       its columns would open nothing and say nothing. (Moved here from the page with the reading.) */
    if (parsed.payover) {
      const missing = missingHeadings(Object.fromEntries((headings.payover ?? []).map((h) => [h, ''])))
      if (missing.length > 0) {
        throw new Error(`The file chosen as the Payover Details Report is not that report: it has no "${missing.join('", "')}" column.`)
      }
    }
    ctx.postMessage({ type: 'phase', step: 'Working out what would change' })
    const exports: SwordfishExports = {
      accounts: parsed.accounts, payments: parsed.payments, actions: parsed.actions,
      interest: parsed.interest, clients: parsed.clients, debtors: parsed.debtors,
    }
    const plan = buildImportPlan(exports, { ...ask.options, now: new Date(ask.now) })
    const openings = parsed.payover
      ? openingsForImport(openingSums(parsed.payover), plan.debtorAccounts.map((a) => a.swordfish_reference))
      : null
    ctx.postMessage({ type: 'done', plan, openings })
  } catch (err) {
    ctx.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
