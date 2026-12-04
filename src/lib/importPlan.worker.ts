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
 *   - NO DOMParser, which readXlsx needs. A workbook is therefore read on the page and handed over as rows; a
 *     .csv or .zip -- the formats of the big exports -- is read here.
 *   - ITS OWN COPY OF THE FIRM'S CLOCK, starting at the real date. On staging the clock may have been moved, and
 *     swordfishDebtors reads clockNow() for what counts as overdue -- so the page's clock is applied here first,
 *     and `now` is passed to the plan explicitly. Without that a promise could be "broken" in the page's July
 *     and "live" in the worker's December.
 */
import { parseCsv, type CsvRow } from './csv.ts'
import { readSingleCsvFromZip } from './zip.ts'
import { applyClock, type FirmClock } from './clock.ts'
import { buildImportPlan, type BuildOptions, type ImportPlan, type SwordfishExports } from './swordfishImport.ts'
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

const ctx = self as unknown as { onmessage: ((e: MessageEvent<PlanAsk>) => void) | null; postMessage: (m: PlanAnswer) => void }

export async function readFileAsTable(file: File): Promise<CsvRow[]> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.zip')) return parseCsv(await readSingleCsvFromZip(await file.arrayBuffer()))
  return parseCsv(await file.text())
}

ctx.onmessage = async (e) => {
  const ask = e.data
  try {
    if (ask.clock) applyClock(ask.clock)
    const parsed: Record<string, CsvRow[]> = { ...ask.parsed }
    for (const f of ask.files) {
      ctx.postMessage({ type: 'phase', step: `Reading ${f.label}` })
      parsed[f.key] = await readFileAsTable(f.file)
    }
    /* A DIFFERENT WORKBOOK IN THAT BOX IS REFUSED BEFORE ANYTHING IS PLANNED: read as the report, a sheet without
       its columns would open nothing and say nothing. (Moved here from the page with the reading.) */
    if (parsed.payover) {
      const missing = missingHeadings(parsed.payover[0])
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
