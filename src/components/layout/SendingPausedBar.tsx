import { Link } from 'react-router-dom'
import { PauseCircle } from 'lucide-react'
import { useAuth } from '../../store/AuthContext'
import { useSendingPause } from '../../lib/sendingPause'
import { firmDay, shortDate, timeOfDay } from '../../lib/dateLabels'

/**
 * SENDING IS PAUSED, ON EVERY SCREEN (Raptor H22, S24 -- Stephan, 4 Dec).
 *
 * On every screen and not only where the switch is, because the person who needs telling is the one who
 * presses Send on an account and wonders why nothing went -- the refusal says so too, but a collector
 * should know before they write the email, not after. Nothing at all while sending is on: a bar that is
 * always there is a bar nobody reads.
 */
export function SendingPausedBar() {
  const { pause } = useSendingPause()
  const { currentUser } = useAuth()
  if (!pause?.pausedAt) return null
  const since = `${shortDate(firmDay(pause.pausedAt))} ${timeOfDay(pause.pausedAt)}`
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-300 bg-amber-100 px-6 py-1.5 text-sm text-amber-900">
      <PauseCircle size={16} className="shrink-0" aria-hidden />
      <span>
        <strong>Sending is paused.</strong> No email or SMS goes to clients or debtors
        {' '}(since {since}{pause.pausedByName ? `, by ${pause.pausedByName}` : ''}).
      </span>
      {currentUser?.role === 'Administrator' && (
        <Link to="/settings?tab=Data+Import" className="font-medium underline underline-offset-2">
          Resume sending
        </Link>
      )}
    </div>
  )
}
