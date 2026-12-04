import type { CsvRow } from './csv'
import type { FirmClock } from './clock'
import type { PlanAnswer, PlanAsk } from './importPlan.worker'

/**
 * Ask the background worker to read the exports and build the import plan (importPlan.worker.ts says why).
 *
 * ONE WORKER PER PRESS, ENDED WHEN IT ANSWERS. A plan holds the whole book in memory; a worker kept alive between
 * presses would keep the last one too. And a press of "Read the exports" while one is still reading ends the old
 * worker, so two plans can never race to be the one shown.
 */
let running: Worker | null = null

export function planInBackground(
  ask: Omit<PlanAsk, 'clock' | 'now'> & { clock: FirmClock | null; now: Date },
  onPhase: (step: string) => void,
): Promise<Extract<PlanAnswer, { type: 'done' }>> {
  running?.terminate()
  const worker = new Worker(new URL('./importPlan.worker.ts', import.meta.url), { type: 'module' })
  running = worker
  return new Promise((resolve, reject) => {
    const end = () => { worker.terminate(); if (running === worker) running = null }
    worker.onmessage = (e: MessageEvent<PlanAnswer>) => {
      const m = e.data
      if (m.type === 'phase') { onPhase(m.step); return }
      end()
      if (m.type === 'done') resolve(m)
      else reject(new Error(m.message))
    }
    /* A worker that fails to load or dies says so here rather than leaving "Reading…" up for ever. */
    worker.onerror = (e) => {
      end()
      reject(new Error(`Reading the exports stopped: ${e.message || 'the background reader failed to start'}.`))
    }
    worker.postMessage({ ...ask, now: ask.now.toISOString() } satisfies PlanAsk)
  })
}

/** Whether this file can only be read on the page (a workbook needs DOMParser, which a worker lacks). */
export function readsOnPage(file: File): boolean {
  const name = file.name.toLowerCase()
  return name.endsWith('.xlsx') || name.endsWith('.xlsm') || name.endsWith('.xls')
}

export type { CsvRow }
