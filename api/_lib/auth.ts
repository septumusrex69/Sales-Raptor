import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import type { VercelRequest } from '@vercel/node'

/** Every /api/email/* and /api/auth/* route needs the same service_role client and caller lookup — shared here instead of copy-pasted per file. */
export function adminClient(): SupabaseClient | null {
  const supabaseUrl = process.env.VITE_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceRoleKey) return null
  return createClient(supabaseUrl, serviceRoleKey)
}

export async function requireCaller(req: VercelRequest, admin: SupabaseClient): Promise<User | null> {
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) return null
  const token = authHeader.slice('Bearer '.length)
  const { data, error } = await admin.auth.getUser(token)
  if (error || !data.user) return null
  /* A DEACTIVATED PERSON'S TOKEN OUTLIVES THEM (Raptor H22, the security audit). Deactivating bans
     the login, which stops the next sign-in and the next refresh -- but the access token already
     in their browser is good for up to an hour, and these routes act as the service role, where
     no policy is looking. So the profile is asked, here, once, for all of them. Only a row that
     SAYS Inactive refuses: a lookup that failed is not evidence against anybody. */
  const { data: profile } = await admin.from('profiles').select('status').eq('id', data.user.id).maybeSingle()
  if (profile?.status === 'Inactive') return null
  return data.user
}

/*
 * WHO WORKS ACCOUNTS (Raptor H22, the security audit). The database's may_assist_account, said
 * again for the routes that act as the service role and so are not asked by any policy: the
 * collections side, on any desk -- Stephan: "anybody can change anything on any account ... you
 * should just be on the record" -- and not sales, who read the book and write nothing on it.
 * check-account-server-routes holds this list against the function's.
 */
export const ACCOUNT_ROLES = ['Administrator', 'Call Centre Manager', 'Pre-legal Team Leader',
  'Pre-legal Agent', 'Liaison', 'Liaison Manager']

export async function worksAccounts(admin: SupabaseClient, userId: string): Promise<boolean> {
  const { data } = await admin.from('profiles').select('role, status').eq('id', userId).maybeSingle()
  return !!data && data.status !== 'Inactive' && ACCOUNT_ROLES.includes(data.role as string)
}

/*
 * TWO KINDS OF ADMINISTRATOR (S14, 27 Oct): with finance access and without -- the database's
 * profile_has_finance and finance_capabilities (migration administrators_without_finance). These routes
 * act as the service role, which the profile guard lets through, so they hold the same line themselves:
 * an Administrator without finance cannot give it away (an invited Administrator arrives without it),
 * nor change the login email of, or delete, somebody who has it -- a login email changed to an address
 * you control is that person's account.
 */
export const FINANCE_CAPABILITIES = ['finance.view', 'business.view', 'business.income', 'people.pay',
  'payment.approve', 'payment.reverse', 'payment.move']

export async function hasFinance(admin: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await admin.rpc('profile_has_finance', { p_user: userId })
  /* Unreadable is "no": the safe answer for the caller, and for a target it only means a refusal. */
  return !error && data === true
}

/** Null when the caller may act on this person's login; else the sentence to show. */
export async function financeRefusal(admin: SupabaseClient, callerId: string, targetId: string, what: string): Promise<string | null> {
  if (!(await hasFinance(admin, targetId))) return null
  if (await hasFinance(admin, callerId)) return null
  return `Only an Administrator with finance access can ${what} someone who has finance access.`
}

export async function callerIsAdmin(admin: SupabaseClient, userId: string): Promise<boolean> {
  const { data } = await admin.from('profiles').select('role').eq('id', userId).maybeSingle()
  return data?.role === 'Administrator'
}
