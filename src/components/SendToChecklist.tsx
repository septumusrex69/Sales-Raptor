import { AlertTriangle } from 'lucide-react'
import { thirdPartyWarning, type SendToOption } from '../lib/sendTo.ts'

/**
 * "SEND TO", AS A LIST OF EVERYTHING ON THE FILE (Raptor · Handover 22).
 *
 * One component in both places that ask -- the account's email box and the press that starts a section 129 -- for
 * the reason StartWorkflowAsk is one component: asked in two places it becomes two wordings, and the day they differ
 * is the day a notice goes to the softer one. The rules are in src/lib/sendTo.ts; this only draws them.
 *
 * A CHECKBOX PER ADDRESS, not a text box: the firm asked to be shown "all the stuff that's loaded on" and to choose.
 * Whose it is and what they are sits beside each, and anybody who is not the debtor says so before it is ticked.
 */
export function SendToChecklist({ options, chosen, onChange, compact }: {
  options: SendToOption[]
  chosen: string[]
  onChange: (next: string[]) => void
  /** The smaller type of the workflow panel. */
  compact?: boolean
}) {
  const picked = new Set(chosen.map((a) => a.toLowerCase()))
  const warning = thirdPartyWarning(options, chosen)
  const text = compact ? 'text-[11px]' : 'text-sm'
  const note = compact ? 'text-[10.5px]' : 'text-xs'

  function toggle(address: string) {
    const on = picked.has(address.toLowerCase())
    /* In the file's order whatever order they were ticked in, so the To line reads the same way every time. */
    onChange(options.map((o) => o.address).filter((a) =>
      a.toLowerCase() === address.toLowerCase() ? !on : picked.has(a.toLowerCase())))
  }

  return (
    <div data-testid="send-to">
      <ul className="space-y-1">
        {options.map((o) => (
          <li key={o.address}>
            <label className={`flex items-start gap-2 ${text} text-slate-800 cursor-pointer`}>
              <input type="checkbox" className="mt-[3px] shrink-0"
                checked={picked.has(o.address.toLowerCase())}
                onChange={() => toggle(o.address)}
                aria-label={`Send to ${o.address}`} />
              <span className="min-w-0">
                <span className="break-all">{o.address}</span>
                {o.primary && <>{' '}<span className={`ml-1.5 ${note} font-medium text-slate-400`}>primary</span></>}
                {(o.person || o.label) && (
                  <>{' '}<span className={`ml-1.5 ${note} text-slate-500`}>
                    — {[o.person, o.role].filter(Boolean).join(', ') || o.label}
                  </span></>
                )}
                {o.notDebtor && (
                  <>{' '}<span className={`ml-1.5 ${note} font-medium uppercase tracking-wide text-amber-700`}>not the debtor</span></>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {warning && (
        <p className={`mt-1.5 flex items-start gap-1.5 ${note} text-amber-800`} data-testid="send-to-warning">
          <AlertTriangle size={12} className="mt-[1px] shrink-0" /> {warning}
        </p>
      )}
    </div>
  )
}
