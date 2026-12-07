import { Link } from 'react-router-dom'
import { PauseCircle } from 'lucide-react'
import { useAuth } from '../../store/AuthContext'
import { useWorkflowPause } from '../../lib/workflowPause'
import { firmDay, shortDate, timeOfDay } from '../../lib/dateLabels'

/**
 * THE WORKFLOWS ARE PAUSED, ON EVERY SCREEN (S24 · Raptor H22 -- Stephan, 7 Dec).
 *
 * On every screen because the person who needs telling is the collector wondering why the reminder did not
 * go, not the Administrator who pressed the switch. IT SAYS WHAT STILL WORKS, because that is the question
 * the last pause left people asking. Nothing at all while workflows run: a bar that is always there is a
 * bar nobody reads.
 */
export function WorkflowsPausedBar() {
  const pause = useWorkflowPause()
  const { currentUser } = useAuth()
  if (!pause?.pausedAt) return null
  const since = `${shortDate(firmDay(pause.pausedAt))} ${timeOfDay(pause.pausedAt)}`
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-300 bg-amber-100 px-6 py-1.5 text-sm text-amber-900">
      <PauseCircle size={16} className="shrink-0" aria-hidden />
      <span>
        <strong>Workflows are paused.</strong> No workflow letter, email or SMS is going out
        {' '}(since {since}{pause.pausedByName ? `, by ${pause.pausedByName}` : ''}).
        Emails and SMSs you send yourself still go.
      </span>
      {currentUser?.role === 'Administrator' && (
        <Link to="/library/workflows" className="font-medium underline underline-offset-2">
          {pause.resuming ? 'Finish resuming' : 'Resume workflows'}
        </Link>
      )}
    </div>
  )
}
