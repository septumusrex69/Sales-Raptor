import type { SupabaseClient } from '@supabase/supabase-js'
import { planRun } from '../../../src/lib/workflowRun.js'
import { heldDays, movedOn, type HoldPeriod } from '../../../src/lib/workflowHold.js'
import { landsOn, type DayUnit, type WorkflowNode } from '../../../src/lib/workflowBuilder.js'
import {
  instalmentSchedule, liveArrangement, type Arranged, type Instalment,
} from '../../../src/lib/ptpSchedule.js'

/**
 * DATING THE STEPS OF A RUN THAT HAS JUST STARTED.
 *
 * The allocation trigger creates a run and stops, because dating its steps means knowing which
 * days are working days -- Easter, and the Monday a public holiday moves to when it falls on a
 * Sunday -- and that calendar is workingDays.ts. The schema's own note on workflow_run_steps says
 * why a second copy in SQL is refused: it would be the one that is wrong about Heritage Day in
 * the year nobody checks, on a sequence whose intervals are statutory.
 *
 * So a run arrives here with no steps at all, and this is the half that has the calendar.
 *
 * DATED ONCE, WHEN THE RUN STARTS, AND NOT RE-DERIVED. `planRun` resolves every day number to a
 * real date and those dates are stored -- so two files that entered on the same day stay in step,
 * a collector sees the whole sequence on day one, and nothing moves when somebody edits a draft.
 * That is also what lets the morning run be a date comparison rather than a calendar.
 */
export interface PlannedRun {
  runId: string
  steps: number
  /** Null where it planned, or why it could not. */
  problem: string | null
}

/**
 * Plan every running run that has no steps yet.
 *
 * `accounts` narrows it to the accounts the app has just touched, which is what it asks for the
 * moment somebody is allocated -- so the handover goes out in minutes rather than waiting for the
 * morning. Left out, it sweeps, which is the cron's job and the backstop for anything the app
 * missed.
 *
 * A LIST, NOT ONE. It took a single id, and the hand-out therefore nudged only when exactly ONE
 * account was handed out -- so the firm handed over eight and got eight runs with no steps in
 * them at all. The narrowing is the same idea either way: the caller says which accounts it is
 * talking about, and only the timer may say "all of them".
 */
export async function planUnplannedRuns(
  admin: SupabaseClient, accounts?: string[],
): Promise<PlannedRun[]> {
  let query = admin
    .from('workflow_runs')
    .select('id, account_id, version_id, started_on, workflow_run_steps(id)')
    /*
     * RUNNING OR HELD, AND THE `held` IS THE FIX.
     *
     * A run created by a database trigger arrives with NO STEPS -- the row is written in SQL and
     * the dating happens here. If something stops it before this runs, it is held with nothing
     * under it, and a filter of `running` alone never looks at it again: an empty sequence that
     * can never do anything, on a screen that says it is paused.
     *
     * THE FIRM FOUND ONE. A promise created the arrangement sequence and the same promise held it
     * a moment later, so it sat at 0 of 2 steps. The hold itself is fixed in
     * workflow_hold_account, but this is the half that matters on its own: any hold landing on
     * the day a run starts -- a written dispute the same morning as a handover -- does it again.
     *
     * DATING A HELD RUN IS SAFE. The steps are dated from `started_on`, and the resume re-dates
     * whatever has not gone forward by the working days the hold lasted. A run held from its
     * first day is simply one whose whole sequence moves when it is let go.
     */
    .in('state', ['running', 'held'])
    .order('created_at', { ascending: true })
    .limit(200)
  if (accounts?.length) query = query.in('account_id', accounts)

  const { data, error } = await query
  if (error) throw new Error(error.message)

  /*
   * A RUN WITH NO STEPS IS ONE NOBODY HAS DATED YET, and it is distinguishable from a finished
   * one: `isFinished` is false for an empty run, deliberately. Filtered here rather than in the
   * query because PostgREST cannot ask for "no related rows" without a view.
   */
  const unplanned = (data ?? []).filter((r) => ((r.workflow_run_steps ?? []) as unknown[]).length === 0)
  const out: PlannedRun[] = []

  for (const run of unplanned) {
    try {
      out.push(await planOne(admin, run as unknown as RunRow))
    } catch (e) {
      /* One run's failure is not the sweep's: a version somebody deleted the nodes of must not
         stop every other account being dated. */
      out.push({ runId: (run as { id: string }).id, steps: 0, problem: e instanceof Error ? e.message : String(e) })
    }
  }
  return out
}

/**
 * MOVE WHAT IS STILL TO COME, ON A RUN THAT HAS BEEN PAUSED AND LET GO.
 *
 * THE OTHER HALF OF THE PAUSE, AND WITHOUT IT THE FIRST HALF IS A LIE. workflow_resume_account
 * sets the run running again and closes the hold; the steps keep the dates they were given when
 * it started. So a section 129 paused on day 1 for six weeks would resume with its reminder due
 * five weeks ago, and the very next sweep would fire four notices at once -- which is the
 * opposite of what the pause was for, and what the screen promises: "upcoming dates
 * recalculated".
 *
 * ONLY WHAT HAS NOT GONE. A step that was SENT keeps its date for ever: it is the record of a
 * notice that reached a debtor, and moving it would be rewriting the file an attorney reads.
 * Cancelled steps are left alone for the same reason.
 *
 * IT IS IDEMPOTENT, WHICH IS WHY IT CAN LIVE IN THE SWEEP. Every step's date is computed from the
 * run's start, its day number and the total of its closed holds -- three things that do not
 * change between two runs of this -- so re-running it writes nothing the second time. That is
 * what makes it safe to do on every pass rather than only on the resume, which matters because
 * the resume happens in a database trigger the app never sees.
 */
export async function redateResumedRuns(
  admin: SupabaseClient, accounts?: string[],
): Promise<{ runId: string; moved: number }[]> {
  let query = admin
    .from('workflow_runs')
    .select(`id, started_on, version_id,
      workflow_versions!inner(day_unit),
      workflow_run_holds!inner(started_on, ended_on),
      workflow_run_steps(id, due_on, state, workflow_nodes!inner(day, ordinal, anchor))`)
    .eq('state', 'running')
    .limit(200)
  if (accounts?.length) query = query.in('account_id', accounts)

  const { data, error } = await query
  if (error) throw new Error(error.message)

  const out: { runId: string; moved: number }[] = []
  /* eslint-disable @typescript-eslint/no-explicit-any -- rows arrive as untyped JSON. */
  for (const run of (data ?? []) as any[]) {
    const unit = (run.workflow_versions?.day_unit ?? 'calendar') as DayUnit
    const holds: HoldPeriod[] = (run.workflow_run_holds ?? [])
      .map((h: any) => ({ startedOn: h.started_on, endedOn: h.ended_on ?? null }))
    const lost = heldDays(holds, unit)
    if (lost <= 0) continue

    let moved = 0
    for (const step of (run.workflow_run_steps ?? []) as any[]) {
      if (step.state !== 'pending' && step.state !== 'held') continue
      /*
       * AN INSTALMENT DATE IS THE DEBTOR'S, SO A PAUSE ON OUR SIDE DOES NOT MOVE IT.
       *
       * Everything else here moves by the working days the hold lasted, because those dates are
       * intervals the FIRM is running: ten business days to answer a section 129 cannot run while
       * the sequence is paused. An arrangement reminder is the opposite — the debtor said R2 500
       * on the 5th, and the 5th does not become the 12th because a dispute held the run for a
       * week. Re-dated off `started_on` it would be worse than merely late: `day` on an
       * instalment node is a chart position, so every reminder would be rewritten to the day the
       * run began.
       */
      if (step.workflow_nodes?.anchor === 'instalment') continue
      const should = movedOn(
        landsOnFor(run.started_on, step.workflow_nodes?.day ?? 0, unit), lost, unit,
      )
      if (should === step.due_on) continue
      const { error: bad } = await admin.from('workflow_run_steps')
        .update({ due_on: should }).eq('id', step.id)
      if (!bad) moved += 1
    }
    if (moved > 0) out.push({ runId: run.id, moved })
  }
  return out
}

/**
 * THE SAME RE-DATING, FOR THE RUNS A FIRM-WIDE PAUSE HELD, A PAGE AT A TIME (firmPause.ts).
 *
 * redateResumedRuns reads two hundred runs and stops, which is right for a morning and wrong for the day
 * every run in the book resumes at once. This walks them all in id order behind a cursor, and writes one
 * UPDATE per new date rather than one per step -- a book is a hundred and sixty thousand steps.
 * THE SAME ARITHMETIC, deliberately: movedOn(landsOn(start, day), heldDays(every hold)). So the morning's
 * pass, reaching one of these runs later, finds every date already where it would put it.
 */
export async function redateRunsPage(
  admin: SupabaseClient, pauseId: string, after: string | null, limit: number,
): Promise<{ runs: number; moved: number; lastId: string | null }> {
  let query = admin
    .from('workflow_run_holds')
    .select(`run_id, workflow_runs!inner(id, started_on, state,
      workflow_versions!inner(day_unit),
      workflow_run_holds(started_on, ended_on),
      workflow_run_steps(id, due_on, state, workflow_nodes!inner(day, anchor)))`)
    .eq('cause_id', pauseId)
    .order('run_id', { ascending: true })
    .limit(limit)
  if (after) query = query.gt('run_id', after)
  const { data, error } = await query
  if (error) throw new Error(error.message)

  const byDate = new Map<string, string[]>()
  /* eslint-disable @typescript-eslint/no-explicit-any -- rows arrive as untyped JSON. */
  const rows = (data ?? []) as any[]
  for (const row of rows) {
    const run = row.workflow_runs
    /* A run something else is still holding moves when THAT lets go: the morning's pass does it then. */
    if (run.state !== 'running') continue
    const unit = (run.workflow_versions?.day_unit ?? 'calendar') as DayUnit
    const lost = heldDays((run.workflow_run_holds ?? [])
      .map((h: any) => ({ startedOn: h.started_on, endedOn: h.ended_on ?? null })), unit)
    if (lost <= 0) continue
    for (const step of (run.workflow_run_steps ?? []) as any[]) {
      if (step.state !== 'pending' && step.state !== 'held') continue
      if (step.workflow_nodes?.anchor === 'instalment') continue
      const should = movedOn(landsOnFor(run.started_on, step.workflow_nodes?.day ?? 0, unit), lost, unit)
      if (should === step.due_on) continue
      const list = byDate.get(should)
      if (list) list.push(step.id)
      else byDate.set(should, [step.id])
    }
  }
  /* eslint-enable @typescript-eslint/no-explicit-any */
  let moved = 0
  for (const [dueOn, ids] of byDate) {
    for (let i = 0; i < ids.length; i += 150) {
      const part = ids.slice(i, i + 150)
      const { error: bad } = await admin.from('workflow_run_steps').update({ due_on: dueOn }).in('id', part)
      if (bad) throw new Error(bad.message)
      moved += part.length
    }
  }
  return { runs: rows.length, moved, lastId: rows.length ? rows[rows.length - 1].run_id as string : null }
}

/* Named apart so the import stays honest about which module owns the day-number calendar. */
function landsOnFor(from: string, day: number, unit: DayUnit): string {
  return landsOn(from, day, unit)
}

interface RunRow { id: string; account_id: string; version_id: string; started_on: string }

async function planOne(admin: SupabaseClient, run: RunRow): Promise<PlannedRun> {
  const [{ data: version }, { data: nodes }] = await Promise.all([
    admin.from('workflow_versions').select('id, day_unit, trigger_kind').eq('id', run.version_id).maybeSingle(),
    admin.from('workflow_nodes')
      .select('id, day, ordinal, needs_release, statutory, anchor, anchor_offset, anchor_unit')
      .eq('version_id', run.version_id),
  ])
  if (!version) return { runId: run.id, steps: 0, problem: 'The version this run follows is gone.' }
  if (!nodes || nodes.length === 0) {
    /*
     * A VERSION WITH NO STEPS IS NOT AN ERROR TO RETRY FOR EVER. It finishes: there was nothing
     * to do. Left running and empty it would be re-read by every sweep, and it would read on the
     * account as a workflow that has started and never does anything.
     */
    await admin.from('workflow_runs').update({ state: 'finished' }).eq('id', run.id)
    return { runId: run.id, steps: 0, problem: 'The workflow has no steps in it. Marked finished.' }
  }

  /*
   * A RUN DATED AFTER IT HAS ALREADY BEEN PAUSED STARTS BEHIND. Rare but real: a section 129
   * begun, held by a promise the same afternoon, and the sweep reaching it the next morning. Its
   * day numbers still count from started_on, and the pause still happened, so both apply.
   */
  const { data: holds } = await admin.from('workflow_run_holds')
    .select('started_on, ended_on').eq('run_id', run.id)
  const unit = ((version.day_unit as string) ?? 'calendar') as DayUnit
  const lost = heldDays(
    (holds ?? []).map((h) => ({ startedOn: h.started_on as string, endedOn: (h.ended_on as string | null) ?? null })),
    unit,
  )

  /*
   * THE INSTALMENTS, AND ONLY WHERE A NODE ASKS FOR THEM.
   *
   * Read lazily because most versions have no instalment-anchored step and a section 129 has no
   * business querying the promises table to be dated. Where one does, the arrangement is read at
   * the moment the run is planned — which is the same moment the promise created it — so the
   * dates on the steps are the dates on the arrangement the debtor agreed to.
   *
   * IT IS THE LIVE ARRANGEMENT, NOT THE ONE THAT STARTED THE RUN. `liveArrangement` picks the
   * newest of the open-or-defaulted ones, which is the rule ptpSchedule already states for every
   * notice merged on this account; reading the promise by id would date a run off an arrangement
   * that has since been rewritten.
   */
  let instalments: Instalment[] = []
  /* See planRun's arrangementFromImport: a promise workflow on an arrangement Swordfish made. */
  let arrangementFromImport = false
  const isPromiseRun = version.trigger_kind === 'promise_due'
  if (isPromiseRun || nodes.some((n) => n.anchor === 'instalment')) {
    const { data: promises } = await admin.from('promises_to_pay')
      .select('amount, due_on, arrangement, day_of_month, on_last_day, day_of_week, '
        + 'instalments_kept, total_promised, status, created_at, source')
      .eq('account_id', run.account_id)
    /* THE SAME LIVE ARRANGEMENT liveArrangement picks: the newest open-or-defaulted one. */
    const live = ((promises ?? []) as unknown as { status: string; created_at: string; source: string | null }[])
      .filter((p) => p.status === 'open' || p.status === 'defaulted')
      .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))[0]
    arrangementFromImport = isPromiseRun && live?.source === 'swordfish'
    instalments = instalmentSchedule(liveArrangement(
      /* CAST BECAUSE THE SELECT IS BUILT FROM TWO STRING PIECES and PostgREST's types can only
         infer a row from a literal one. Every field is read through the coercions below anyway,
         which is the same care arrangedFromRow takes for the same columns on the browser side. */
      ((promises ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
        amount: Number(r.amount ?? 0),
        dueOn: (r.due_on as string) ?? '',
        arrangement: (r.arrangement as Arranged['arrangement']) ?? 'once_off',
        dayOfMonth: r.day_of_month === null ? null : Number(r.day_of_month),
        onLastDay: Boolean(r.on_last_day),
        dayOfWeek: r.day_of_week === null ? null : Number(r.day_of_week),
        instalmentsKept: Number(r.instalments_kept ?? 0),
        totalPromised: r.total_promised === null ? null : Number(r.total_promised),
        status: (r.status as string) ?? '',
        createdAt: (r.created_at as string) ?? '',
      })),
    ))
  }

  const planned = planRun({
    /* Only what planRun reads. The rest of a WorkflowNode is about how it is drawn and what it
       sends, neither of which decides a date. */
    nodes: nodes.map((n) => ({
      id: n.id as string,
      day: n.day as number,
      ordinal: (n.ordinal as number) ?? 0,
      needsRelease: Boolean(n.needs_release),
      statutory: Boolean(n.statutory),
      anchor: (n.anchor as 'run' | 'instalment') ?? 'run',
      anchorOffset: (n.anchor_offset as number | null) ?? null,
      anchorUnit: (n.anchor_unit as DayUnit | null) ?? null,
    })) as unknown as WorkflowNode[],
    dayUnit: unit,
    startedOn: run.started_on,
    instalments,
    arrangementFromImport,
  })

  /*
   * INSERTED IN ONE GO, and a second sweep cannot double them: (run_id, node_id) is unique, so a
   * planner racing itself -- the app nudging while the cron sweeps -- is refused by the database
   * rather than left to be noticed at month end.
   */
  const { error } = await admin.from('workflow_run_steps').insert(
    planned.map((s) => ({
      run_id: run.id,
      node_id: s.nodeId,
      instalment_no: s.instalmentNo,
      /* THE HOLD MOVES OUR DATES, NOT THE DEBTOR'S — the same split redateResumedRuns makes, and
         for the same reason: the 5th of the month does not move because the run was paused. */
      due_on: s.instalmentNo === 0 ? movedOn(s.dueOn, lost, unit) : s.dueOn,
      state: s.state,
      note: s.note,
    })),
  )
  if (error) {
    /* A duplicate key here means somebody else planned it first, which is the right outcome and
       not a failure -- report it as planned by another pass rather than as a fault. */
    if (/duplicate key/i.test(error.message)) {
      return { runId: run.id, steps: 0, problem: null }
    }
    return { runId: run.id, steps: 0, problem: error.message }
  }
  return { runId: run.id, steps: planned.length, problem: null }
}
