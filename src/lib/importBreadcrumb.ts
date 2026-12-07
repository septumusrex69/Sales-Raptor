/**
 * WHERE THE LAST IMPORT WAS WHEN THE TAB DIED (S24 · Raptor H22).
 *
 * THE FIRM, 4 Dec: "Aw, Snap" four times on the real Swordfish exports, each after a fix that held on every made-up
 * file we could build -- and a crashed tab leaves nothing behind to say which file, which step or how far. So every
 * step of the read (and of the write) is written to localStorage as it starts, and cleared when the work ends
 * normally. A crash cannot clear it: the next time the screen opens, what is left there is the step the tab died
 * in, with the files, their sizes and the names typed. The screen shows it (DataImportTab).
 *
 * Nothing here leaves the browser. It holds file NAMES and sizes, never their contents.
 */
const KEY = 'raptor:import-last-step'

export interface ImportBreadcrumb {
  step: string
  at: string
  files: { box: string; name: string; mb: number }[]
  names: string
  /** navigator.deviceMemory: the machine's RAM in GB, rounded by the browser (Chrome only). */
  deviceGb: number | null
  /** The page's own JavaScript memory at the step, MB (Chrome only; the worker's is not visible). */
  pageMb: number | null
}

let context: Pick<ImportBreadcrumb, 'files' | 'names'> | null = null

/** What the steps that follow are about: the files picked and the clients named. */
export function beginBreadcrumb(files: ImportBreadcrumb['files'], names: string): void {
  context = { files, names }
}

export function recordStep(step: string): void {
  if (!context) return
  const nav = navigator as Navigator & { deviceMemory?: number }
  const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory
  const crumb: ImportBreadcrumb = {
    step, at: new Date().toISOString(), ...context,
    deviceGb: nav.deviceMemory ?? null,
    pageMb: mem ? Math.round(mem.usedJSHeapSize / 1e6) : null,
  }
  try { localStorage.setItem(KEY, JSON.stringify(crumb)) } catch { /* private mode or full: nothing to keep */ }
}

/** The work ended without a crash (done, or an error the screen showed): nothing to report next time. */
export function endBreadcrumb(): void {
  context = null
  try { localStorage.removeItem(KEY) } catch { /* nothing kept */ }
}

/** The step a previous visit died in, if it did. */
export function lastUnfinished(): ImportBreadcrumb | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? JSON.parse(raw) as ImportBreadcrumb : null
  } catch { return null }
}

export function forgetUnfinished(): void {
  try { localStorage.removeItem(KEY) } catch { /* nothing kept */ }
}
