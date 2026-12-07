import { useState } from 'react'
import { Loader2, PauseCircle, PlayCircle } from 'lucide-react'
import clsx from 'clsx'
import { Card, CardHeader } from '../ui/Card'
import { pauseWorkflows, resumeWorkflows, useWorkflowPause } from '../../lib/workflowPause'
import { firmDay, shortDate, timeOfDay } from '../../lib/dateLabels'

/**
 * THE SWITCH (S24 · Raptor H22 -- Stephan, 7 Dec: "Can you pause the workflows for me ... All workflows,
 * everywhere").
 *
 * In the Library beside the workflows themselves, shown to Administrators only (the database refuses
 * anybody else). BOTH PRESSES ASK FIRST: pausing stops statutory sequences for the whole floor, and resuming
 * is the press after which notices reach real debtors again.
 */
const button = 'inline-flex items-center gap-2 text-sm font-medium px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50'
const primary = 'inline-flex items-center gap-2 text-sm font-medium px-3 py-1.5 rounded-lg bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50'

export function WorkflowPauseCard() {
  const pause = useWorkflowPause()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [moved, setMoved] = useState<number | null>(null)
  if (!pause) return null
  const paused = pause.pausedAt !== null

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try { await fn(); setConfirming(false) }
    catch (e) { setError(e instanceof Error ? e.message : 'The switch did not change.') }
    finally { setBusy(false) }
  }
  const resume = () => run(async () => { setMoved(0); await resumeWorkflows(setMoved) })

  return (
    <Card className={clsx(paused && 'border-amber-300 bg-amber-50')}>
      <CardHeader title={paused ? 'Workflows are paused' : 'Workflows are running'} />
      {paused ? (
        <div className="space-y-3 text-sm text-slate-700">
          <p>
            Paused since {shortDate(firmDay(pause.pausedAt!))} {timeOfDay(pause.pausedAt!)}
            {pause.pausedByName ? ` by ${pause.pausedByName}` : ''}. No workflow sends anything, on any
            account: not the morning's steps, not Send it now, and a workflow cannot be started by hand.
            Emails and SMSs a person sends themselves are not affected.
          </p>
          {pause.resuming && !busy && (
            <p className="font-medium text-amber-800">
              Resume was pressed but did not finish moving the dates, so the workflows are still paused.
              Press it again to finish.
            </p>
          )}
          {busy && moved !== null && (
            <p className="text-slate-600">Moving the dates of the steps still to come: {moved} moved so far. Keep this page open.</p>
          )}
          {!confirming && !pause.resuming ? (
            <button type="button" className={button} onClick={() => setConfirming(true)} disabled={busy}>
              <PlayCircle size={16} /> Resume workflows
            </button>
          ) : (
            <div className="rounded-lg border border-amber-300 bg-white p-3 space-y-2">
              <p className="font-medium text-slate-800">Resume every workflow?</p>
              <p>
                Each step still to come moves on by the working days the pause lasted, so nothing goes out
                late or all at once. Instalment reminders whose date passed during the pause are not sent.
                From then on workflows send to real debtors again.
              </p>
              <div className="flex gap-2">
                <button type="button" className={primary} onClick={() => void resume()} disabled={busy}>
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <PlayCircle size={16} />} Yes, resume workflows
                </button>
                {!pause.resuming && (
                  <button type="button" className={button} onClick={() => setConfirming(false)} disabled={busy}>
                    Keep them paused
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 text-sm text-slate-700">
          <p>
            Workflows send their letters, emails and SMSs as they fall due. Pause them before loading a
            book you are only testing with: nothing in a workflow will go out until you resume, and
            people can still send email and SMS themselves.
          </p>
          {!confirming ? (
            <button type="button" className={button} onClick={() => setConfirming(true)} disabled={busy}>
              <PauseCircle size={16} /> Pause all workflows
            </button>
          ) : (
            <div className="rounded-lg border border-slate-300 bg-white p-3 space-y-2">
              <p className="font-medium text-slate-800">Pause every workflow, on every account?</p>
              <div className="flex gap-2">
                <button type="button" className={primary} onClick={() => void run(pauseWorkflows)} disabled={busy}>
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <PauseCircle size={16} />} Yes, pause them
                </button>
                <button type="button" className={button} onClick={() => setConfirming(false)} disabled={busy}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </Card>
  )
}
