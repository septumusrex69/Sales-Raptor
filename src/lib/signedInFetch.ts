/**
 * A SIGNED-IN PERSON'S REQUEST NEVER GOES OUT AS NOBODY'S.
 *
 * Stephan, 10 Dec, a screenshot off his iPad: Raptor Mail saying "Nothing waiting -- your inbox is
 * clear" over a mailbox holding 1 323 messages. The API log for that minute has the reason. From
 * 15:21:35 to 15:22:29 every read of `user_emails` left the browser carrying the project's PUBLIC
 * key in place of his login, and from 15:22:35 they carried his login again. Row level security
 * answers a request from nobody with NO ROWS AND NO ERROR -- `user_id = auth.uid()` is simply
 * false for every row -- so the page was told, correctly and with a 200, that there was nothing.
 *
 * WHY THE LOGIN WAS MISSING. supabase-js asks for the session before each request and, where it
 * gets none, sends the public key instead (`_getAccessToken`: the token, else `supabaseKey`). A
 * tab woken after the hour-long token has lapsed has to renew it first, and for as long as that
 * renewal has not landed -- a network still coming up, the lock another tab holds -- the session
 * reads as absent. The library does not sign anybody out for that, rightly, so the app goes on
 * showing the person their name over lists read as a stranger.
 *
 * WHAT THIS DOES. Wraps the fetch the client is built on. A request that is about to go out as
 * nobody WHILE THE APP HAS SOMEBODY SIGNED IN waits for the login -- asking again over a few
 * seconds -- and goes with it. If the login still cannot be had it THROWS, which is the point: an
 * error reaches every screen's own "could not be loaded", and an empty list reaches "you have
 * nothing". The first sends somebody back to try again; the second sends them to Outlook to look
 * for mail that was never missing. It is every table at once, not only mail: the book, the diary
 * and the trust ledger are all read through the same policies and all go quiet the same way.
 *
 * WHAT IT LEAVES ALONE. A request with a login already on it; anything while nobody is signed in
 * (the sign-in page reads as the public key by design); and the auth endpoints themselves --
 * the renewal is one of them, and making it wait on its own result would never finish.
 *
 * Kept apart from `supabase.ts` so a check can import it: that file reads `import.meta.env` and
 * can only be read back as text.
 */

export const NOT_SIGNED_IN_YET =
  'Raptor could not confirm your sign-in just now, so nothing was read. Nothing is missing -- try again in a moment.'

export interface SignedInFetchOptions {
  /** The fetch underneath. */
  fetch: typeof fetch
  /** The project's public key -- what the client sends when it has no login to send. */
  publicKey: string
  /** Whether the app has somebody signed in right now. */
  signedIn: () => boolean
  /** The signed-in person's token, or null while it cannot be had. */
  token: () => Promise<string | null>
  /** How long to wait before each ask, in milliseconds. Six seconds in all by default. */
  waits?: number[]
  sleep?: (ms: number) => Promise<void>
}

const urlOf = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

/** The renewal itself goes through here; it must never wait on what it is fetching. */
const isAuthEndpoint = (url: string) => url.includes('/auth/v1/')

export function signedInFetch(options: SignedInFetchOptions): typeof fetch {
  const waits = options.waits ?? [0, 500, 1500, 4000]
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const asNobody = `Bearer ${options.publicKey}`

  return async (input, init) => {
    if (!options.signedIn() || isAuthEndpoint(urlOf(input))) return options.fetch(input, init)

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    const sent = headers.get('Authorization')
    if (sent && sent !== asNobody) return options.fetch(input, init)

    for (const wait of waits) {
      if (wait) await sleep(wait)
      /* Signed out while we waited: the request is nobody's after all, and may go as it was. */
      if (!options.signedIn()) return options.fetch(input, init)
      const token = await options.token().catch(() => null)
      if (token) {
        headers.set('Authorization', `Bearer ${token}`)
        return options.fetch(input, { ...init, headers })
      }
    }
    throw new Error(NOT_SIGNED_IN_YET)
  }
}
