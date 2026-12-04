import { useEffect } from 'react'

/**
 * HOLD THE PAGE WHILE IT IS DOING SOMETHING THAT CANNOT BE PICKED UP AGAIN (S24 · Raptor H22).
 *
 * THE FIRM, 4 Dec, part-way through reading the first real clients' exports: "The web threw me out now everything
 * is gone." A deploy went out; NewVersionWatcher reloads a page that looks idle so the tab is on the new code, and
 * a page reading a book looks idle -- nobody is typing and no modal is open. The reload took the import with it.
 *
 * Two things while `busy`:
 *   1. `data-hold-reload` on <html>, which NewVersionWatcher reads as "not safe to reload" (it shows its banner
 *      instead, and the person reloads when the work is done);
 *   2. the browser's own "Leave site?" question on closing or reloading the tab -- which also catches a reload
 *      asked for by anything else, and a person closing the wrong tab.
 *
 * A COUNT, NOT A FLAG: two cards on one page may both be busy, and the first to finish must not release the other.
 */
let holders = 0
const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }

export function useHoldPageWhileBusy(busy: boolean): void {
  useEffect(() => {
    if (!busy) return
    holders += 1
    document.documentElement.setAttribute('data-hold-reload', '')
    window.addEventListener('beforeunload', ask)
    return () => {
      holders -= 1
      window.removeEventListener('beforeunload', ask)
      if (holders <= 0) { holders = 0; document.documentElement.removeAttribute('data-hold-reload') }
    }
  }, [busy])
}
