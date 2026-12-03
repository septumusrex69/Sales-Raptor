import type { InputHTMLAttributes } from 'react'
import { rand, readRand } from '../../lib/money'

/**
 * THE ONE BOX A RAND AMOUNT IS TYPED INTO (Raptor H22, finance review).
 *
 * About twenty screens each had their own, and each decided for itself how to read what was typed. Nine of them
 * deleted every comma as a thousands separator, so "1500,50" -- which is how the firm types it, and what an iPad set
 * to South Africa puts on the decimal keypad -- was R150 050.00, on the box that records a payment. `readRand`
 * (money.ts) fixed the reading; this is the other half: THE BOX SAYS WHAT IT READ, before anything is saved.
 *
 * "= R 1 500.50" under the box is the amount Raptor will use. Where the text is not an amount it says so, and how
 * to write one, instead of the button quietly going grey. A payment cannot be deleted once it is recorded, only
 * reversed -- so the moment to catch a misreading is while it is still text.
 *
 * A DROP-IN FOR <input>: the caller keeps its own string state and still decides what a valid amount is for that
 * screen (more than nought, not more than what is held...). This reads back; it does not validate.
 */
export function AmountInput({ value, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: string }) {
  const typed = value.trim() !== ''
  const read = typed ? readRand(value) : null
  return (
    <>
      <input inputMode="decimal" {...rest} value={value} />
      {typed && (
        read === null
          ? <span data-amount-read="no" className="block text-[11.5px] leading-snug text-negative-600">
              Not an amount. Write it as 1500,50 or 1 500.50.
            </span>
          : <span data-amount-read="yes" className="block text-[11.5px] leading-snug text-slate-500 tabular-nums">
              = {rand(read)}
            </span>
      )}
    </>
  )
}
