import type { VercelRequest, VercelResponse } from '@vercel/node'
import type { SupabaseClient } from '@supabase/supabase-js'
import { adminClient, requireCaller } from '../auth.js'
import { redateRunsPage } from './plan.js'

/**
 * EVERY WORKFLOW PAUSED, FOR THE WHOLE FIRM (S24 · Raptor H22 -- Stephan, 7 Dec: "Can you pause the workflows
 * for me", and asked which: "All workflows, everywhere").
 *
 * A row in `workflow_pauses` with no `resumed_at` is the pause. While there is one, nothing in a workflow
 * sends: the sweep picks no step, Send it now and Start are refused, and so is the test clock. What a PERSON
 * sends -- the email box, the SMS box, their own mail -- never asks this, which is the difference from the
 * sending pause it replaced.
 *
 * A TABLE THAT IS NOT THERE IS NOT A PAUSE. Production gets this code before it gets the migration, and a
 * guard that failed closed on a missing table would stop every workflow the firm runs. ANY OTHER ERROR IS A
 * PAUSE, and that costs nothing: a step not sent this pass is still pending for the next one.
 */
export const WORKFLOWS_PAUSED = 'The workflows are paused for the whole firm, so nothing in a workflow is being '
  + 'sent. An Administrator can resume them in Library, Workflows.'

export async function workflowsPaused(admin: SupabaseClient): Promise<boolean> {
  const { data, error } = await admin.from('workflow_pauses').select('id').is('resumed_at', null).limit(1)
  if (error) return !(error.code === '42P01' || error.code === 'PGRST205')
  return (data ?? []).length > 0
}

const PAGE = 300

/**
 * FINISH RESUMING: move every remaining step on by the days the pause lasted, a page of runs at a time.
 *
 * `set_workflows_paused(false)` has already written each live run its closed hold; this is the arithmetic,
 * which lives here because the working-day calendar does. THE BROWSER CALLS IT UNTIL `done`, passing back
 * the cursor it was given -- a whole book is more runs than one request may take -- and only the last call
 * stamps `resumed_at`. Idempotent throughout: a date is computed from the holds, never added to, so a page
 * done twice moves nothing the second time.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return }
  const admin = adminClient()
  if (!admin) { res.status(500).json({ error: 'Server is missing Supabase configuration.' }); return }
  const caller = await requireCaller(req, admin)
  if (!caller) { res.status(401).json({ error: 'Invalid or expired session.' }); return }
  const { data: profile } = await admin.from('profiles').select('role').eq('id', caller.id).maybeSingle()
  if (profile?.role !== 'Administrator') {
    res.status(403).json({ error: 'Only an Administrator may resume the workflows.' })
    return
  }

  const { data: pause, error } = await admin.from('workflow_pauses')
    .select('id, ended_on').is('resumed_at', null).maybeSingle()
  if (error) { res.status(500).json({ error: error.message }); return }
  if (!pause) { res.status(200).json({ done: true, moved: 0, after: null }); return }
  if (!pause.ended_on) {
    res.status(409).json({ error: 'The workflows are paused and nobody has pressed Resume.' })
    return
  }

  const after = typeof req.body?.after === 'string' ? req.body.after as string : null
  try {
    const page = await redateRunsPage(admin, pause.id as string, after, PAGE)
    if (page.runs < PAGE) {
      const { error: bad } = await admin.from('workflow_pauses')
        .update({ resumed_at: new Date().toISOString() }).eq('id', pause.id)
      if (bad) { res.status(500).json({ error: bad.message }); return }
      res.status(200).json({ done: true, moved: page.moved, after: null })
      return
    }
    res.status(200).json({ done: false, moved: page.moved, after: page.lastId })
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) })
  }
}
