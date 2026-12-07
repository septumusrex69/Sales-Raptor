import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

/**
 * EVERY WORKFLOW PAUSED, AS THE SCREEN SEES IT (S24 · Raptor H22 -- Stephan, 7 Dec: "Can you pause the
 * workflows for me ... All workflows, everywhere").
 *
 * The server enforces it (api/_lib/workflow/firmPause.ts); this READS it for the bar and the switch, sets it
 * through `set_workflows_paused`, and -- the one piece of work that is the browser's -- keeps calling the
 * resume route until every date has moved. A screen that got this wrong shows the wrong bar; it cannot let
 * a notice out.
 */
export interface WorkflowPause {
  /** Null: workflows run. Otherwise when they were paused. */
  pausedAt: string | null
  pausedByName: string | null
  /** Resume was pressed and the dates are still being moved. Still paused until that finishes. */
  resuming: boolean
}

const CHANGED = 'raptor:workflow-pause'
const NOT_PAUSED: WorkflowPause = { pausedAt: null, pausedByName: null, resuming: false }

export async function fetchWorkflowPause(): Promise<WorkflowPause | null> {
  const { data, error } = await supabase.from('workflow_pauses')
    .select('started_at, started_by, ended_on').is('resumed_at', null).maybeSingle()
  if (error) return null
  if (!data) return NOT_PAUSED
  const row = data as { started_at: string; started_by: string | null; ended_on: string | null }
  let name: string | null = null
  if (row.started_by) {
    const { data: p } = await supabase.from('profiles').select('name').eq('id', row.started_by).maybeSingle()
    name = ((p as { name?: string } | null)?.name ?? '').trim() || null
  }
  return { pausedAt: row.started_at, pausedByName: name, resuming: row.ended_on !== null }
}

const changed = () => window.dispatchEvent(new Event(CHANGED))

export async function pauseWorkflows(): Promise<void> {
  const { error } = await supabase.rpc('set_workflows_paused', { p_paused: true })
  if (error) throw new Error(error.message)
  changed()
}

/**
 * Resume, to the end. The database closes the pause; the route then moves the remaining steps on a page of
 * runs at a time, and only its last answer ends the pause. SAFE TO PRESS AGAIN after a failure or a closed
 * tab: both halves pick up where they were, and until it finishes nothing is sent.
 */
export async function resumeWorkflows(onProgress?: (moved: number) => void): Promise<number> {
  const { error } = await supabase.rpc('set_workflows_paused', { p_paused: false })
  if (error) throw new Error(error.message)
  changed()
  const { data: session } = await supabase.auth.getSession()
  const token = session.session?.access_token
  if (!token) throw new Error('Your session has ended. Sign in and press Resume again.')
  let after: string | null = null
  let moved = 0
  /* A book is under a hundred pages; the bound is only so a route that never says done cannot loop for ever. */
  for (let i = 0; i < 2000; i += 1) {
    const res = await fetch('/api/workflow/resume', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ after }),
    })
    const body = (await res.json().catch(() => ({}))) as { done?: boolean; moved?: number; after?: string | null; error?: string }
    if (!res.ok) throw new Error(body.error ?? 'The workflows could not be resumed. Press Resume again.')
    moved += body.moved ?? 0
    onProgress?.(moved)
    if (body.done) { changed(); return moved }
    after = body.after ?? null
  }
  throw new Error('Resuming did not finish. Press Resume again.')
}

/** The pause, re-read whenever somebody on this page switches it. Null until read (or unreadable). */
export function useWorkflowPause(): WorkflowPause | null {
  const [pause, setPause] = useState<WorkflowPause | null>(null)
  const reload = useCallback(() => { void fetchWorkflowPause().then(setPause) }, [])
  useEffect(() => {
    reload()
    window.addEventListener(CHANGED, reload)
    return () => window.removeEventListener(CHANGED, reload)
  }, [reload])
  return pause
}
