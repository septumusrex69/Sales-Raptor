import { useState } from 'react'
import { Loader2, PauseCircle, PlayCircle } from 'lucide-react'
import clsx from 'clsx'
import { Card, CardHeader } from '../ui/Card'
import { setSendingPaused, useSendingPause } from '../../lib/sendingPause'
import { firmDay, shortDate, timeOfDay } from '../../lib/dateLabels'

/**
 * THE SWITCH (Raptor H22, S24 -- Stephan, 4 Dec: "for now ... it doesn't send out any emails and messages
 * as we are testing bringing the book over starting with 3 clients").
 *
 * On the Data Import page because that is where the reason for it lives: the book is being loaded, and
 * the switch should be in front of whoever loads it. Only an Administrator reaches this page, and the
 * database refuses anybody else anyway (set_sending_paused).
 *
 * RESUMING ASKS FIRST. Pausing is safe in one press; resuming is the press that lets the morning's
 * workflow steps, a campaign and every Send button reach real debtors -- so it says what it is about to do.
 */
export function SendingPauseCard() {
  const { pause } = useSendingPause()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  if (!pause) return null
  const paused = pause.pausedAt !== null

  const flip = async (next: boolean) => {
    setBusy(true)
    setError(null)
    try {
      await setSendingPaused(next)
      setConfirming(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The switch did not change.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className={clsx(paused && 'border-amber-300 bg-amber-50')}>
      <CardHeader title={paused ? 'Sending is paused' : 'Sending is on'} />
      {paused ? (
        <div className="space-y-3 text-sm text-slate-700">
          <p>
            Paused since {shortDate(firmDay(pause.pausedAt!))} {timeOfDay(pause.pausedAt!)}
            {pause.pausedByName ? ` by ${pause.pausedByName}` : ''}. Nothing goes to clients or debtors:
            no workflow letters, emails or SMSs, no campaigns, no portal messages, and the Send buttons are
            refused. Workflow steps that fall due while paused are marked skipped and are not sent later,
            and no fee is raised for them.
          </p>
          <p className="text-slate-500">
            Still allowed: login codes, and email to addresses at the firm's own domain, so a template can be
            tried by sending it to yourself.
          </p>
          {!confirming ? (
            <button type="button" className="inline-flex items-center gap-2 text-sm font-medium px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              onClick={() => setConfirming(true)} disabled={busy}>
              <PlayCircle size={16} /> Resume sending
            </button>
          ) : (
            <div className="rounded-lg border border-amber-300 bg-white p-3 space-y-2">
              <p className="font-medium text-slate-800">
                Resume sending to real clients and debtors?
              </p>
              <p>
                From now on, workflow steps that fall due will be sent, campaigns will go out, and every Send
                button will reach the person it is addressed to. Steps skipped while paused stay skipped.
              </p>
              <div className="flex gap-2">
                <button type="button" className="inline-flex items-center gap-2 text-sm font-medium px-3 py-1.5 rounded-lg bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50"
                  onClick={() => void flip(false)} disabled={busy}>
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <PlayCircle size={16} />} Yes, resume sending
                </button>
                <button type="button" className="inline-flex items-center gap-2 text-sm font-medium px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50" onClick={() => setConfirming(false)} disabled={busy}>
                  Keep it paused
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 text-sm text-slate-700">
          <p>
            Raptor sends workflow letters, emails, SMSs and campaigns as normal. Pause it before loading clients
            you are only testing with, and nothing will reach their debtors.
          </p>
          <button type="button" className="inline-flex items-center gap-2 text-sm font-medium px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            onClick={() => void flip(true)} disabled={busy}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <PauseCircle size={16} />} Pause sending
          </button>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </Card>
  )
}
