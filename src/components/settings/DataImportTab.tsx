import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, CheckCircle2, Database, FileUp, Info, Loader2, Upload } from 'lucide-react'
import clsx from 'clsx'
import { Card, CardHeader } from '../ui/Card'
import { inputClass } from '../ui/Modal'
import { useAuth } from '../../store/AuthContext'
import { canViewFinance } from '../../lib/permissions'
import { useAppStore } from '../../store/AppStore'
import { supabase } from '../../lib/supabase'
import { parseCsv, type CsvRow } from '../../lib/csv'
import { readSingleCsvFromZip } from '../../lib/zip'
import { readXlsx } from '../../lib/xlsx'
import {
  countWhatAWipeWouldDelete, importRunRecord, planRows, receiptSplitLine, runAsSplit,
  tollIsUnknown, wipeTollLine,
  IMPORT_TABLES, WIPE_TABLES, type ExistingClient, type ImportPlan, type WipeToll,
} from '../../lib/swordfishImport'
import { SWORDFISH_CUTOVER, settledThroughDefault } from '../../lib/trustCycles'
import {
  applyEnrichment, fetchAccountRefs, planEnrichment, type EnrichPlan,
} from '../../lib/accountEnrich'
import { formatCurrency } from '../../data/mockData'
import { HandoverImportCard } from './HandoverImportCard'
import { SendingPauseCard } from './SendingPauseCard'
import { LeadsImportCard } from './LeadsImportCard'
import { NeedsLiaisonPanel } from '../companies/NeedsLiaisonPanel'
import { clockNow, clockToday, firmClockState } from '../../lib/clock.ts'
import { planInBackground, readsOnPage } from '../../lib/importPlanClient'
import { useHoldPageWhileBusy } from '../../lib/holdPage'
import { discardInParts, writeInParts, WriteFailed, WriteStopped } from '../../lib/importWrite'
import { beginBreadcrumb, endBreadcrumb, forgetUnfinished, lastUnfinished, recordStep, type ImportBreadcrumb } from '../../lib/importBreadcrumb'
import {
  openingPayload, openingPreviewLine, openingResultLine, planOpenings,
  type OpeningReport,
} from '../../lib/swordfishOpening'
import { applyOpenings, fetchOpeningCandidates } from '../../lib/swordfishOpeningApi'
import { firmToday } from '../../lib/dateLabels'

/**
 * Which database this app is actually pointed at.
 *
 * Shown because the person about to press a button labelled "delete everything" deserves to know
 * which database they are deleting everything from, and because a deployment's environment
 * variables are not something you can check from inside the deployment without being told.
 */
/**
 * Whatever they actually have, read as rows.
 *
 * A CSV, a zipped CSV, or a spreadsheet. Swordfish's action report is forty-six megabytes, so it
 * arrives zipped roughly every time, and the client register is a spreadsheet somebody maintains
 * by hand. Insisting on plain CSV meant a conversion step before every import — one more thing to
 * forget, and one that lets Excel's regional date formatting change what a sign date means.
 */
/**
 * Database errors, said in words.
 *
 * "new row violates row-level security policy" is precise and tells the person reading it
 * nothing about what to do. The two that have actually happened during this migration get an
 * explanation; everything else is passed through unchanged rather than guessed at.
 */
function explain(table: string, row: number, message: string): string {
  const where = `${table.replace(/_/g, ' ')}, row ${row}`
  if (/row-level security/i.test(message)) {
    return `${where}: your account is not allowed to write to this table. That is a permission `
      + `gap in the database rather than anything wrong with the files — send this message on `
      + `and it can be fixed in a minute. Nothing after this point was written.`
  }
  if (/duplicate key value/i.test(message)) {
    return `${where}: two rows are claiming to be the same record (${message}). Either the import `
      + `has already been run without clearing first, or the exports contain a genuine duplicate.`
  }
  return `${where}: ${message}`
}

async function readTable(file: File): Promise<CsvRow[]> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.zip')) return parseCsv(await readSingleCsvFromZip(await file.arrayBuffer()))
  if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) return readXlsx(await file.arrayBuffer())
  if (name.endsWith('.xls')) {
    // The pre-2007 binary format is a different thing entirely and not worth carrying.
    throw new Error(`${file.name} is in the old Excel format. Open it and save it as .xlsx or .csv.`)
  }
  return parseCsv(await file.text())
}

/**
 * THE STEP A CRASHED TAB DIED IN (importBreadcrumb.ts), said plainly so the firm can read it out or screenshot it:
 * after four "Aw, Snap"s nobody could say which file the import was reading, and that is the one fact a fix needs.
 */
function LastCrashCard({ crumb, onDismiss }: { crumb: ImportBreadcrumb; onDismiss: () => void }) {
  const when = new Date(crumb.at).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" data-testid="import-last-crash">
      <p className="font-semibold">The last import did not finish: the page closed or crashed while it was working.</p>
      <p className="mt-1">It stopped while: <strong>{crumb.step}</strong> ({when}).</p>
      <ul className="mt-2 text-xs space-y-0.5">
        {crumb.files.map((f) => <li key={f.box}>{f.box}: {f.name} ({f.mb.toLocaleString('en-ZA')} MB)</li>)}
        <li>Only these clients: {crumb.names.trim() || '(none: the whole book)'}</li>
        {(crumb.deviceGb !== null || crumb.pageMb !== null) && (
          <li>
            {crumb.deviceGb !== null && <span>This computer: about {crumb.deviceGb} GB of memory. </span>}
            {crumb.pageMb !== null && <span>The page was using {crumb.pageMb.toLocaleString('en-ZA')} MB.</span>}
          </li>
        )}
      </ul>
      <p className="mt-2 text-xs">Send a screenshot of this box to whoever is fixing the import. Nothing was saved by that attempt.</p>
      <button type="button" onClick={onDismiss} className="mt-2 text-xs font-medium underline">Dismiss</button>
    </div>
  )
}

const DATABASE_HOST = (() => {
  try { return new URL(import.meta.env.VITE_SUPABASE_URL as string).hostname } catch { return 'unknown' }
})()

/**
 * Bringing the book across from Swordfish.
 *
 * This exists as a screen rather than only as a script for a plain reason: the script needs a
 * service-role key, and handing that around is worse than the problem it solves. Signed in here,
 * the person doing the migration already has exactly the permission the import needs and no more.
 *
 * The shape is deliberate. Reading the four exports and *showing what would happen* is free and
 * repeatable; writing is a separate, deliberate act behind a typed confirmation. Nobody should be
 * able to destroy the book by clicking the wrong thing once.
 */

/** The four exports, in the order the migration needs them. Named as Swordfish names them. */
/*
 * In the order the import thinks about them: the clients first, then their accounts, then what
 * happened on those accounts. The register is read first for the same reason it is listed first —
 * it decides who every account belongs to, so everything after it depends on it.
 *
 * It is not strictly required, because there is a fallback, but the fallback is a set of
 * judgements made by reading client names. Where the register exists it is the business's own
 * record and it wins.
 */
const SOURCES = [
  {
    key: 'clients',
    label: 'Client register',
    hint: 'Who the clients are: registration numbers, commission tiers, banking and contacts.',
    required: false,
  },
  {
    key: 'debtors',
    label: 'Debtors Per Client',
    hint: 'The debtor themselves: phone numbers, email addresses, the main comment, promises to pay.',
    required: false,
  },
  { key: 'accounts', label: 'Client Account Summary', hint: 'One row per debtor account. The spine of the import.', required: true },
  {
    key: 'payments',
    label: 'All Payments Incl Balances',
    // Replaced "All Payments per Client", which is a strict subset of this one. The difference
    // that matters is the collection commission: the receipt fee as actually charged appears in
    // no other export, so without this file it can only be recomputed, and a recomputation from
    // the gazette does not match what these debtors were billed.
    hint: 'Every payment, the commission charged on it, and Swordfish\u2019s own balance.',
    required: true,
  },
  { key: 'actions', label: 'Actions performed per Client', hint: 'Every action and what it cost. The largest file by far.', required: true },
  { key: 'interest', label: 'Interest per Period', hint: 'Interest as accrued, one row per period.', required: true },
  {
    key: 'payover',
    label: 'Payover Details Report',
    /* WITH THE REST, NOT AFTERWARDS (Stephan, 3 Dec: "when we import an account, that it's already there"). What
       Swordfish took from every payment; without it the engine opens an imported account owing everything it ever
       earned. Optional only because a client can be loaded before it has a book. */
    hint: 'What Swordfish took from every payment: interest, fees and what went to the client. Sets each account\u2019s opening position, so the next payment is split against what is really left.',
    required: false,
  },
] as const

type SourceKey = (typeof SOURCES)[number]['key']
type Files = Partial<Record<SourceKey, File>>
type Phase = { step: string; done: number; total: number } | null

export function DataImportTab({ forCompanyId }: { forCompanyId?: string | null }) {
  const { currentUser } = useAuth()
  const { users, refreshSyncedData } = useAppStore()
  const [files, setFiles] = useState<Files>({})
  const [ownerId, setOwnerId] = useState(currentUser?.id ?? '')
  const [only, setOnly] = useState('')
  /*
   * WHERE SWORDFISH'S BOOKS STOP AND RAPTOR'S BEGIN.
   *
   * THE FIRM: "if the payments come from Swordfish, they're already in there and they've already
   * been approved... except for the ones that doesn't fall in the next payment run. If we import,
   * for example, today, the entire Swordfish book, then from the 11th September until today would
   * not have been processed. It should go into a state of needing to be approved."
   *
   * ASKED RATHER THAN WORKED OUT, and they said why in the same breath -- "I don't know. We'll have
   * to figure that out." Only the firm knows when the old system last paid its clients, and this is
   * the most consequential number in the migration: too early and every client is paid a second
   * time for money they already have, too late and a month of collections is never remitted.
   * settledThroughDefault offers their own worked example; this box is where they correct it.
   */
  /*
   * A CLEAN BREAK BY DEFAULT (S8). The go-live plan the firm agreed on 10 Oct: everything received up to
   * the cut-over is Swordfish's to pay over, paid or not yet paid, and Raptor splits only what comes
   * after. The other mode -- "Swordfish has paid up to" -- is the old one, kept for trial imports.
   *
   * THE DATE IS THE ONE THE FIRM AGREED (end of 10 December 2026), not one worked out from today: the
   * cycle rule offered 10 October on any day of the parallel run, which is right for the parallel run
   * and wrong for the real import, and a default somebody accepts without reading should be the real one.
   */
  const [cleanBreak, setCleanBreak] = useState(true)
  const [settledThrough, setSettledThrough] = useState(SWORDFISH_CUTOVER)
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  /* The Payover Details Report, cut down to this import's accounts; null where the file was not chosen. */
  const [openings, setOpenings] = useState<{ report: OpeningReport; without: number } | null>(null)
  const [reading, setReading] = useState(false)
  useEffect(() => { if (plan) endBreadcrumb() }, [plan])
  const [phase, setPhase] = useState<Phase>(null)
  /* WHERE A PREVIOUS VISIT DIED (importBreadcrumb.ts): left behind only by a crashed tab. */
  const [lastCrash, setLastCrash] = useState<ImportBreadcrumb | null>(() => lastUnfinished())
  useEffect(() => {
    if (phase) recordStep(phase.total > 0 ? `${phase.step} (${phase.done} of ${phase.total})` : phase.step)
  }, [phase])
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [wipe, setWipe] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  /*
   * THE WIPE IS BEHIND A LINK NOW, AND IT COUNTS WHAT IT WOULD TAKE.
   *
   * THE FIRM: "The 'Delete everything first' tickbox sits next to a normal import. One wrong tick
   * wipes every client, lead, deal, contact, task, activity and account. Move it behind a 'Start
   * over' link, say exactly what will be deleted ('1 client and 8 accounts')."
   *
   * Both halves matter. A tickbox beside the ordinary button is one slip away from the worst thing
   * this screen can do, and a list of table names reads identically on an empty database and on a
   * live one -- so it says the same the day it costs nothing and the day it costs the firm its book.
   */
  const [startOver, setStartOver] = useState(false)
  const [toll, setToll] = useState<WipeToll | null>(null)
  /*
   * THE STOP BUTTON (the handoff: "There is no Stop button on the import, though the code has an
   * `abort` flag nothing sets"). A stop is honoured BETWEEN chunks of 500, never mid-request, and
   * a stopped run goes down exactly the road a failed one does -- `discard_import_batch` -- because
   * half a book is half a book whoever decided it. It is NOT offered while the wipe runs: a wipe
   * stopped part-way leaves a book that is neither the old one nor empty, which is the one state
   * worse than either. `stoppable` is what the button reads; `abort` is what the loop reads.
   */
  const abort = useRef(false)
  const [stoppable, setStoppable] = useState(false)
  /* No reload and no closing the tab while the book is being read or written (holdPage.ts). */
  useHoldPageWhileBusy(reading || phase !== null)
  const [stopping, setStopping] = useState(false)

  const isAdmin = currentUser?.role === 'Administrator'

  /* COUNTED WHEN THE LINK IS OPENED, not on every render: four head counts, and nobody pays for
     them unless they are about to be shown the thing they describe. */
  useEffect(() => {
    if (!startOver || toll) return
    let cancelled = false
    void countWhatAWipeWouldDelete(supabase).then((t) => { if (!cancelled) setToll(t) })
    return () => { cancelled = true }
  }, [startOver, toll])
  // The register is optional: without it the clients come from the configuration in the repo,
  // which is how this worked before the register existed.
  const haveAccounts = SOURCES.filter((s) => s.required).every((s) => files[s.key])
  /*
   * THE CLIENT REGISTER CAN BE READ ON ITS OWN.
   *
   * THE FIRM, AFTER THE FIRST TEST IMPORT: "The client register can't be imported on its own.
   * 'Read the exports' stays disabled until the four account files are chosen. Add a client-only
   * import using the same register reader, so clients can be loaded before any handover."
   *
   * Which is the order the work actually happens in: a client is signed, the mandate is filed, and
   * the first handover arrives weeks later. Requiring four account exports to load one client meant
   * the client could not exist until it had a book, so a liaison had nothing to attach a mandate or
   * a contact to.
   *
   * THE SAME READER, NOT A SECOND ONE. `buildImportPlan` with no account rows produces a plan of
   * companies and nothing else -- `buildFromRegister` is the same function either way, so a client
   * loaded alone and a client loaded with its book are built identically.
   */
  const clientsOnly = !haveAccounts && !!files.clients
  const ready = haveAccounts || clientsOnly

  const breadcrumbFiles = useCallback(() => SOURCES.flatMap((src) => {
    const f = files[src.key]
    return f ? [{ box: src.label, name: f.name, mb: Math.round(f.size / 1e5) / 10 }] : []
  }), [files])

  const readPlan = useCallback(async () => {
    setError(null); setDone(null); setPlan(null); setOpenings(null); setReading(true)
    forgetUnfinished(); setLastCrash(null)
    beginBreadcrumb(breadcrumbFiles(), only)
    let gotPlan = false
    try {
      /*
       * OFF THE PAGE (S24 · Raptor H22; the firm, 4 Dec: "Why do i keep getting page unresponsive with import").
       * Reading the big exports and building the plan run in a background worker, so the page keeps drawing
       * and Chrome stops offering to kill it (importPlan.worker.ts). Workbooks go too, streamed without a DOM
       * (xlsxStream.ts); only an old .xls is "read" here, to be refused with its message.
       */
      const parsed: Record<string, CsvRow[]> = {}
      const toWorker: { key: string; label: string; file: File }[] = []
      for (const s of SOURCES) {
        const file = files[s.key]
        if (!file) continue
        if (!readsOnPage(file)) { toWorker.push({ key: s.key, label: s.label, file }); continue }
        setPhase({ step: `Reading ${s.label}`, done: 0, total: 0 })
        await new Promise((r) => setTimeout(r, 0))
        parsed[s.key] = await readTable(file)
      }
      setPhase({ step: 'Reading the clients already in Raptor', done: 0, total: 0 })
      /* THE CLIENTS ALREADY HERE (Raptor H22): "add the clients on raptor first and then import the accounts" --
         a client set up by hand gets its accounts, rather than a second copy of itself. See existingClients. */
      const { data: existing, error: existingError } = await supabase.from('companies')
        .select('id, name, code, parent_company_id, commission_bands, commission_bands_source, commission_rate')
      if (existingError) throw new Error(`Reading the clients already in Raptor failed: ${existingError.message}`)
      const answer = await planInBackground({
        clock: firmClockState(),
        now: clockNow(),
        files: toWorker,
        parsed,
        options: {
          ownerId, only: only.trim() || undefined, settledThrough, cleanBreak,
          /* Every user, active or not: an inactive match is flagged rather than treated as unknown. */
          clerks: users.map((u) => ({ id: u.id, name: u.name, active: u.status === 'Active', role: u.role })),
          existingClients: (existing ?? []) as ExistingClient[],
        },
      }, (step) => setPhase({ step, done: 0, total: 0 }))
      setPlan(answer.plan)
      if (answer.openings) setOpenings(answer.openings)
      gotPlan = true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setReading(false); setPhase(null)
      /* The review is drawn next, and a big plan is a big screen: it stays recorded until it has drawn (below). */
      if (gotPlan) recordStep('Drawing the review of what would change'); else endBreadcrumb()
    }
  }, [files, ownerId, only, settledThrough, cleanBreak, users, breadcrumbFiles])

  const runImport = useCallback(async () => {
    if (!plan) return
    setError(null); setDone(null); abort.current = false; setStopping(false)
    const STOPPED = 'You stopped the import.'
    const rows = planRows(plan)
    const totalRows = IMPORT_TABLES.reduce((t, k) => t + rows[k].length, 0)
    /* S20 review: receipts are trust money, so the database takes them only from an Administrator with
       the trust account (account_payments_insert), and taking an import back out needs the same.
       Said here, before anything is written, rather than as a refused insert half-way through. */
    if (rows.account_payments.length > 0 && !canViewFinance(currentUser)) {
      setError('This import carries receipts, and only an Administrator with the trust account can bring '
        + 'receipts in. Ask one to run it, or have the trust account ticked for you. Nothing was changed.')
      return
    }
    try {
      /*
       * Before deleting anything, prove the destination can actually receive the import. A
       * database without the collections tables is one the migration never reached — half-wiping
       * it and then failing on the first insert leaves a mess that looks like data loss, because
       * it is. The read is cheap and the alternative is unrecoverable by the person clicking.
       */
      setStoppable(true)
      forgetUnfinished(); setLastCrash(null)
      beginBreadcrumb(breadcrumbFiles(), only)
      setPhase({ step: 'Checking the database is ready', done: 0, total: 0 })
      for (const table of IMPORT_TABLES) {
        const { error: e } = await supabase.from(table).select('id').limit(1)
        if (e) {
          throw new Error(
            `This database is missing "${table}" (${e.message}). It has not had the collections `
            + `migration applied, so nothing has been changed. Check you are pointed at the right `
            + `database — this app is connected to ${DATABASE_HOST}.`,
          )
        }
      }

      if (abort.current) throw new Error(`${STOPPED} Nothing was changed.`)
      /* A START OVER DELETES EVERY CLIENT, the ones this import was going to put accounts on included -- so the two
         cannot be asked for together. Said before anything is written. */
      if (wipe && plan.joinedClients.length > 0) {
        throw new Error(`This import puts accounts on ${plan.joinedClients.length} ${plan.joinedClients.length === 1 ? 'client' : 'clients'} `
          + `already in Raptor (${plan.joinedClients.map((j) => j.name).join(', ')}), and starting over would delete `
          + `${plan.joinedClients.length === 1 ? 'it' : 'them'} first. Untick "Start over", or clear Staging and set the clients up again. Nothing was changed.`)
      }
      /*
       * THE RUN IS RECORDED BEFORE ANYTHING ELSE IS WRITTEN (swordfish_import_runs): the cut-over, the
       * choice, and the receipts each way, under the same id every client, batch and account is
       * stamped with. Before the wipe and before the first row, so a run that dies half-way -- even
       * one whose take-back also fails -- still says which line it drew. A record that cannot be
       * written stops the import here, with nothing changed: an import whose cut-over nobody can read
       * back later is the thing this record exists to prevent.
       */
      const batch = crypto.randomUUID()
      {
        const { error: e } = await supabase.from('swordfish_import_runs').insert(importRunRecord(plan, batch, wipe))
        if (e) {
          throw new Error(`Recording this import run (its cut-over and receipts) failed: ${e.message}. `
            + 'Nothing was changed.')
        }
      }
      if (wipe) {
        setStoppable(false)
        for (const [i, table] of WIPE_TABLES.entries()) {
          setPhase({ step: `Clearing ${table.replace(/_/g, ' ')}`, done: i, total: WIPE_TABLES.length })
          // PostgREST requires a filter before it will delete in bulk; this one matches every row.
          const { error: e } = await supabase.from(table).delete().not('id', 'is', null)
          if (e) throw new Error(`Clearing ${table}: ${e.message}`)
        }
        setStoppable(true)
      }
      /*
       * ALL OR NOTHING, keyed on this run (prompt 8). The firm's test import died part-way and left
       * 7 clients, 20 accounts, 90 payments and 2 202 fees behind with no interest -- "a half-imported
       * book is worse than none". One transaction cannot carry the real book (tens of thousands of
       * rows, past what one request may hold), so every client, batch and account this run writes
       * carries its id, and on ANY failure -- an insert refused, a network that dropped -- the run is taken
       * back out by `discard_import_batch`, everything else going with its account by cascade.
       */
      /* THE PREFIX ON A JOINED CLIENT THAT HAD NO CODE, before any account is written: the case number trigger
         reads it to keep each account's Swordfish reference as ours. Only where the code is still empty. */
      for (const c of plan.clientCodes) {
        const { error: e } = await supabase.from('companies').update({ code: c.code }).eq('id', c.id).is('code', null)
        if (e) throw new Error(`Giving a client its code (${c.code}) failed: ${e.message}. Nothing was written.`)
      }
      const STAMPED = new Set<string>(['companies', 'handovers', 'debtor_accounts'])
      let written = 0
      try {
        for (const table of IMPORT_TABLES) {
          const all = STAMPED.has(table)
            ? rows[table].map((r) => ({ ...r, import_batch_id: batch }))
            : rows[table]
          /* IN PARTS THAT SURVIVE A SLOW OR DROPPED REQUEST (importWrite.ts). An account runs eleven triggers as it
             is written, so its parts are smaller than a fee's. */
          const before = written
          try {
            await writeInParts((part) => supabase.from(table).insert(part), all as Record<string, unknown>[], {
              size: table === 'debtor_accounts' ? 200 : 500,
              stopped: () => abort.current,
              onProgress: (n) => {
                written = before + n
                setPhase({ step: `Writing ${table.replace(/_/g, ' ')}`, done: written, total: totalRows })
              },
            })
          } catch (e) {
            if (e instanceof WriteStopped) throw new Error(STOPPED)
            if (e instanceof WriteFailed) throw new Error(explain(table, e.at, e.message))
            throw e
          }
        }
      } catch (failure) {
        const why = failure instanceof Error ? failure.message : String(failure)
        /* Nothing written yet is nothing to take back -- and saying "taken back out" over a run
           that never wrote a row would be a claim about the book that is not true. */
        if (written === 0) throw new Error(`${why} Nothing was written.`)
        setStoppable(false)
        setPhase({ step: 'Taking this import back out', done: 0, total: 0 })
        /* IN PARTS (discard_import_batch_part): one statement taking a whole book out cannot be promised inside the
           database's 8 seconds, and when it could not, half an import stayed behind (the firm, 4 Dec). */
        let undone: { accounts: number; clients: number } | null = null
        let undoError: { message: string } | null = null
        try {
          undone = await discardInParts(
            (limit) => supabase.rpc('discard_import_batch_part', { p_batch: batch, p_limit: limit }),
            (gone, remaining) => setPhase({ step: 'Taking this import back out', done: gone, total: gone + remaining }))
        } catch (e) {
          undoError = { message: e instanceof Error ? e.message : String(e) }
        }
        if (undoError) {
          /* THE ONE CASE WORTH SHOUTING ABOUT: half a book is in the database. Say exactly how to
             finish the job, with the id that does it. */
          throw new Error(`${why} Taking the partial import back out ALSO failed (${undoError.message}). `
            + `Half of this import is still in the database. An administrator can remove it with `
            + `discard_import_batch('${batch}').`)
        }
        const n = undone
        throw new Error(`${why} Everything this run had written has been taken back out `
          + `(${n?.accounts ?? 0} accounts, ${n?.clients ?? 0} clients), so the book is `
          + `${wipe ? 'empty, as the wipe left it' : 'as it was before you pressed Import'}.`)
      }
      /* Finished: said on the record. Not fatal if it fails -- the rows are in, and a record with no
         completed_at reads as "never finished", which is the cautious reading, not a wrong one. */
      const { error: finishError } = await supabase.from('swordfish_import_runs')
        .update({ completed_at: clockNow().toISOString() }).eq('id', batch)
      /*
       * AND THE OPENING POSITIONS, NOW, WHILE NOTHING CAN HAVE BEEN APPROVED ON THESE ACCOUNTS (3 Dec). An opening
       * cannot be set once Raptor has split a payment on the account, so the import is the one moment it is
       * certain to be possible. As at the day Swordfish was settled through: that is the last day a payment is
       * Swordfish's, and the report's sums are held against exactly those payments.
       *
       * IT DOES NOT UNDO THE IMPORT. The accounts are in and right; an opening that could not be set is said, and
       * is set from Trust settings with the same report.
       */
      let openingNote = ''
      if (openings && openings.report.accounts.length > 0) {
        setStoppable(false)
        setPhase({ step: 'Setting opening positions', done: 0, total: openings.report.accounts.length })
        try {
          /* Never a day that has not happened: the database refuses one, and on staging the clock can stand before
             the cut-over. */
          const today = firmToday()
          const asAt = settledThrough > today ? today : settledThrough
          const candidates = await fetchOpeningCandidates(openings.report.accounts.map((a) => a.reference), asAt)
          const planned = planOpenings(openings.report, candidates)
          const send = openingPayload(planned)
          const result = await applyOpenings(send, asAt,
            (n) => setPhase({ step: 'Setting opening positions', done: n, total: send.length }))
          const opened = result.filter((o) => o.outcome === 'opened').length
          const heldBack = planned.filter((p) => p.state !== 'open' && p.state !== 'again' && p.state !== 'nothing').length
            + (result.length - opened)
          openingNote = ` ${openingResultLine(opened, heldBack)}`
        } catch (e) {
          openingNote = ` The opening positions were NOT set (${e instanceof Error ? e.message : String(e)}). `
            + 'The accounts are imported; set them from Trust settings → Opening positions from Swordfish before any payment on them is approved.'
        }
      }
      /* The clients just written, so the panel below can offer the ones needing a liaison (S11). */
      void refreshSyncedData()
      const r = plan.receipts
      setDone(`Imported ${totalRows.toLocaleString('en-ZA')} rows. `
        + `${receiptSplitLine(r)}${openingNote} `
        + (finishError
          ? `The run is recorded, but marking it finished failed (${finishError.message}).`
          : 'Recorded with this import, with the cut-over and these figures.'))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setPhase(null); setStoppable(false); setStopping(false); endBreadcrumb()
    }
  }, [plan, wipe, refreshSyncedData, currentUser, openings, settledThrough, breadcrumbFiles, only])

  /*
   * TWO TABS, NOT TWO HEADINGS, at the firm's correction -- drawn on the screenshot as a pair of
   * boxes side by side over the first heading.
   *
   * The headings were the right split and the wrong shape: stacked, the sales half sits above the
   * collections half and is read as step one of it, which is the exact confusion the headings
   * were added to end. A person doing an import is on ONE side of the business that morning, and
   * the other side's cards are noise they have to scroll past.
   *
   * COLLECTIONS FIRST, because it is where the work is: the book is hundreds of thousands of
   * accounts and the leads workbook is a few hundred rows once a month.
   */
  const [side, setSide] = useState<'collections' | 'sales'>('collections')

  if (!isAdmin) {
    return (
      <Card>
        <CardHeader title="Data Import" />
        <p className="text-sm text-slate-500">
          Only an Administrator can import the book. Ask one to run this.
        </p>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/*
        TWO SIDES, TWO SECTIONS, at the firm's instruction: "on a client level ... that'll go with
        the collections. And then on the lead side, that's something different. Split them."

        They were one flat list of six file pickers, and the list did not say which half of the
        business any of them belonged to -- so the leads workbook sat above the book migration as
        though they were steps in one procedure. They are not related at all: one brings a sales
        pipeline in, the other brings a quarter of a million debtor accounts across.
      */}
      {/* ABOVE BOTH SIDES (Stephan, 4 Dec): whoever loads a book or a lead list meets the switch first. */}
      <SendingPauseCard />

      {lastCrash && <LastCrashCard crumb={lastCrash} onDismiss={() => { forgetUnfinished(); setLastCrash(null) }} />}

      <Sides side={side} onPick={setSide} />

      {side === 'sales' && <LeadsImportCard />}

      {/* A fragment: the migration is a card, its progress is a card and its plan is a third, and
          all three belong to this side. */}
      {/*
        THE HANDOVER IMPORT IS FIRST, at the firm's instruction: "on the very, very, very top I
        need an import file in the data import. So a new handover import. Then bring the book
        across from Swordfish, and then refresh the details of existing stuff."

        Which is also the order of how often each is used: a handover arrives every week, the
        Swordfish migration happens once, and the refresh is for a client who sends a corrected
        contact list.
      */}
      {side === 'collections' && (
      <>
      <HandoverImportCard forCompanyId={forCompanyId} />

      <Card>
        <CardHeader
          title="Bring the book across from Swordfish"
          subtitle="Once, at the start. Reading the exports shows what would change and writes nothing — importing is a separate step."
        />

        <div className="flex items-center gap-2 mb-4 px-3 py-2 rounded-lg bg-slate-50 text-sm">
          <Database size={15} className="text-slate-400 shrink-0" />
          <span className="text-slate-600">
            Connected to <span className="font-mono font-medium text-slate-800">{DATABASE_HOST}</span>
          </span>
        </div>

        <div className="space-y-3">
          {SOURCES.map((s) => (
            <FilePicker
              key={s.key}
              label={s.label}
              badge={s.required ? undefined : 'Recommended'}
              hint={s.hint}
              file={files[s.key]}
              onPick={(f) => { setFiles((prev) => ({ ...prev, [s.key]: f })); setPlan(null) }}
            />
          ))}
        </div>

        <div className="grid sm:grid-cols-2 gap-4 mt-5">
          {/*
            NOT CLIENT ALLOCATION, and the old label said it was.
            THE FIRM: "if I import a client, the client allocation doesn't work here."

            They are right, and the label was the lie. The Swordfish register creates around three
            hundred client records in one go, and companies.account_owner_id is NOT NULL-able in
            practice -- something has to be written. So this is the name every one of those records
            STARTS under, so that none of them arrives ownerless; who actually looks after a client
            is a decision the firm makes one client at a time, on the client, afterwards.

            The control the firm actually wants -- "you can choose which client does the handover
            batch fall on" -- belongs to a different import, of one batch onto one existing client,
            and a picker of PEOPLE could never have been it. That import does not exist yet.
          */}
          <label className="block">
            <span className="block text-xs font-medium text-slate-500 mb-1">
              Clients with no liaison on staff start under
            </span>
            <select className={inputClass} value={ownerId} onChange={(e) => { setOwnerId(e.target.value); setPlan(null) }}>
              {users.filter((u) => u.status === 'Active').map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
            <span className="block text-[11px] text-slate-400 mt-1">
              A client goes to the liaison the register names, where she is on staff. The rest
              start under this person and are marked &ldquo;Needs a liaison&rdquo;: assign one on the
              client&rsquo;s page (no welcome is sent &mdash; they are existing clients).
            </span>
          </label>
          {/*
            THE DATE SITS BESIDE THE OTHER TWO ANSWERS THE IMPORT NEEDS, not behind an "advanced"
            fold: it is not a tuning knob, it is the question "what has Swordfish already paid your
            clients?", and the firm has to answer it every time.
          */}
          <div className="block">
            <div className="flex gap-1 mb-1" role="radiogroup" aria-label="Where Raptor's money starts">
              {([[true, 'Clean break'], [false, 'Swordfish has paid up to']] as const).map(([v, label]) => (
                <button key={label} type="button" role="radio" aria-checked={cleanBreak === v}
                  className={clsx('text-[11px] px-2 py-0.5 rounded-full border',
                    cleanBreak === v ? 'bg-navy-900 text-white border-navy-900' : 'text-slate-500 border-slate-200')}
                  onClick={() => {
                    setCleanBreak(v)
                    setSettledThrough(v ? SWORDFISH_CUTOVER : settledThroughDefault(clockToday()))
                    setPlan(null)
                  }}>
                  {label}
                </button>
              ))}
            </div>
            <span className="block text-xs font-medium text-slate-500 mb-1">
              {cleanBreak ? 'Cut-over: Swordfish\u2019s up to and including' : 'Swordfish has paid clients over up to and including'}
            </span>
            <input
              type="date"
              aria-label={cleanBreak ? 'Cut-over date' : 'Swordfish has paid clients over up to and including'}
              className={inputClass}
              value={settledThrough}
              onChange={(e) => { setSettledThrough(e.target.value); setPlan(null) }}
            />
            {/*
              BOTH CHOICES SAID, ONE SENTENCE EACH, whichever is picked: the difference between them is
              a month of receipts paid over twice or never, and it should not take a click to find out.
            */}
            <ul className="text-[11px] text-slate-500 mt-1.5 space-y-1" data-testid="cutover-choices">
              <li className={clsx(cleanBreak && 'text-slate-700')}>
                <strong>Clean break</strong> (the firm&rsquo;s go-live decision): every receipt up to and including
                the cut-over is Swordfish&rsquo;s to pay over, so it lowers the debtor&rsquo;s balance but Raptor never
                splits it into trust or pays it over.
              </li>
              <li className={clsx(!cleanBreak && 'text-slate-700')}>
                <strong>Swordfish has paid up to</strong>: only receipts up to the last day Swordfish paid clients
                over are history, and everything after it &mdash; including money Swordfish has received but not yet
                paid over &mdash; comes into Raptor to approve, split and pay over.
              </li>
            </ul>
            <span className="block text-[11px] text-slate-400 mt-1">
              {cleanBreak
                ? <>Go-live cut-over: 10 December 2026. For the parallel run, set it to 10 October.</>
                : <>Raptor cannot work this out &mdash; set it to the last day the old system actually remitted.</>}
            </span>
          </div>
          <label className="block">
            <span className="block text-xs font-medium text-slate-500 mb-1">Only these clients (optional)</span>
            <input
              className={inputClass}
              value={only}
              placeholder="e.g. Agri Saad, Rinda Roo"
              onChange={(e) => { setOnly(e.target.value); setPlan(null) }}
            />
            <span className="block text-[11px] text-slate-400 mt-1">
              A trial run on real data. Several clients: separate them with commas. Only their lines are kept
              from the big exports, so a few clients read quickly even from a very large file. Leave empty to import
              the whole book.
            </span>
          </label>
        </div>

        <button
          className="btn-primary mt-5 inline-flex items-center gap-2"
          disabled={!ready || reading || !!phase}
          onClick={readPlan}
        >
          {reading ? <Loader2 size={15} className="animate-spin" /> : <FileUp size={15} />}
          {reading ? 'Reading…' : clientsOnly ? 'Read the client register' : 'Read the exports'}
        </button>
        {/*
          WHAT THIS READ WILL ACTUALLY DO, said before it is pressed rather than discovered after.
          The register alone loads clients and no book, which is the normal order of things: a
          client is signed and the first handover arrives weeks later.
        */}
        {clientsOnly && (
          <p className="text-xs text-slate-500 mt-2">
            The client register on its own: this loads the <strong>clients</strong> and their
            commission scales, and no accounts. Add the four account exports to bring a book across
            as well.
          </p>
        )}
        {!ready && (
          <p className="text-xs text-slate-400 mt-2">
            Choose the client register to load clients on their own, or all four account exports to
            bring a book across — balances cannot be checked without them. Without the client
            register the clients are worked out from their names instead, which is a guess where the
            register is a record. Without Debtors Per Client there are no phone numbers, no email
            addresses and no main comments: the book imports, but nobody can be phoned.
          </p>
        )}
      </Card>

      {phase && (
        <Card>
          <div className="flex items-center gap-3">
            <Loader2 size={16} className="animate-spin text-brand-600 shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm text-slate-700">{phase.step}</p>
              {phase.total > 0 && (
                <>
                  <div className="h-1.5 bg-slate-100 rounded-full mt-2 overflow-hidden">
                    <div className="h-full bg-brand-500 rounded-full transition-[width]" style={{ width: `${(100 * phase.done) / phase.total}%` }} />
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                    {phase.done.toLocaleString('en-ZA')} of {phase.total.toLocaleString('en-ZA')}
                  </p>
                </>
              )}
            </div>
            {stoppable && (
              <button
                type="button"
                disabled={stopping}
                onClick={() => { abort.current = true; setStopping(true) }}
                className="shrink-0 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                {stopping ? 'Stopping…' : 'Stop'}
              </button>
            )}
          </div>
          {stopping && (
            <p className="text-xs text-slate-500 mt-2">
              Stopping after this batch of rows. Everything this import has written will be taken back out.
            </p>
          )}
        </Card>
      )}

      {error && (
        <Card className="border-rose-200 bg-rose-50/50">
          <div className="flex gap-3">
            <AlertTriangle size={16} className="text-rose-500 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-rose-800">The import stopped</p>
              <p className="text-sm text-rose-700 mt-1">{error}</p>
            </div>
          </div>
        </Card>
      )}

      {plan && openings && !done && (
        <Card>
          <p className="text-sm text-slate-600" data-testid="import-openings">{openingPreviewLine(openings)}</p>
        </Card>
      )}

      {done && (
        <Card className="border-emerald-200 bg-emerald-50/50">
          <div className="flex gap-3">
            <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm text-emerald-800">{done}</p>
              {/* The app is holding the book it loaded before the import — after a wipe that is
                  every record it knows about. Reloading is the honest way to show the new one. */}
              <button className="text-sm font-medium text-emerald-700 underline mt-1" onClick={() => window.location.reload()}>
                Reload to see it
              </button>
            </div>
          </div>
        </Card>
      )}
      {/*
        AND THE CLIENTS IT LEFT WITHOUT A LIAISON, RIGHT HERE (S11). The firm: "we can do it in the
        import ... if there's someone that hasn't been assigned, we should be able to mark it as
        dormant as well." The same panel the Clients list draws: assign them in bulk, or mark them
        dormant. It draws nothing when nobody is waiting.
      */}
      {done && <NeedsLiaisonPanel />}

      {!plan && <EarlierImports refreshKey={done} />}

      {plan && <PlanReview plan={plan} />}

      {plan && !done && (
        <Card>
          <CardHeader title="Write it" subtitle="Nothing above has touched the database yet." />
          <p className="text-sm text-slate-600">
            This ADDS to whatever is already there. Nothing is removed.
          </p>

          {startOver && (
            <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50/50 p-4">
              <div className="flex items-start gap-2.5">
                <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-rose-800">
                    Start over: delete what is in Raptor first
                  </p>
                  {/*
                    THE REAL NUMBERS, OR NOTHING. A count that failed to come back reads as -1 and
                    the wipe is not offered at all: zero would read as "nothing to lose", which is
                    the one thing this must never say wrongly.
                  */}
                  {toll === null && <p className="text-[13px] text-slate-500 mt-1">Counting what is there…</p>}
                  {toll !== null && tollIsUnknown(toll) && (
                    <p className="text-[13px] text-rose-700 mt-1">
                      Raptor could not count what is in the database, so this is not offered. Try again.
                    </p>
                  )}
                  {toll !== null && !tollIsUnknown(toll) && (
                    <>
                      <p className="text-[13px] text-rose-800 mt-1">
                        This deletes <span className="font-semibold">{wipeTollLine(toll)}</span>,
                        with every payment, fee, note, diary entry and document on them,
                        on <span className="font-mono font-medium">{DATABASE_HOST}</span>.
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        People, teams and targets are kept. Nothing else is.
                      </p>
                      <label className="flex items-start gap-2.5 text-sm text-slate-700 mt-3">
                        <input type="checkbox" className="mt-0.5" checked={wipe}
                          onChange={(e) => { setWipe(e.target.checked); setConfirmText('') }} />
                        <span>Yes, delete it and import from scratch</span>
                      </label>
                      {wipe && (
                        <div className="mt-3 pl-6">
                          <p className="text-xs text-slate-500 mb-1.5">
                            Type <span className="font-mono font-semibold text-slate-700">delete everything</span> to confirm.
                          </p>
                          <input className={`${inputClass} max-w-xs`} value={confirmText}
                            onChange={(e) => setConfirmText(e.target.value)} />
                        </div>
                      )}
                    </>
                  )}
                  <button type="button"
                    onClick={() => { setStartOver(false); setWipe(false); setConfirmText('') }}
                    className="mt-3 text-[13px] font-medium text-slate-500 underline hover:text-slate-700">
                    Never mind
                  </button>
                </div>
              </div>
            </div>
          )}

          {/*
            THE ONE BUTTON THIS WHOLE SCREEN EXISTS FOR, and it now looks it: the firm circled it
            ("Make the import more prominent") because it drew as plain text against the Start
            over link. Large, gold, on its own line -- and the destructive link moved BELOW it, in
            the quiet weight, so the two can no longer be read as one control or hit by one tap.
          */}
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button
              className="btn-primary gap-2 px-6 py-3 text-base shadow-sm"
              disabled={!!phase || (wipe && confirmText.trim().toLowerCase() !== 'delete everything')}
              onClick={runImport}
            >
              <Upload size={18} />
              {plan.debtorAccounts.length === 0
                ? `Import ${plan.companies.length.toLocaleString('en-ZA')} ${plan.companies.length === 1 ? 'client' : 'clients'}`
                : `Import ${plan.debtorAccounts.length.toLocaleString('en-ZA')} ${plan.debtorAccounts.length === 1 ? 'account' : 'accounts'}`}
            </button>
          </div>

          {/* THE DESTRUCTIVE PATH IS A LINK, NOT A TICKBOX BESIDE THE ORDINARY BUTTON -- and it sits
              under the button, never beside it. Opening it is a deliberate act; the counts are
              fetched only once somebody has. */}
          {!startOver && (
            <button type="button" onClick={() => setStartOver(true)}
              className="mt-4 block text-[13px] font-medium text-slate-400 underline hover:text-rose-700">
              Start over instead
            </button>
          )}
        </Card>
      )}
      </>
      )}

      {/*
        BELOW THE MIGRATION, NOT ABOVE IT, and that is the whole answer to the firm's question:
        "you have here the debtors per client report, which is in two places. Please clarify that."

        It is the same export doing two different jobs. Up there it is one of six files that BUILD
        the book, read once at the migration. Down here it is that one file on its own, applied to
        accounts the book already has -- which is what happens every month afterwards. Sitting
        above the migration it read as a duplicate of a step; sitting below it, in order, it reads
        as what comes next. The card says so itself now rather than leaving it to the order.
      */}
      {side === 'collections' && <DebtorDetailsCard />}
    </div>
  )
}

/**
 * Which side of the business is being imported.
 *
 * THE FIRM DREW THIS: two boxes side by side, "Collections | Sales", over a pair of stacked
 * headings. Stacked, the sales half sat above the collections half and read as step one of it --
 * which is what the headings were added to stop, so they were the right split in the wrong shape.
 *
 * Built to look like the library's tabs rather than to a new pattern: these are the same thing
 * doing the same job two screens apart, and a person should not have to learn it twice.
 */
function Sides({ side, onPick }: {
  side: 'collections' | 'sales'
  onPick: (s: 'collections' | 'sales') => void
}) {
  const tabs: [typeof side, string, string][] = [
    ['collections', 'Collections', 'The book. The first import brings it across from Swordfish; everything after that updates accounts already in it.'],
    ['sales', 'Sales', 'Leads, and the people behind them. Nothing here touches the book.'],
  ]
  return (
    <Card>
      <div className="flex gap-5 border-b border-slate-100 -mt-1">
        {tabs.map(([key, label]) => (
          <button key={key} type="button" onClick={() => onPick(key)}
            className={`py-2.5 text-sm border-b-2 -mb-px transition-colors ${
              side === key
                ? 'border-gold-400 font-medium text-navy-950'
                : 'border-transparent text-slate-400 hover:text-slate-600'
            }`}>
            {label}
          </button>
        ))}
      </div>
      {/* The blurb belongs to the tab you are on, so the sentence describing the other side is
          not sitting on the screen contradicting it. */}
      <p className="text-xs text-slate-400 mt-3">{tabs.find(([k]) => k === side)?.[2]}</p>
    </Card>
  )
}


/**
 * Updating debtor details on their own.
 *
 * Separate from the import above, and deliberately so: that one clears the ledgers and rebuilds
 * them, which needs every export and destroys what is there. This one adds phone numbers, email
 * addresses, comments and promises to accounts already in the book. It deletes nothing except
 * what a previous run of itself wrote, so it can be run whenever a fresh export arrives.
 */
function DebtorDetailsCard() {
  const [file, setFile] = useState<File | undefined>()
  const [plan, setPlan] = useState<EnrichPlan | null>(null)
  const [phase, setPhase] = useState<Phase>(null)
  const [reading, setReading] = useState(false)
  useHoldPageWhileBusy(reading || phase !== null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const read = useCallback(async () => {
    if (!file) return
    setError(null); setDone(null); setPlan(null); setReading(true)
    try {
      setPhase({ step: 'Reading the export', done: 0, total: 0 })
      const rows = await readTable(file)
      setPhase({ step: 'Matching against the book', done: 0, total: 0 })
      const accounts = await fetchAccountRefs()
      if (accounts.length === 0) {
        throw new Error(
          'There are no accounts in this database yet, so there is nothing to add details to. '
          + 'Run the full import first.',
        )
      }
      setPlan(planEnrichment(rows, accounts))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setReading(false); setPhase(null)
    }
  }, [file])

  const apply = useCallback(async () => {
    if (!plan) return
    setError(null); setDone(null)
    try {
      const r = await applyEnrichment(plan, setPhase)
      setDone(
        `Updated ${r.accounts.toLocaleString('en-ZA')} accounts: `
        + `${r.contacts.toLocaleString('en-ZA')} contact details, `
        + `${r.promises.toLocaleString('en-ZA')} promises, `
        + `${r.notes.toLocaleString('en-ZA')} comments.`,
      )
      setPlan(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setPhase(null)
    }
  }, [plan])

  return (
    <Card>
      <CardHeader
        title="Refresh debtor details from a new export"
        subtitle="The same Debtors Per Client file as above, on its own, applied to accounts the book already has. Nothing is cleared. This is the one to run every month."
      />

      <FilePicker
        label="Debtors Per Client"
        hint="Phone numbers, email addresses, the main comment, promises to pay."
        file={file}
        onPick={(f) => { setFile(f); setPlan(null); setDone(null); setError(null) }}
      />

      <div className="flex flex-wrap items-center gap-3 mt-4">
        <button
          onClick={read}
          disabled={!file || reading || !!phase}
          className="inline-flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-lg bg-brand-600 text-white disabled:opacity-40"
        >
          {reading ? <Loader2 size={15} className="animate-spin" /> : <FileUp size={15} />}
          {reading ? 'Reading…' : 'Read the file'}
        </button>
        {plan && (
          <button
            onClick={apply}
            disabled={!!phase || plan.matched === 0}
            className="inline-flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-lg bg-gold-400 text-navy-950 border border-gold-500 disabled:opacity-40"
          >
            <Check size={15} />
            Apply to {plan.matched.toLocaleString('en-ZA')} accounts
          </button>
        )}
      </div>

      {phase && (
        <p className="text-sm text-slate-500 mt-3">
          {phase.step}
          {phase.total > 0 && <> — {phase.done.toLocaleString('en-ZA')} of {phase.total.toLocaleString('en-ZA')}</>}
        </p>
      )}
      {error && <p className="text-sm text-negative-700 mt-3">{error}</p>}
      {done && <p className="text-sm text-positive-700 mt-3">{done}</p>}

      {plan && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { label: 'Accounts matched', value: plan.matched, note: plan.untouched ? `${plan.untouched} left alone` : 'the whole book' },
              { label: 'Contact details', value: plan.contacts.length, note: `${plan.stats.mobiles} mobile · ${plan.stats.emails} email` },
              { label: 'Promises to pay', value: plan.promises.length, note: 'open or broken' },
              { label: 'Comments', value: plan.notes.length, note: 'last and sub-status' },
            ].map((c) => (
              <div key={c.label} className="rounded-lg bg-slate-50 px-3 py-2.5">
                <p className="text-[11px] uppercase tracking-wide text-slate-400">{c.label}</p>
                <p className="text-lg font-semibold text-slate-800 tabular-nums">{c.value.toLocaleString('en-ZA')}</p>
                <p className="text-[11px] text-slate-500">{c.note}</p>
              </div>
            ))}
          </div>

          {/* Said before the button is pressed, not discovered after. */}
          <p className="text-xs text-slate-500">
            Running this replaces the contact details, promises and comments a previous run of this
            same file wrote. Anything typed in by hand on an account is left exactly as it is.
          </p>

          {plan.problems.map((p) => (
            <p key={p} className="text-xs text-negative-700 flex gap-2">
              <AlertTriangle size={13} className="shrink-0 mt-0.5" /> {p}
            </p>
          ))}
          {plan.remarks.map((n) => <p key={n} className="text-xs text-slate-400">{n}</p>)}
        </div>
      )}
    </Card>
  )
}

function FilePicker({ label, hint, badge, file, onPick }: {
  label: string; hint: string; badge?: string; file?: File; onPick: (f: File) => void
}) {
  return (
    <label className="flex items-center gap-3 p-3 rounded-lg border border-slate-200 hover:border-brand-300 cursor-pointer">
      <input
        type="file"
        accept=".csv,.zip,.xlsx,.xlsm,text/csv,application/zip"
        className="sr-only"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f) }}
      />
      <span className={`shrink-0 w-8 h-8 rounded-lg grid place-items-center ${file ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-400'}`}>
        {file ? <CheckCircle2 size={16} /> : <FileUp size={16} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-slate-700">
          {label}
          {badge && (
            <span className="ml-2 text-[10px] font-medium uppercase tracking-wide text-brand-600 bg-brand-50 rounded-full px-1.5 py-0.5">
              {badge}
            </span>
          )}
        </span>
        <span className="block text-xs text-slate-400 truncate">
          {file ? `${file.name} · ${(file.size / 1e6).toFixed(1)} MB` : hint}
        </span>
      </span>
      <span className="text-xs font-medium text-brand-600 shrink-0">{file ? 'Change' : 'Choose'}</span>
    </label>
  )
}

/**
 * EARLIER SWORDFISH IMPORTS, read back off `swordfish_import_runs`: when, which line was drawn, and
 * how many receipts went each way. This is "the report read later" -- the
 * question a month after the migration is never "how many rows" but "was that a clean break, and
 * where was the cut-over?", because nothing on a receipt can answer it.
 */
interface RunRow {
  id: string
  started_at: string
  clean_break: boolean
  cutover_on: string
  swordfish_receipts: number
  swordfish_amount: number | string
  raptor_receipts: number
  raptor_amount: number | string
  accounts: number
  completed_at: string | null
  discarded_at: string | null
}

function EarlierImports({ refreshKey }: { refreshKey: string | null }) {
  const [runs, setRuns] = useState<RunRow[]>([])
  useEffect(() => {
    let cancelled = false
    void supabase.from('swordfish_import_runs')
      .select('id, started_at, clean_break, cutover_on, swordfish_receipts, swordfish_amount, raptor_receipts, raptor_amount, accounts, completed_at, discarded_at')
      .order('started_at', { ascending: false })
      .limit(5)
      .then(({ data }) => { if (!cancelled) setRuns(Array.isArray(data) ? (data as RunRow[]) : []) })
    return () => { cancelled = true }
  }, [refreshKey])
  /* Absent rather than empty: a heading over nothing reads as a screen that failed to load. */
  if (runs.length === 0) return null
  return (
    <Card>
      <CardHeader title="Earlier Swordfish imports" subtitle="The line each run drew, as it was recorded." />
      <ul className="space-y-2.5 text-sm text-slate-600" data-testid="earlier-imports">
        {runs.map((r) => (
          <li key={r.id} className="flex gap-2.5">
            <Info size={15} className="text-slate-400 shrink-0 mt-0.5" />
            <span>
              <strong className="text-slate-800">{r.started_at.slice(0, 10)}</strong>
              {' · '}{r.accounts.toLocaleString('en-ZA')} accounts
              {' · '}{r.discarded_at ? 'taken back out' : r.completed_at ? 'finished' : 'never finished'}
              <span className="block">{receiptSplitLine(runAsSplit(r))}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function PlanReview({ plan }: { plan: ImportPlan }) {
  const { stats } = plan
  const counts = useMemo(() => ([
    { label: 'Clients', value: plan.companies.length.toLocaleString('en-ZA'), note: `${plan.companies.filter((c) => c.parent_company_id).length} as children${plan.joinedClients.length ? ` · ${plan.joinedClients.length} already in Raptor` : ''}` },
    { label: 'Handover batches', value: plan.handovers.length.toLocaleString('en-ZA') },
    { label: 'Debtor accounts', value: plan.debtorAccounts.length.toLocaleString('en-ZA'), note: `${formatCurrency(stats.capital)} capital` },
    { label: 'Payments', value: plan.payments.length.toLocaleString('en-ZA'), note: `${formatCurrency(stats.paid)}${stats.paidToClient ? ` · ${stats.paidToClient} paid to client` : ''}` },
    { label: 'Fees', value: plan.fees.length.toLocaleString('en-ZA'), note: `${formatCurrency(stats.feesInclVat)} incl VAT` },
    { label: 'Interest accruals', value: plan.accruals.length.toLocaleString('en-ZA'), note: formatCurrency(stats.interest) },
    {
      label: 'Contact details',
      value: plan.contacts.length.toLocaleString('en-ZA'),
      note: `${plan.contacts.filter((c) => c.kind === 'mobile').length} mobile · ${plan.contacts.filter((c) => c.kind === 'email').length} email`,
    },
    { label: 'Promises to pay', value: plan.promises.length.toLocaleString('en-ZA'), note: 'open or broken in Swordfish' },
    { label: 'Comments', value: plan.accountNotes.length.toLocaleString('en-ZA'), note: 'last and sub-status comments' },
  ]), [plan, stats])

  return (
    <>
      <Card>
        <CardHeader title="What would be written" subtitle="Read from the exports. Nothing has been written." />
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {counts.map((c) => (
            <div key={c.label} className="rounded-lg bg-slate-50 px-3 py-2.5">
              <p className="text-[11px] uppercase tracking-wide text-slate-400">{c.label}</p>
              <p className="text-lg font-semibold text-slate-800 tabular-nums">{c.value}</p>
              {c.note && <p className="text-[11px] text-slate-500 mt-0.5">{c.note}</p>}
            </div>
          ))}
        </div>
      </Card>

      {(stats.commissionDrift > 0 || stats.freeBillableActions > 0 || plan.notes.length > 0) && (
        <Card>
          <CardHeader title="Worth knowing" />
          <ul className="space-y-2.5 text-sm text-slate-600">
            {stats.commissionDrift > 0 && (
              <li className="flex gap-2.5">
                <Info size={15} className="text-amber-500 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-800">{stats.commissionDrift} accounts</strong> are billed at a rate their
                  client's signed mandate does not allow. They import at the rate they were actually billed, with the
                  mandate's rate recorded beside it — correcting accounts that have already been invoiced is a business
                  decision, not an import step.
                </span>
              </li>
            )}
            {stats.freeBillableActions > 0 && (
              <li className="flex gap-2.5">
                <Info size={15} className="text-slate-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-800">{stats.freeBillableActions.toLocaleString('en-ZA')} billable actions</strong> carry
                  no charge because the account had reached its Annexure B ceiling — items 1 to 7 may not exceed the
                  capital or R1,225, whichever is less. That is the cap working, not revenue that went missing.
                </span>
              </li>
            )}
            {plan.notes.map((n, i) => (
              <li key={i} className="flex gap-2.5">
                <Info size={15} className="text-slate-400 shrink-0 mt-0.5" />
                <span>{n}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {plan.problems.length > 0 && (
        <Card className="border-amber-200">
          <CardHeader
            title={`${plan.problems.length} ${plan.problems.length === 1 ? 'problem' : 'problems'}`}
            subtitle="The import will still run. Each of these needs somebody to look at it afterwards."
          />
          <ul className="space-y-1.5 text-sm text-slate-600 max-h-64 overflow-y-auto">
            {plan.problems.slice(0, 100).map((p, i) => (
              <li key={i} className="flex gap-2.5">
                <AlertTriangle size={14} className="text-amber-500 shrink-0 mt-1" />
                <span>{p}</span>
              </li>
            ))}
            {plan.problems.length > 100 && (
              <li className="text-xs text-slate-400 pl-6">…and {plan.problems.length - 100} more.</li>
            )}
          </ul>
        </Card>
      )}
    </>
  )
}
