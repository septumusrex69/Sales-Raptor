/*
 * ONE PULL OF YOUR MAILBOX, AND IT DOES NOT STOP UNTIL THE MAILBOX IS IN (S26 · Raptor H24, 18 Dec).
 *
 * Stephan: "my emails are downloading in sections... it comes in and then I wait and then I click refresh and then
 * it comes in again if I haven't checked it for 3 days. Make it so that it all downloads immediately the moment that
 * I open it. I don't want things in sections."
 *
 * S23 made a sync call read for SYNC_BUDGET_MS, keep what it read and answer `more`, and made the mail screen ask
 * again while it said so. Two things still left him pressing refresh, and both were in the asking:
 *
 *   - TWO PARTS OF THE SCREEN ASKED, AND ONLY ONE WAS ANSWERED. The envelope in the header pulls the mailbox when the
 *     app loads -- once, one budget's worth -- and the mail screen pulls it a moment later. One sync per mailbox at a
 *     time (claimSync), so the mail screen was told `alreadyRunning`, which carries no `more`, and stopped. The header
 *     read its one section and stopped too. Every reload of the page started the same race and lost it the same way.
 *   - TWENTY ROUNDS AND NO FURTHER, which three days of a busy mailbox can pass.
 *
 * So there is ONE loop per browser tab, whoever asks for it, and everybody who asks is told as each round lands:
 *
 *   - `more`            -> ask again at once.
 *   - `alreadyRunning`  -> somebody else is reading this mailbox right now (another tab, the five-minute sweep). Wait
 *                          a few seconds and ask again; the call that finally gets the claim says whether anything is
 *                          left. Giving up here is exactly the fault above.
 *   - neither           -> caught up.
 *   - an error          -> stop. No mailbox connected, or the mail server refused; asking again will not change it.
 *
 * BOUNDED BY TIME, not by a count of rounds: a mailbox that somehow never finishes must not keep a tab pulling for
 * ever, and the sweep carries on from the saved marks either way.
 *
 * No imports, so a check can run the loop itself with a made-up server (check-mail-catch-up).
 */

export interface SyncAnswer {
  ok: boolean
  more?: boolean
  alreadyRunning?: boolean
}

export type CatchUpResult = 'caught-up' | 'failed' | 'gave-up'

/** How long to leave a mailbox somebody else is reading before asking again. */
export const BUSY_WAIT_MS = 3_000
/** The claim on a mailbox goes stale after 60 s, so three minutes of "somebody else has it" is a fault, not a queue. */
export const BUSY_LIMIT_MS = 3 * 60_000
/** The longest one tab keeps pulling. At 45 s a round that is forty rounds, far past anything a few days away builds. */
export const CATCH_UP_LIMIT_MS = 30 * 60_000

export interface CatchUpDeps {
  call(): Promise<SyncAnswer>
  wait(ms: number): Promise<void>
  now(): number
}

export async function catchUp(deps: CatchUpDeps, onRound: () => void = () => {}): Promise<CatchUpResult> {
  const started = deps.now()
  let busySince: number | null = null
  for (;;) {
    let answer: SyncAnswer
    try {
      answer = await deps.call()
    } catch {
      return 'failed'
    }
    if (!answer.ok) return 'failed'
    /* Every round, the busy ones included: another tab's sync is putting mail in the database too. */
    onRound()
    if (deps.now() - started > CATCH_UP_LIMIT_MS) return 'gave-up'
    if (answer.alreadyRunning) {
      busySince ??= deps.now()
      if (deps.now() - busySince > BUSY_LIMIT_MS) return 'gave-up'
      await deps.wait(BUSY_WAIT_MS)
      continue
    }
    busySince = null
    if (!answer.more) return 'caught-up'
  }
}

let running: Promise<CatchUpResult> | null = null
const listeners = new Set<() => void>()

/**
 * Pull the signed-in person's own mailbox until it is caught up. Called by the mail screen and by the envelope in
 * the header; a second caller joins the pull already going rather than racing it for the mailbox.
 */
export function catchUpMailbox(token: string, onRound?: () => void): Promise<CatchUpResult> {
  if (onRound) listeners.add(onRound)
  running ??= catchUp(
    {
      call: async () => {
        const res = await fetch('/api/email/sync', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
        const body = (await res.json().catch(() => ({}))) as { more?: boolean; alreadyRunning?: boolean }
        return { ok: res.ok, more: body.more === true, alreadyRunning: body.alreadyRunning === true }
      },
      wait: (ms) => new Promise((resolve) => { setTimeout(resolve, ms) }),
      now: () => Date.now(),
    },
    /* A listener that throws (a screen that has gone) must not end the pull for the one still open. */
    () => { for (const tell of [...listeners]) { try { tell() } catch { /* its own business */ } } },
  ).finally(() => {
    running = null
    listeners.clear()
  })
  return running
}
