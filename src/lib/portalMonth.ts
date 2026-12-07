import { supabase } from './supabase'
import { clockNow } from './clock'
import { draftMonthRows, draftRowFor, johannesburgToday, monthDays, type DayLookRow } from './portalPhotos'

/*
 * A MONTH OF PORTAL PHOTOGRAPHS, PREPARED AND APPROVED IN ONE PLACE (S23 · Raptor H21, 1 Dec). Stephan: "where do I
 * approve it? I need to approve it somewhere" -- and, of where: "Under settings, under appearance. Build it there."
 * The day-by-day page (/portal-looks) and the Appearance card both act through these, so "prepare" and "approve the
 * month" cannot mean two different things on two screens.
 *
 * PREPARE drafts the empty days only (draftMonthRows: none of last month's photographs, none of this month's own, none
 * twice) and approves nothing. APPROVE THE MONTH prepares first, then approves every day not yet approved -- a day an
 * Administrator framed by hand keeps its framing; it is only approved as it stands. Only an Administrator may do
 * either (the table's own policy).
 */

export type MonthRow = DayLookRow & { updated_at?: string; updated_by?: string | null; approved_by?: string | null }

/** yyyy-mm for a moment's Johannesburg day, and the month after. */
export function thisAndNextMonth(now = clockNow()): [string, string] {
  const today = johannesburgToday(now)
  const [y, m] = today.split('-').map(Number)
  return [today.slice(0, 7), new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7)]
}

export function monthLabel(month: string): string {
  return new Date(`${month}-01T12:00:00Z`).toLocaleDateString('en-ZA', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export async function fetchMonthRows(month: string): Promise<MonthRow[]> {
  const days = monthDays(month)
  const { data, error } = await supabase.from('portal_day_looks').select('*').gte('day', days[0]).lte('day', days[days.length - 1])
  if (error) throw new Error(error.message)
  return (data ?? []) as MonthRow[]
}

/** Draft every empty day of the month, avoiding last month's photographs. Returns the days drafted. */
export async function prepareMonth(month: string, userId: string | null): Promise<MonthRow[]> {
  const days = monthDays(month)
  const [y, m] = month.split('-').map(Number)
  const prevStart = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10)
  const { data: before, error: e0 } = await supabase.from('portal_day_looks').select('photo_id').gte('day', prevStart).lt('day', days[0])
  if (e0) throw new Error(e0.message)
  const rows = await fetchMonthRows(month)
  const taken = new Set(rows.map((r) => r.day))
  const recent = [...((before ?? []) as { photo_id: string }[]).map((r) => r.photo_id), ...rows.map((r) => r.photo_id)]
  const drafts: MonthRow[] = draftMonthRows(days.filter((d) => !taken.has(d)), recent, await fetchRejected())
    .map((r) => ({ ...r, updated_at: clockNow().toISOString(), updated_by: userId }))
  if (drafts.length === 0) return []
  /* ignoreDuplicates: a day somebody saved since the read keeps what they saved. */
  const { error } = await supabase.from('portal_day_looks').upsert(drafts, { onConflict: 'day', ignoreDuplicates: true })
  if (error) throw new Error(error.message)
  return drafts
}

/** Prepare the month, then approve every day of it not already approved. Returns how many days were approved. */
export async function approveMonth(month: string, userId: string | null): Promise<number> {
  await prepareMonth(month, userId)
  const days = monthDays(month)
  const { data, error } = await supabase.from('portal_day_looks')
    .update({ approved_at: clockNow().toISOString(), approved_by: userId, updated_at: clockNow().toISOString(), updated_by: userId })
    .gte('day', days[0]).lte('day', days[days.length - 1]).is('approved_at', null)
    .select('day')
  if (error) throw new Error(error.message)
  return (data ?? []).length
}

/** Every photograph an Administrator has turned down: never offered again. */
export async function fetchRejected(): Promise<string[]> {
  const { data, error } = await supabase.from('portal_photo_rejections').select('photo_id')
  if (error) throw new Error(error.message)
  return ((data ?? []) as { photo_id: string }[]).map((r) => r.photo_id)
}

/*
 * NOT THIS ONE (S23 · Raptor H21, 2 Dec). Stephan: "if I don't agree with anything, it should go and look for other
 * ones and then bring it to me ... For approval." The photograph is recorded as rejected -- never offered again -- and
 * the day gets the next fresh one along the rotation: not rejected, not used this month, last month or next. It comes
 * back UNAPPROVED with the framing reset (the old framing was for the old photograph), so it waits for him; until he
 * approves it, clients see Llandudno that day. Returns the day's new row.
 */
export async function rejectAndReplace(day: string, userId: string | null): Promise<MonthRow> {
  const { data: cur, error: e0 } = await supabase.from('portal_day_looks').select('*').eq('day', day).maybeSingle()
  if (e0) throw new Error(e0.message)
  if (!cur) throw new Error('That day has no photograph to turn down.')
  const { error: e1 } = await supabase.from('portal_photo_rejections')
    .upsert({ photo_id: (cur as MonthRow).photo_id, rejected_by: userId, rejected_at: clockNow().toISOString() }, { onConflict: 'photo_id' })
  if (e1) throw new Error(e1.message)
  /* Around the day: the month before, its own month and the month after, so the new one repeats none of them. */
  const [y, m] = day.split('-').map(Number)
  const from = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10)
  const to = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10)
  const { data: near, error: e2 } = await supabase.from('portal_day_looks').select('photo_id').gte('day', from).lte('day', to)
  if (e2) throw new Error(e2.message)
  const [pick] = draftMonthRows([day], ((near ?? []) as { photo_id: string }[]).map((r) => r.photo_id), await fetchRejected())
  const next: MonthRow = {
    ...draftRowFor(day), photo_id: pick.photo_id, text_side: (cur as MonthRow).text_side,
    approved_at: null, approved_by: null, updated_at: clockNow().toISOString(), updated_by: userId,
  }
  const { error: e3 } = await supabase.from('portal_day_looks').upsert(next, { onConflict: 'day' })
  if (e3) throw new Error(e3.message)
  return next
}
