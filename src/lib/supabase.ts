import { createClient } from '@supabase/supabase-js'
import { signedInFetch } from './signedInFetch'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY. Copy .env.example to .env.local and fill in your Supabase project values.',
  )
}

/*
 * Whether somebody is signed in, as the auth client itself last said. Read by `signedInFetch`,
 * which holds a request back rather than let it go out as nobody -- see that file for the empty
 * inbox this cost. A renewal that has merely not landed raises no event, so this stays true
 * through exactly the gap that matters; a real sign-out sets it false and the guard stands down.
 */
let someoneSignedIn = false
/* Filled in below, once the client exists: named here so the client's own type is not inferred
   from a function that reads the client. */
let currentToken: () => Promise<string | null> = async () => null

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: {
    fetch: signedInFetch({
      fetch: (input, init) => fetch(input, init),
      publicKey: supabaseAnonKey,
      signedIn: () => someoneSignedIn,
      token: () => currentToken(),
    }),
  },
})

currentToken = async () => (await supabase.auth.getSession()).data.session?.access_token ?? null
supabase.auth.onAuthStateChange((_event, session) => { someoneSignedIn = !!session })

/**
 * Hardcoded rather than derived from window.location.origin: invite/reset
 * emails encode this as the redirect target, so if an admin ever triggers
 * one while browsing a local dev server or preview deploy, the recipient
 * would get sent to a URL that only exists on the admin's machine. Update
 * this if the production domain ever changes.
 */
export const PRODUCTION_APP_URL = 'https://sales-raptor.vercel.app'
